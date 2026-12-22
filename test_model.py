# test_model.py - from-scratch test of the saved project. Loads ONLY via guarded_predict.py.
# Usage:  python test_model.py
import os, sys, datetime, warnings
import numpy as np
import pandas as pd
import joblib
import requests
from io import StringIO
from sklearn.metrics import f1_score, confusion_matrix, precision_score, recall_score

warnings.filterwarnings("ignore")
pd.set_option("display.width", 220)
pd.set_option("display.max_colwidth", 95)
ROOT = os.environ.get("DEBRIS_ROOT", os.path.dirname(os.path.abspath(__file__)))

sys.path.insert(0, ROOT)
import guarded_predict as G

IST = datetime.timezone(datetime.timedelta(hours=5, minutes=30))
results = []


def rec(test, result, note):
    results.append((test, result, note))
    print(f"[{result}] {test}: {note}")


S = G.load()
FEATS = S["feats"]
MODELS = S["models"]
HG, LR = MODELS["HistGB(balanced)"], MODELS["LogReg(balanced)"]
D = pd.read_csv(f"{ROOT}/data/cleaned_labeled.csv")
yv = D["label"].values
ok0 = len(FEATS) == 9 and "INCLINATION" not in FEATS and FEATS == list(S["bundle"]["features"])
rec("T0a load + feature order", "PASS" if ok0 else "FAIL", f"9 cols, no INCLINATION, json == bundle: {ok0}")
cal = G.calibrate(save=False)
rec("T0b rebuild raw->features vs csv", "PASS" if cal["calibrated"] else "WARN", f"match_frac={cal['match_frac']}, n={cal['n_common']}, Re={cal['re_km']}, log={cal['log_variant']}")
print()

# T1
gH = G.guarded_predict(D[FEATS], "HistGB(balanced)")
gL = G.guarded_predict(D[FEATS], "LogReg(balanced)")
nref = int(gH["status"].str.startswith("REFUSED").sum())
f1H, f1L = f1_score(yv, gH["pred"]), f1_score(yv, gL["pred"])
print("HistGB confusion [[TN FP],[FN TP]]:\n", confusion_matrix(yv, gH["pred"]))
print("LogReg confusion:\n", confusion_matrix(yv, gL["pred"]))
print(f"HistGB P={precision_score(yv, gH['pred']):.3f} R={recall_score(yv, gH['pred']):.3f} | LogReg P={precision_score(yv, gL['pred']):.3f} R={recall_score(yv, gL['pred']):.3f}\n")
rec("T1 full csv", "PASS" if (f1H >= 0.95 and nref == 0) else "FAIL", f"HistGB F1={f1H:.4f}, LogReg F1={f1L:.4f}, refused={nref} (in-sample, sanity only)")

# T2
RAW = G.load_raw()
if RAW is None:
    rec("T2 known objects", "SKIP", "no raw GP csv in Drive raw/")
else:
    R = G.build_features(RAW)

    def pick(pattern, n, expect, label):
        m = R["OBJECT_NAME"].astype(str).str.upper().str.contains(pattern, regex=True, na=False)
        s = R[m]
        s = s.sample(min(n, len(s)), random_state=42) if len(s) else s
        return s.assign(group=label, expected=expect)

    geo = R[(R["PERIGEE_KM"] > 35000) & (R["APOGEE_KM"] < 36500) & (R["ECCENTRICITY"] < 0.01)]
    geo = geo.sample(min(2, len(geo)), random_state=42).assign(group="GEO sat", expected=0) if len(geo) else geo
    sel = pd.concat([
        pick(r"^ISS \(ZARYA\)", 1, 0, "ISS"), pick(r"^HST$", 1, 0, "Hubble"), pick(r"^STARLINK-", 3, 0, "Starlink"), geo,
        pick(r"FENGYUN 1C DEB", 3, 1, "FY-1C frag"), pick(r"COSMOS 2251 DEB", 3, 1, "Cosmos-2251 frag"), pick(r"IRIDIUM 33 DEB", 3, 1, "Iridium-33 frag"),
    ])
    missing = [g for g in ["ISS", "Hubble", "Starlink", "GEO sat", "FY-1C frag", "Cosmos-2251 frag", "Iridium-33 frag"] if g not in set(sel["group"])]
    h2 = G.guarded_predict(sel[FEATS], "HistGB(balanced)")
    l2 = G.guarded_predict(sel[FEATS], "LogReg(balanced)")
    tab = pd.DataFrame({
        "group": sel["group"].values, "name": sel["OBJECT_NAME"].values, "perigee": sel["PERIGEE_KM"].round(0).values, "apogee": sel["APOGEE_KM"].round(0).values,
        "p_HistGB": h2["p_debris"].round(3).values, "pred_H": h2["pred"].values, "p_LogReg": l2["p_debris"].round(3).values, "pred_L": l2["pred"].values, "expect": sel["expected"].values,
    })
    print(tab.to_string(index=False))
    okH, okL = int((tab["pred_H"] == tab["expect"]).sum()), int((tab["pred_L"] == tab["expect"]).sum())
    print()
    rec("T2 known objects", "PASS" if (okH == len(tab) and not missing) else ("PARTIAL" if okH == len(tab) else "FAIL"), f"HistGB {okH}/{len(tab)}, LogReg {okL}/{len(tab)}, not found: {missing} (in-sample objects)")

# T3
rs = np.random.RandomState(42)
Sx = D[FEATS].iloc[rs.choice(len(D), 500, replace=False)]
a3 = G.guarded_predict(Sx, "HistGB(balanced)")
b3 = G.guarded_predict(Sx[list(reversed(FEATS))], "HistGB(balanced)")
same3 = bool(np.array_equal(a3["p_debris"].values, b3["p_debris"].values))
nd = int((np.abs(HG.predict_proba(Sx[list(reversed(FEATS))].values)[:, 1] - a3["p_debris"].values) > 1e-9).sum())
rec("T3 shuffled columns", "PASS" if same3 else "FAIL", f"guarded identical={same3} | bare model on raw numpy in wrong order: {nd}/500 rows differ (never pass numpy)")

# T4
base = D[D["label"] == 0][FEATS].iloc[[0]].copy()
cases = {}
c = base.copy(); c["BSTAR"] = np.nan; cases["NaN in BSTAR"] = c
c = base.drop(columns=["ALT_MEAN_KM"]); cases["missing column"] = c
c = base.copy().astype(object); c["PERIGEE_KM"] = "abc"; cases["string in PERIGEE_KM"] = c
c = base.copy(); c["ECCENTRICITY"] = 1.5; cases["ecc = 1.5"] = c
c = base.copy(); c["PERIGEE_KM"] = -500.0; c["APOGEE_KM"] = -300.0; c["ALT_MEAN_KM"] = -400.0; cases["negative altitude"] = c
c = base.copy(); c["MEAN_MOTION"] = 0.0; cases["mean_motion = 0"] = c
c = base.copy(); c["MEAN_MOTION"] = np.inf; cases["mean_motion = inf"] = c
rows4, bad4 = [], 0
for name, fr in cases.items():
    try:
        bare = f"p={HG.predict_proba(fr)[0, 1]:.3f}"
    except Exception as ex:
        bare = f"raises {type(ex).__name__}"

    try:
        st = G.guarded_predict(fr).iloc[0]["status"]
        safe = st != "OK"
        g = st[:55]
    except Exception as ex:
        g, safe = f"raises {type(ex).__name__} (loud)", True

    bad4 += int(not safe)
    rows4.append((name, bare, g, "ok" if safe else "XX"))

print(pd.DataFrame(rows4, columns=["case", "bare HistGB", "guarded", "safe"]).to_string(index=False))
print()
rec("T4 edge rows", "PASS" if bad4 == 0 else "FAIL", f"guard blocks/flags {len(cases) - bad4}/{len(cases)}. NaN: HistGB native, LogReg median impute")

# T5
B2 = joblib.load(f"{ROOT}/models/debris_classifier_bundle.joblib")
p1, p2 = HG.predict_proba(D[FEATS])[:, 1], HG.predict_proba(D[FEATS])[:, 1]
p3 = B2["models"]["HistGB(balanced)"].predict_proba(D[FEATS])[:, 1]
l1, l2 = LR.predict_proba(D[FEATS])[:, 1], B2["models"]["LogReg(balanced)"].predict_proba(D[FEATS])[:, 1]
det = np.array_equal(p1, p2) and np.array_equal(p1, p3) and np.array_equal(l1, l2)
rec("T5 determinism", "PASS" if det else "FAIL", f"repeat + fresh reload identical: {det}")

# T6
FRf = None
try:
    resp = requests.get("https://celestrak.org/NORAD/elements/gp.php?GROUP=active&FORMAT=csv", timeout=90, headers={"User-Agent": "Mozilla/5.0"})
    resp.raise_for_status()
    FR = pd.read_csv(StringIO(resp.text))
    FRb = G.build_features(FR)
    FRf = pd.concat([FRb, G.guarded_predict(FRb[FEATS])], axis=1)
except Exception as ex:
    rec("T6 fresh active file", "FAIL", f"download/parse failed: {type(ex).__name__}: {str(ex)[:80]}")

if FRf is not None:
    okr = FRf[~FRf["status"].str.startswith("REFUSED")]
    rate = float(okr["pred"].mean())
    FRf["in_train"] = FRf["NORAD_CAT_ID"].isin(D["NORAD_CAT_ID"]) if "NORAD_CAT_ID" in D.columns else np.nan
    print(f"Downloaded {len(FRf)} active objects at {datetime.datetime.now(IST).strftime('%Y-%m-%d %H:%M IST')} | refused {int(FRf['status'].str.startswith('REFUSED').sum())}")
    print(f"Predicted-debris rate: {rate*100:.2f}% ({int(okr['pred'].sum())}/{len(okr)})")
    print("Top 10 by debris probability:")
    print(okr.sort_values("p_debris", ascending=False).head(10)[["OBJECT_NAME", "NORAD_CAT_ID", "p_debris", "PERIGEE_KM", "APOGEE_KM", "INCLINATION_display_only", "in_train"]].round(3).to_string(index=False))
    print()
    rec("T6 fresh active file", "PASS" if rate <= 0.05 else "FLAG", f"debris rate {rate*100:.2f}% (flag if >5%). Overlaps training actives, not independent")

# T7
def nonleo(frame, preds, label_txt, y_true=None):
    m = frame["APOGEE_KM"] > 2000
    geo = (frame["PERIGEE_KM"] > 34000) & (frame["APOGEE_KM"] < 37000)
    out = {}
    for nm, mk in {"non-LEO": m, "GEO-like": m & geo, "HEO-like": m & (frame["ECCENTRICITY"] > 0.25)}.items():
        sel_ = mk.values & (preds >= 0)
        if y_true is not None:
            sel_ = sel_ & (y_true == 0)

        out[nm] = (int(sel_.sum()), float(preds[sel_].mean()) if sel_.sum() else float("nan"))

    print(f"  {label_txt}: " + " | ".join(f"{k}: n={v[0]} rate={v[1]*100:.2f}%" for k, v in out.items()))
    return out


print("T7 outside-LEO debris rate:")
r_csv = nonleo(D[FEATS], gH["pred"].values, "training csv, true-active only", yv)
r_fr = nonleo(FRf[FEATS], FRf["pred"].values, "fresh active file") if FRf is not None else None
vals = [v[1] for v in r_csv.values() if v[0] > 0] + ([v[1] for v in r_fr.values() if v[0] > 0] if r_fr else [])
nn = r_csv["non-LEO"][0] + (r_fr["non-LEO"][0] if r_fr else 0)
worst = max(vals) if vals else 0.0
print()
rec("T7 outside LEO", "SKIP" if nn == 0 else ("PASS" if worst <= 0.01 else "FAIL"), f"worst debris rate {worst*100:.2f}% over {nn} non-LEO objects. Training had 0 non-LEO debris: unseen region, not skill")

print("\n================ SUMMARY ================")
print(pd.DataFrame(results, columns=["test", "result", "note"]).to_string(index=False))
bad = [r for _, r, _ in results if r == "FAIL"]
print("\nOVERALL:", "ALL PASS (flags/partials noted above)" if not bad else f"{len(bad)} FAIL")
