"""Implicit-feedback Alternating Least Squares, implemented from scratch.

Reference: Hu, Koren & Volinsky, "Collaborative Filtering for Implicit
Feedback Datasets" (ICDM 2008).

We factorize the preference matrix P (p_ui = 1 if user u interacted with
item i) weighted by confidence C (c_ui grows with purchase count), by
minimizing:

    sum_{u,i} c_ui * (p_ui - x_u^T y_i)^2 + reg * (||X||^2 + ||Y||^2)

Each ALS half-step has a closed-form ridge-regression solution per
user/item. The (Y^T Y + Y^T (C^u - I) Y) trick makes each solve
O(k^2 * n_u + k^3) instead of O(k^2 * n_items).
"""
from __future__ import annotations

import numpy as np
import scipy.sparse as sp


class ImplicitALS:
    def __init__(
        self,
        factors: int = 64,
        regularization: float = 0.05,
        iterations: int = 15,
        seed: int = 42,
    ):
        self.k = factors
        self.reg = regularization
        self.iters = iterations
        self.rng = np.random.default_rng(seed)
        self.user_factors: np.ndarray | None = None
        self.item_factors: np.ndarray | None = None

    # ------------------------------------------------------------------ #
    def fit(self, C: sp.csr_matrix, verbose: bool = True) -> "ImplicitALS":
        n_users, n_items = C.shape
        X = self.rng.normal(0, 0.01, (n_users, self.k))
        Y = self.rng.normal(0, 0.01, (n_items, self.k))
        Cui, Ciu = C.tocsr(), C.T.tocsr()

        for it in range(self.iters):
            X = self._least_squares(Cui, X, Y)
            Y = self._least_squares(Ciu, Y, X)
            if verbose:
                print(f"  ALS iter {it + 1}/{self.iters}")

        self.user_factors, self.item_factors = X, Y
        return self

    def _least_squares(self, Cui: sp.csr_matrix, X: np.ndarray, Y: np.ndarray) -> np.ndarray:
        """Solve one ALS half-step: fix Y, solve for every row of X in closed form."""
        YtY = Y.T @ Y + self.reg * np.eye(self.k)
        X_new = np.zeros_like(X)
        for u in range(Cui.shape[0]):
            start, end = Cui.indptr[u], Cui.indptr[u + 1]
            idx = Cui.indices[start:end]
            if len(idx) == 0:
                continue
            conf = Cui.data[start:end]
            Yu = Y[idx]  # (n_u, k)
            # A = YtY + Yu^T (Cu - I) Yu ; b = Yu^T Cu p_u  (p_u = 1 on observed)
            A = YtY + (Yu * (conf - 1.0)[:, None]).T @ Yu
            b = Yu.T @ conf
            X_new[u] = np.linalg.solve(A, b)
        return X_new

    # ------------------------------------------------------------------ #
    def recommend(
        self, user_idx: int, seen: sp.csr_matrix, n: int = 10, filter_seen: bool = True
    ) -> list[tuple[int, float]]:
        scores = self.item_factors @ self.user_factors[user_idx]
        if filter_seen:
            seen_items = seen[user_idx].indices
            scores[seen_items] = -np.inf
        top = np.argpartition(-scores, n)[:n]
        top = top[np.argsort(-scores[top])]
        return [(int(i), float(scores[i])) for i in top]

    def similar_items(self, item_idx: int, n: int = 10) -> list[tuple[int, float]]:
        Y = self.item_factors
        norms = np.linalg.norm(Y, axis=1) + 1e-12
        sims = (Y @ Y[item_idx]) / (norms * norms[item_idx])
        sims[item_idx] = -np.inf
        top = np.argpartition(-sims, n)[:n]
        top = top[np.argsort(-sims[top])]
        return [(int(i), float(sims[i])) for i in top]
