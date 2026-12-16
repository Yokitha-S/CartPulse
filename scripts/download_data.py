"""Download the UCI Online Retail dataset and convert to parquet."""
import io
import urllib.request
import zipfile
from pathlib import Path

import pandas as pd

URL = "https://archive.ics.uci.edu/static/public/352/online+retail.zip"

def main() -> None:
    Path("data").mkdir(exist_ok=True)
    print("Downloading UCI Online Retail (~23 MB)...")
    with urllib.request.urlopen(URL) as r:
        z = zipfile.ZipFile(io.BytesIO(r.read()))
    with z.open("Online Retail.xlsx") as f:
        df = pd.read_excel(f)
    for c in ["InvoiceNo", "StockCode", "Description"]:
        df[c] = df[c].astype(str)
    df.to_parquet("data/online_retail.parquet")
    print(f"Saved data/online_retail.parquet ({len(df):,} rows)")

if __name__ == "__main__":
    main()
