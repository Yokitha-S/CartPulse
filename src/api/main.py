"""CartPulse API + frontend server.

Run:  uvicorn src.api.main:app --host 0.0.0.0 --port 8000

Serves the single-page frontend from /static at the site root, and the
JSON API under /api/*:

  GET /api/health                     -> model + catalog stats
  GET /api/customers/sample?n=8       -> demo-ready customer ids
  GET /api/customer/{id}/history      -> what the customer actually bought
  GET /api/recommend/{id}?n=10        -> personalized hybrid recommendations
  GET /api/products/search?q=heart    -> catalog search by description
  GET /api/similar/{stock_code}?n=10  -> item-to-item (ALS latent space)
  GET /api/metrics                    -> offline benchmark results
"""
from __future__ import annotations

import json
import pickle
from contextlib import asynccontextmanager
from pathlib import Path

import numpy as np
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

ART = Path("results/artifacts.pkl")
METRICS = Path("results/metrics.json")
STATIC = Path(__file__).resolve().parents[2] / "static"

state: dict = {}


@asynccontextmanager
async def lifespan(app: FastAPI):
    if not ART.exists():
        raise RuntimeError("Run `python -m src.train` first to produce results/artifacts.pkl")
    with open(ART, "rb") as f:
        state.update(pickle.load(f))
    state["i2it"] = {v: k for k, v in state["it2i"].items()}
    state["i2u"] = {v: k for k, v in state["u2i"].items()}
    state["metrics"] = json.loads(METRICS.read_text()) if METRICS.exists() else {}
    yield
    state.clear()


app = FastAPI(title="CartPulse", version="2.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware, allow_origins=["*"], allow_methods=["GET"], allow_headers=["*"]
)


# --------------------------------------------------------------------- #
# helpers
# --------------------------------------------------------------------- #
def _hybrid_scores(u: int) -> np.ndarray:
    als, knn, w = state["als"], state["knn"], state["hybrid_w"]
    s1 = als.item_factors @ als.user_factors[u]
    s2 = np.asarray((knn.B[u] @ knn.S).todense()).ravel()
    s1 = (s1 - s1.min()) / (s1.max() - s1.min() + 1e-12)
    s2 = (s2 - s2.min()) / (s2.max() - s2.min() + 1e-12)
    return w * s1 + (1 - w) * s2


def _item(idx: int, **extra) -> dict:
    code = state["i2it"][int(idx)]
    return {"stock_code": code, "name": state["item_names"].get(code, ""), **extra}


# --------------------------------------------------------------------- #
# endpoints
# --------------------------------------------------------------------- #
@app.get("/api/health")
def health() -> dict:
    m = state["metrics"].get("hybrid", {})
    return {
        "status": "ok",
        "users": len(state["u2i"]),
        "items": len(state["it2i"]),
        "interactions": int(state["C"].nnz),
        "ndcg_at_10": round(m.get("ndcg@k", 0), 4),
        "hit_rate_at_10": round(m.get("hit_rate@k", 0), 4),
    }


@app.get("/api/customers/sample")
def customers_sample(n: int = 8, seed: int | None = None) -> dict:
    """Customers with mid-sized histories: rich enough to demo, small enough to read."""
    C = state["C"]
    counts = np.diff(C.indptr)
    eligible = np.where((counts >= 10) & (counts <= 60))[0]
    rng = np.random.default_rng(seed)
    picks = rng.choice(eligible, size=min(n, len(eligible)), replace=False)
    return {
        "customers": [
            {"customer_id": int(state["i2u"][int(u)]), "n_products": int(counts[u])}
            for u in picks
        ]
    }


@app.get("/api/customer/{customer_id}/history")
def history(customer_id: int, n: int = 12) -> dict:
    u2i = state["u2i"]
    if customer_id not in u2i:
        raise HTTPException(404, "Unknown customer")
    u = u2i[customer_id]
    C = state["C"]
    start, end = C.indptr[u], C.indptr[u + 1]
    idx, conf = C.indices[start:end], C.data[start:end]
    order = np.argsort(-conf)[:n]
    return {
        "customer_id": customer_id,
        "n_products_total": int(end - start),
        "history": [_item(idx[i], weight=round(float(conf[i]), 1)) for i in order],
    }


@app.get("/api/recommend/{customer_id}")
def recommend(customer_id: int, n: int = 10) -> dict:
    u2i = state["u2i"]
    if customer_id not in u2i:
        raise HTTPException(404, "Unknown customer — try one of the sample customers")
    u = u2i[customer_id]
    scores = _hybrid_scores(u)
    scores[state["C"][u].indices] = -np.inf  # never re-recommend owned items
    top = np.argpartition(-scores, n)[:n]
    top = top[np.argsort(-scores[top])]
    return {
        "customer_id": customer_id,
        "model": "hybrid (0.6 ALS + 0.4 ItemKNN)",
        "recommendations": [
            _item(i, score=round(float(scores[i]), 4), rank=r + 1)
            for r, i in enumerate(top)
        ],
    }


@app.get("/api/products/search")
def product_search(q: str, n: int = 8) -> dict:
    q = q.strip().upper()
    if len(q) < 2:
        return {"results": []}
    names = state["item_names"]
    hits = [
        {"stock_code": code, "name": name}
        for code, name in names.items()
        if q in name.upper()
    ]
    hits.sort(key=lambda h: (len(h["name"]), h["name"]))
    return {"results": hits[:n]}


@app.get("/api/similar/{stock_code}")
def similar(stock_code: str, n: int = 8) -> dict:
    it2i = state["it2i"]
    if stock_code not in it2i:
        raise HTTPException(404, "Unknown stock code")
    i = it2i[stock_code]
    recs = state["als"].similar_items(i, n=n)
    return {
        "stock_code": stock_code,
        "name": state["item_names"].get(stock_code, ""),
        "similar": [_item(j, similarity=round(s, 4)) for j, s in recs],
    }


@app.get("/api/metrics")
def metrics() -> dict:
    return state["metrics"]


# Static frontend — mounted last so /api/* routes win.
app.mount("/", StaticFiles(directory=str(STATIC), html=True), name="static")
