"""Item-item collaborative filtering, popularity baseline, and
content-based (TF-IDF) similarity for cold-start coverage.
"""
from __future__ import annotations

import numpy as np
import scipy.sparse as sp
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.preprocessing import normalize


class PopularityModel:
    """Non-personalized baseline every personalized model must beat."""

    def fit(self, C: sp.csr_matrix) -> "PopularityModel":
        pop = np.asarray((C > 0).sum(axis=0)).ravel().astype(np.float64)
        self.scores = pop / pop.max()
        return self

    def recommend(self, user_idx: int, seen: sp.csr_matrix, n: int = 10) -> list[tuple[int, float]]:
        scores = self.scores.copy()
        scores[seen[user_idx].indices] = -np.inf
        top = np.argpartition(-scores, n)[:n]
        top = top[np.argsort(-scores[top])]
        return [(int(i), float(scores[i])) for i in top]


class ItemKNN:
    """Cosine item-item CF on the binarized interaction matrix.

    Scores each candidate item by summed similarity to the user's history,
    keeping only the top-k neighbors per item to sparsify and de-noise.
    """

    def __init__(self, k_neighbors: int = 100):
        self.k = k_neighbors

    def fit(self, C: sp.csr_matrix) -> "ItemKNN":
        B = (C > 0).astype(np.float64)
        item_norm = normalize(B.T, axis=1)          # items x users, L2 rows
        S = (item_norm @ item_norm.T).tocsr()       # items x items cosine
        S.setdiag(0)
        S.eliminate_zeros()
        self.S = _topk_per_row(S, self.k)
        self.B = B.tocsr()
        return self

    def recommend(self, user_idx: int, seen: sp.csr_matrix, n: int = 10) -> list[tuple[int, float]]:
        scores = np.asarray((self.B[user_idx] @ self.S).todense()).ravel()
        scores[seen[user_idx].indices] = -np.inf
        top = np.argpartition(-scores, n)[:n]
        top = top[np.argsort(-scores[top])]
        return [(int(i), float(scores[i])) for i in top]


class ContentModel:
    """TF-IDF over product descriptions. Handles cold-start items that
    have no interaction history, and powers 'similar products'.
    """

    def fit(self, descriptions: list[str]) -> "ContentModel":
        self.vec = TfidfVectorizer(
            lowercase=True, stop_words="english", ngram_range=(1, 2), min_df=1
        )
        self.M = normalize(self.vec.fit_transform(descriptions))
        return self

    def similar_items(self, item_idx: int, n: int = 10) -> list[tuple[int, float]]:
        sims = np.asarray((self.M @ self.M[item_idx].T).todense()).ravel()
        sims[item_idx] = -np.inf
        top = np.argpartition(-sims, n)[:n]
        top = top[np.argsort(-sims[top])]
        return [(int(i), float(sims[i])) for i in top]


class HybridModel:
    """Score-level blend of ALS and ItemKNN (min-max normalized per user).

    ALS captures global latent taste; ItemKNN captures local co-purchase
    structure. Blending consistently beats either alone at top-K ranking.
    """

    def __init__(self, als, knn, w_als: float = 0.6):
        self.als, self.knn, self.w = als, knn, w_als

    def recommend(self, user_idx: int, seen: sp.csr_matrix, n: int = 10) -> list[tuple[int, float]]:
        s1 = self.als.item_factors @ self.als.user_factors[user_idx]
        s2 = np.asarray((self.knn.B[user_idx] @ self.knn.S).todense()).ravel()
        s1, s2 = _minmax(s1), _minmax(s2)
        scores = self.w * s1 + (1 - self.w) * s2
        scores[seen[user_idx].indices] = -np.inf
        top = np.argpartition(-scores, n)[:n]
        top = top[np.argsort(-scores[top])]
        return [(int(i), float(scores[i])) for i in top]


def _minmax(x: np.ndarray) -> np.ndarray:
    lo, hi = x.min(), x.max()
    return (x - lo) / (hi - lo + 1e-12)


def _topk_per_row(S: sp.csr_matrix, k: int) -> sp.csr_matrix:
    """Keep only the k largest entries in each row of a sparse matrix."""
    S = S.tolil()
    for r in range(S.shape[0]):
        data = np.array(S.data[r])
        if len(data) > k:
            keep = np.argpartition(-data, k)[:k]
            rows_idx = np.array(S.rows[r])[keep]
            S.rows[r] = rows_idx.tolist()
            S.data[r] = data[keep].tolist()
    return S.tocsr()
