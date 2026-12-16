"""Data preprocessing for implicit-feedback recommendation.

Pipeline: raw transactions -> cleaned events -> user/item index maps
-> confidence-weighted interaction matrix -> temporal train/test split.
"""
from __future__ import annotations

import numpy as np
import pandas as pd
import scipy.sparse as sp


def load_transactions(path: str) -> pd.DataFrame:
    """Load and clean raw retail transactions.

    Cleaning rules:
      - drop rows without a CustomerID (guest checkouts can't be personalized)
      - drop cancellations (InvoiceNo starting with 'C') and non-positive quantities
      - drop non-product stock codes (postage, bank charges, manual adjustments)
      - keep (customer, product, timestamp, quantity, price)
    """
    df = pd.read_parquet(path) if path.endswith(".parquet") else pd.read_csv(path)
    df = df.dropna(subset=["CustomerID"])
    df = df[~df["InvoiceNo"].astype(str).str.startswith("C")]
    df = df[(df["Quantity"] > 0) & (df["UnitPrice"] > 0)]
    non_products = {"POST", "DOT", "M", "S", "AMAZONFEE", "BANK CHARGES", "PADS", "B", "CRUK"}
    df = df[~df["StockCode"].astype(str).isin(non_products)]
    df["CustomerID"] = df["CustomerID"].astype(int)
    df["StockCode"] = df["StockCode"].astype(str)
    df["Description"] = df["Description"].astype(str).str.strip()
    return df[["CustomerID", "StockCode", "Description", "Quantity", "UnitPrice", "InvoiceDate"]]


def temporal_split(df: pd.DataFrame, test_days: int = 30) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Split by time, never randomly: the model must predict *future* purchases.

    Random splits leak future information and inflate offline metrics.
    """
    cutoff = df["InvoiceDate"].max() - pd.Timedelta(days=test_days)
    train = df[df["InvoiceDate"] <= cutoff]
    test = df[df["InvoiceDate"] > cutoff]
    # Evaluate only on users/items the model has seen (standard protocol);
    # cold-start is handled separately by the content-based model.
    test = test[test["CustomerID"].isin(train["CustomerID"].unique())]
    test = test[test["StockCode"].isin(train["StockCode"].unique())]
    return train, test


def build_index(train: pd.DataFrame) -> tuple[dict, dict, dict, dict]:
    """Contiguous integer ids for users and items."""
    users = np.sort(train["CustomerID"].unique())
    items = np.sort(train["StockCode"].unique())
    u2i = {u: i for i, u in enumerate(users)}
    it2i = {s: i for i, s in enumerate(items)}
    i2u = {i: u for u, i in u2i.items()}
    i2it = {i: s for s, i in it2i.items()}
    return u2i, it2i, i2u, i2it


def build_interaction_matrix(
    train: pd.DataFrame, u2i: dict, it2i: dict, alpha: float = 40.0
) -> sp.csr_matrix:
    """Confidence-weighted implicit feedback matrix (Hu, Koren & Volinsky 2008).

    Purchases are positive-only signals; repeat purchases increase confidence.
    C_ui = 1 + alpha * log(1 + purchases_ui) tames heavy-tailed quantities.
    """
    g = (
        train.groupby(["CustomerID", "StockCode"])["Quantity"]
        .sum()
        .reset_index()
    )
    rows = g["CustomerID"].map(u2i).to_numpy()
    cols = g["StockCode"].map(it2i).to_numpy()
    conf = 1.0 + alpha * np.log1p(g["Quantity"].to_numpy().astype(np.float64))
    return sp.csr_matrix((conf, (rows, cols)), shape=(len(u2i), len(it2i)))


def ground_truth(test: pd.DataFrame, u2i: dict, it2i: dict) -> dict[int, set[int]]:
    """Map each test user to the set of items they actually bought in the test window."""
    gt: dict[int, set[int]] = {}
    for cust, stock in zip(test["CustomerID"], test["StockCode"]):
        if cust in u2i and stock in it2i:
            gt.setdefault(u2i[cust], set()).add(it2i[stock])
    return gt
