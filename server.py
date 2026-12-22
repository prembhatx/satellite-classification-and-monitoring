"""server.py - FastAPI wrapper around guarded_predict.py for the Satellite Tracker.

Put this file in the project root (next to guarded_predict.py) and run:
    pip install fastapi "uvicorn[standard]"
    python server.py
API:  http://127.0.0.1:8000   (docs: /docs)
"""
import os, math
from typing import Any, Dict, List, Optional

import numpy as np
import pandas as pd
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

# Project root = folder that holds this file (models/, config/, data/ live here).
os.environ.setdefault("DEBRIS_ROOT", os.path.dirname(os.path.abspath(__file__)))
import guarded_predict as G

MODEL_NAME = "HistGB(balanced)"
REQUIRED_RAW_COLS = ["NORAD_CAT_ID", "MEAN_MOTION", "ECCENTRICITY", "BSTAR", "MEAN_MOTION_DOT"]
MAX_BATCH = 50000

app = FastAPI(title="Debris classifier API")
# The tracker is opened from file:// (origin "null"), so allow any origin. Local use only.
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])


class Batch(BaseModel):
    sats: List[Dict[str, Any]]
    columns: Optional[List[str]] = None


@app.on_event("startup")
def _warm():
    G.load()          # load model once, fail early if files are missing


@app.get("/health")
@app.get("/api/health")
def health():
    S = G.load()
    return {"ok": True, "model": MODEL_NAME, "threshold": S["thr"][MODEL_NAME], "features": S["feats"]}


@app.post("/predict")
@app.post("/api/predict")
def predict(batch: Batch):
    if batch.columns is not None:
        col_set = {str(c).strip().upper() for c in batch.columns}
        missing_hdr = [c for c in REQUIRED_RAW_COLS if c not in col_set]
        if missing_hdr:
            raise HTTPException(
                status_code=400,
                detail=f"Missing required column(s): {', '.join(missing_hdr)}",
            )

    sats = batch.sats[:MAX_BATCH]
    if not sats:
        return {"model": MODEL_NAME, "count": 0, "results": {}}

    # Keep only required raw columns + optional display name; never pass label/type/prediction cols
    allowed_cols = REQUIRED_RAW_COLS + ["OBJECT_NAME"]
    norm_rows = []
    for row in sats:
        upper_row = {str(k).strip().upper(): v for k, v in row.items()}
        norm_rows.append(upper_row)

    present_cols = set().union(*(r.keys() for r in norm_rows))
    missing = [c for c in REQUIRED_RAW_COLS if c not in present_cols]
    if missing:
        raise HTTPException(
            status_code=400,
            detail=f"Missing required column(s): {', '.join(missing)}",
        )

    gp = pd.DataFrame([{c: r.get(c, None) for c in allowed_cols} for r in norm_rows])
    # Pass raw values through guarded_predict (predict_raw -> build_features -> guarded_predict)
    out = G.predict_raw(gp, MODEL_NAME)
    res = {}
    for nid, p, pred, st in zip(out["NORAD_CAT_ID"], out["p_debris"], out["pred"], out["status"]):
        try:
            nid_int = int(nid)
        except (TypeError, ValueError):
            continue
        ok = isinstance(p, (int, float, np.floating)) and not math.isnan(p)
        res[nid_int] = {
            "p": round(float(p), 4) if ok else None,       # probability of "debris-like"
            "pred": int(pred),                              # 1 debris-like, 0 active-like, -1 refused
            "status": str(st).split(":")[0],                # OK | WARN | REFUSED
            "note": str(st)[:160] if str(st) != "OK" else ""
        }
    return {"model": MODEL_NAME, "count": len(res), "results": res}


DIST_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "dist")
if os.path.isdir(DIST_DIR) and os.path.isfile(os.path.join(DIST_DIR, "index.html")):
    app.mount("/", StaticFiles(directory=DIST_DIR, html=True), name="frontend")


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="127.0.0.1", port=8000)
