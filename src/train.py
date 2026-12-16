"""Train and benchmark all models with a temporal split, then persist
artifacts for the serving API.

Usage:  python -m src.train --data data/online_retail.parquet
"""
from __future__ import annotations

import argparse
import json
import pickle
import time
from pathlib import Path

from src.data.preprocess import (
    build_index,
    build_interaction_matrix,
    ground_truth,
    load_transactions,
    temporal_split,
)
from src.evaluation.metrics import evaluate_model
from src.models.als import ImplicitALS
from src.models.neighbors import ContentModel, HybridModel, ItemKNN, PopularityModel


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", default="data/online_retail.parquet")
    ap.add_argument("--test-days", type=int, default=30)
    ap.add_argument("--factors", type=int, default=64)
    ap.add_argument("--k", type=int, default=10)
    ap.add_argument("--out", default="results")
    args = ap.parse_args()

    print("Loading + cleaning transactions...")
    df = load_transactions(args.data)
    train, test = temporal_split(df, test_days=args.test_days)
    print(f"  train events: {len(train):,} | test events: {len(test):,}")

    u2i, it2i, _, i2it = build_index(train)
    C = build_interaction_matrix(train, u2i, it2i)
    gt = ground_truth(test, u2i, it2i)
    print(f"  users: {len(u2i):,} | items: {len(it2i):,} | test users: {len(gt):,}")
    density = C.nnz / (C.shape[0] * C.shape[1])
    print(f"  matrix density: {density:.4%}")

    models = {}
    print("\nTraining Popularity baseline...")
    models["popularity"] = PopularityModel().fit(C)

    print("Training ItemKNN (cosine, top-100 neighbors)...")
    t0 = time.time()
    models["item_knn"] = ItemKNN(k_neighbors=100).fit(C)
    print(f"  done in {time.time() - t0:.1f}s")

    print(f"Training ImplicitALS (factors={args.factors})...")
    t0 = time.time()
    models["als"] = ImplicitALS(factors=args.factors, iterations=15).fit(C)
    print(f"  done in {time.time() - t0:.1f}s")

    models["hybrid"] = HybridModel(models["als"], models["item_knn"], w_als=0.6)

    print("Fitting content model (TF-IDF on product descriptions)...")
    desc = (
        train.groupby("StockCode")["Description"]
        .agg(lambda s: s.mode().iloc[0])
        .reindex([i2it[i] for i in range(len(it2i))])
        .fillna("")
        .tolist()
    )
    content = ContentModel().fit(desc)

    print(f"\nEvaluating @K={args.k} on {len(gt):,} test users...")
    results = {}
    for name in ["popularity", "item_knn", "als", "hybrid"]:
        results[name] = evaluate_model(models[name], C, gt, k=args.k)
        r = results[name]
        print(
            f"  {name:>10} | P@{args.k}: {r['precision@k']:.4f} | "
            f"R@{args.k}: {r['recall@k']:.4f} | NDCG@{args.k}: {r['ndcg@k']:.4f} | "
            f"HR@{args.k}: {r['hit_rate@k']:.4f} | MAP@{args.k}: {r['map@k']:.4f} | "
            f"cov: {r['catalog_coverage']:.2%}"
        )

    out = Path(args.out)
    out.mkdir(exist_ok=True)
    with open(out / "metrics.json", "w") as f:
        json.dump(results, f, indent=2)

    item_names = dict(zip([i2it[i] for i in range(len(it2i))], desc))
    with open(out / "artifacts.pkl", "wb") as f:
        pickle.dump(
            {
                "als": models["als"],
                "knn": models["item_knn"],
                "hybrid_w": 0.6,
                "content": content,
                "C": C,
                "u2i": u2i,
                "it2i": it2i,
                "item_names": item_names,
            },
            f,
        )
    print(f"\nSaved metrics + serving artifacts to {out}/")


if __name__ == "__main__":
    main()
