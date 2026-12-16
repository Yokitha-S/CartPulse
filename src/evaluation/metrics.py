"""Top-K ranking metrics for offline recommender evaluation."""
from __future__ import annotations

import numpy as np


def precision_at_k(recommended: list[int], relevant: set[int], k: int) -> float:
    if k == 0:
        return 0.0
    return len(set(recommended[:k]) & relevant) / k


def recall_at_k(recommended: list[int], relevant: set[int], k: int) -> float:
    if not relevant:
        return 0.0
    return len(set(recommended[:k]) & relevant) / len(relevant)


def hit_rate_at_k(recommended: list[int], relevant: set[int], k: int) -> float:
    return 1.0 if set(recommended[:k]) & relevant else 0.0


def ndcg_at_k(recommended: list[int], relevant: set[int], k: int) -> float:
    dcg = sum(
        1.0 / np.log2(rank + 2)
        for rank, item in enumerate(recommended[:k])
        if item in relevant
    )
    ideal = sum(1.0 / np.log2(rank + 2) for rank in range(min(len(relevant), k)))
    return dcg / ideal if ideal > 0 else 0.0


def mean_average_precision_at_k(recommended: list[int], relevant: set[int], k: int) -> float:
    hits, score = 0, 0.0
    for rank, item in enumerate(recommended[:k]):
        if item in relevant:
            hits += 1
            score += hits / (rank + 1)
    return score / min(len(relevant), k) if relevant else 0.0


def evaluate_model(model, seen, ground_truth: dict[int, set[int]], k: int = 10) -> dict:
    """Average all metrics over test users; also report catalog coverage."""
    agg = {"precision@k": [], "recall@k": [], "ndcg@k": [], "hit_rate@k": [], "map@k": []}
    recommended_items: set[int] = set()
    for u, relevant in ground_truth.items():
        recs = [i for i, _ in model.recommend(u, seen, n=k)]
        recommended_items.update(recs)
        agg["precision@k"].append(precision_at_k(recs, relevant, k))
        agg["recall@k"].append(recall_at_k(recs, relevant, k))
        agg["ndcg@k"].append(ndcg_at_k(recs, relevant, k))
        agg["hit_rate@k"].append(hit_rate_at_k(recs, relevant, k))
        agg["map@k"].append(mean_average_precision_at_k(recs, relevant, k))
    out = {m: float(np.mean(v)) for m, v in agg.items()}
    out["catalog_coverage"] = len(recommended_items) / seen.shape[1]
    out["n_test_users"] = len(ground_truth)
    return out
