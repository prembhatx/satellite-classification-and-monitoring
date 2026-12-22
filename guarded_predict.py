"""guarded_predict.py - safe inference for the space-debris classifier.
Loads bundle + features.json + cleaned csv itself. Import from Drive:
    import sys; sys.path.insert(0, ROOT); import guarded_predict as G
    G.guarded_predict(df[G.load()["feats"]])      # already-built 9 features
    G.predict_raw(gp_df)                          # raw CelesTrak GP csv columns
Model uses 9 features, NO INCLINATION (memorised breakup fingerprint, LOBO collapse).
Only valid for LEO. Debris class = 3 breakup events, so it learns "orbit unlike active fleet".
"""
import os, json, glob
import numpy as np
import pandas as pd
import joblib

ROOT = os.environ.get("DEBRIS_ROOT", os.path.dirname(os.path.abspath(__file__)))
MU = 398600.4418
RAW_NEEDED = ["MEAN_MOTION", "ECCENTRICITY", "BSTAR", "MEAN_MOTION_DOT"]

LOGS = {
    "log10(|b|+1e-12)": lambda b: np.log10(np.abs(b) + 1e-12),
    "log10(|b|+1e-10)": lambda b: np.log10(np.abs(b) + 1e-10),
    "log10(|b|+1e-9)": lambda b: np.log10(np.abs(b) + 1e-9),
    "log10(|b|+1e-8)": lambda b: np.log10(np.abs(b) + 1e-8),
    "log10(|b|+1e-6)": lambda b: np.log10(np.abs(b) + 1e-6),
    "log10(|b|+1e-15)": lambda b: np.log10(np.abs(b) + 1e-15),
    "ln(|b|+1e-12)": lambda b: np.log(np.abs(b) + 1e-12),
    "ln(|b|+1e-10)": lambda b: np.log(np.abs(b) + 1e-10),
    "log1p(|b|)": lambda b: np.log1p(np.abs(b)),
    "log10(max(|b|,1e-12))": lambda b: np.log10(np.maximum(np.abs(b), 1e-12)),
}

_STATE = {}


def _read_json(path):
    with open(path) as f:
        return json.load(f)


def _params():
    p = os.path.join(ROOT, "config", "rebuild_params.json")
    if os.path.exists(p):
        return _read_json(p)

    return {"re_km": 6378.137, "log_variant": "log10(|b|+1e-12)", "calibrated": False}


def load(force=False):
    """Load bundle, feature order, training ranges. Cached."""
    if _STATE and not force:
        return _STATE

    B = joblib.load(os.path.join(ROOT, "models", "debris_classifier_bundle.joblib"))
    FJ = _read_json(os.path.join(ROOT, "config", "features.json"))
    feats = list(FJ["feature_order"])
    if feats != list(B["features"]):
        raise ValueError("features.json order != bundle['features']")

    if "INCLINATION" in feats or len(feats) != 9:
        raise ValueError("feature list must be the 9 no-INCLINATION features")

    D = pd.read_csv(os.path.join(ROOT, "data", "cleaned_labeled.csv"), usecols=feats)
    _STATE.clear()
    _STATE.update({
        "bundle": B,
        "feats": feats,
        "models": B["models"],
        "thr": {k: float(B["thresholds"][k]) for k in B["models"]},
        "medians": pd.Series(B["impute_medians"]),
        "lo": D[feats].min(),
        "hi": D[feats].max(),
    })
    return _STATE


def load_raw():
    """Concat raw GP csv files saved in Drive raw/. Returns None if none usable."""
    parts = []
    for p in sorted(glob.glob(os.path.join(ROOT, "raw", "*"))):
        if p.endswith(".json") or os.path.isdir(p):
            continue
        try:
            t = pd.read_csv(p)
        except Exception:
            continue

        if set(RAW_NEEDED + ["OBJECT_NAME", "NORAD_CAT_ID"]) <= set(t.columns):
            parts.append(t)

    if not parts:
        return None

    return pd.concat(parts, ignore_index=True).drop_duplicates("NORAD_CAT_ID").reset_index(drop=True)


def build_features(gp, re_km=None, log_variant=None):
    """Raw CelesTrak GP columns -> 9 features (+ INCLINATION_display_only, OBJECT_NAME, NORAD_CAT_ID)."""
    miss = [c for c in RAW_NEEDED if c not in gp.columns]
    if miss:
        raise KeyError(f"raw GP missing columns: {miss}")

    P = _params()
    re_km = P["re_km"] if re_km is None else re_km
    log_variant = P["log_variant"] if log_variant is None else log_variant
    n = pd.to_numeric(gp["MEAN_MOTION"], errors="coerce").astype(float)
    e = pd.to_numeric(gp["ECCENTRICITY"], errors="coerce").astype(float)
    bs = pd.to_numeric(gp["BSTAR"], errors="coerce").astype(float)
    with np.errstate(all="ignore"):
        a = (MU / (n * 2 * np.pi / 86400.0) ** 2) ** (1 / 3)
        out = pd.DataFrame(index=gp.index)
        out["PERIGEE_KM"] = a * (1 - e) - re_km
        out["APOGEE_KM"] = a * (1 + e) - re_km
        out["ECCENTRICITY"] = e
        out["MEAN_MOTION"] = n
        out["BSTAR"] = bs
        out["MEAN_MOTION_DOT"] = pd.to_numeric(gp["MEAN_MOTION_DOT"], errors="coerce").astype(float)
        out["ALT_MEAN_KM"] = (out["PERIGEE_KM"] + out["APOGEE_KM"]) / 2
        out["ALT_SPREAD_KM"] = out["APOGEE_KM"] - out["PERIGEE_KM"]
        out["LOG_ABS_BSTAR"] = LOGS[log_variant](bs)

    out["INCLINATION_display_only"] = pd.to_numeric(gp["INCLINATION"], errors="coerce") if "INCLINATION" in gp.columns else np.nan
    out["OBJECT_NAME"] = gp["OBJECT_NAME"].values if "OBJECT_NAME" in gp.columns else ""
    out["NORAD_CAT_ID"] = gp["NORAD_CAT_ID"].values if "NORAD_CAT_ID" in gp.columns else np.nan
    return out


def guarded_predict(df_in, model_name="HistGB(balanced)"):
    """Validate, then predict. Returns DataFrame [p_debris, pred, status].
    status: OK | WARN: ... (predicted, but check) | REFUSED: ... (pred=-1, p=NaN).
    Missing column -> KeyError. Column order is fixed from features.json (input order ignored).
    NaN: HistGB native; LogReg gets bundle median impute (flagged WARN)."""
    S = load()
    feats = S["feats"]
    if model_name not in S["models"]:
        raise KeyError(f"unknown model {model_name}, have {list(S['models'])}")

    missing = [c for c in feats if c not in df_in.columns]
    if missing:
        raise KeyError(f"missing required columns: {missing}")

    idx = df_in.index
    X = df_in[feats].reset_index(drop=True)
    num = X.apply(pd.to_numeric, errors="coerce").astype(float)
    nonnum = (X.notna() & num.isna()).any(axis=1)
    ref = pd.Series("", index=X.index, dtype=object)
    warn = pd.Series("", index=X.index, dtype=object)

    def add(s, mask, text):
        s.loc[mask] = s.loc[mask] + text + "; "

    add(ref, nonnum, "non-numeric value")
    add(ref, np.isinf(num).any(axis=1), "non-finite (inf)")
    add(ref, (num["ECCENTRICITY"] < 0) | (num["ECCENTRICITY"] >= 1), "ecc outside [0,1)")
    add(ref, num["MEAN_MOTION"] <= 0, "mean_motion <= 0")
    add(ref, (num["PERIGEE_KM"] < 0) | (num["APOGEE_KM"] < num["PERIGEE_KM"] - 1e-6), "negative altitude or apogee<perigee")
    for c in feats:
        add(warn, num[c].isna() & ~nonnum, f"NaN {c}")
        out_rng = ((num[c] < S["lo"][c]) | (num[c] > S["hi"][c])) & num[c].notna() & ~np.isinf(num[c])
        add(warn, out_rng, f"{c} outside train range")

    add(warn, (num["APOGEE_KM"] > 2000) & ref.eq(""), "non-LEO: model not trained for this regime")
    status = np.where(ref != "", "REFUSED: " + ref.str.rstrip("; "), np.where(warn != "", "WARN: " + warn.str.rstrip("; "), "OK"))
    out = pd.DataFrame({"p_debris": np.nan, "pred": -1, "status": status})
    go = (ref == "").values
    if go.any():
        Xg = num.loc[go]
        if model_name.startswith("LogReg"):
            Xg = Xg.fillna(S["medians"])

        p = S["models"][model_name].predict_proba(Xg)[:, 1]
        out.loc[go, "p_debris"] = p
        out.loc[go, "pred"] = (p >= S["thr"][model_name]).astype(int)

    out.index = idx
    return out


def predict_raw(gp, model_name="HistGB(balanced)"):
    """Raw CelesTrak GP rows -> features -> guarded prediction, with names and ids."""
    F = build_features(gp)
    out = guarded_predict(F[load()["feats"]], model_name)
    out.insert(0, "OBJECT_NAME", F["OBJECT_NAME"].values)
    out.insert(1, "NORAD_CAT_ID", F["NORAD_CAT_ID"].values)
    return out


def calibrate(save=True):
    """Find Earth radius + BSTAR-log variant that reproduce the saved csv features from raw GP. Writes config/rebuild_params.json."""
    feats = load()["feats"]
    raw = load_raw()
    D = pd.read_csv(os.path.join(ROOT, "data", "cleaned_labeled.csv"))
    res = {"re_km": 6378.137, "log_variant": "log10(|b|+1e-12)", "calibrated": False, "match_frac": None, "n_common": 0}
    if raw is None or "NORAD_CAT_ID" not in D.columns:
        res["reason"] = "no raw GP files or no NORAD_CAT_ID in csv"
        return res

    Dk = D.drop_duplicates("NORAD_CAT_ID").set_index("NORAD_CAT_ID")[feats]

    def aligned(re, ln):
        R = build_features(raw, re, ln)
        R.index = R["NORAD_CAT_ID"].values
        common = R.index.intersection(Dk.index)
        return R.loc[common, feats], Dk.loc[common, feats]

    best = (np.inf, None)
    for re in [6378.137, 6378.135, 6378.14, 6371.0, 6378.0]:
        Ra, Da = aligned(re, res["log_variant"])
        sc = np.nanmedian(np.abs(Ra["PERIGEE_KM"] - Da["PERIGEE_KM"])) if len(Ra) else np.inf
        if sc < best[0]:
            best = (sc, re)

    if best[1] is None:
        res["reason"] = "no NORAD overlap raw vs csv"
        return res

    res["re_km"] = best[1]
    best = (np.inf, None)
    for ln in LOGS:
        Ra, Da = aligned(res["re_km"], ln)
        sc = np.nanmedian(np.abs(Ra["LOG_ABS_BSTAR"] - Da["LOG_ABS_BSTAR"]))
        if sc < best[0]:
            best = (sc, ln)

    res["log_variant"] = best[1]
    Ra, Da = aligned(res["re_km"], res["log_variant"])
    close = np.isclose(Ra.values, Da.values, rtol=1e-3, atol=1e-4, equal_nan=True)
    res["n_common"] = int(len(Ra))
    res["match_frac"] = float(close.all(axis=1).mean())
    res["bad_cols"] = [c for c, f in zip(feats, close.mean(axis=0)) if f < 0.99]
    res["calibrated"] = bool(res["match_frac"] >= 0.99)
    if save:
        with open(os.path.join(ROOT, "config", "rebuild_params.json"), "w") as f:
            json.dump(res, f, indent=2)

    return res
