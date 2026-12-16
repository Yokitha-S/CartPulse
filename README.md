# CartPulse — Hybrid Product Recommendation Engine *(Draft for Final Review)*

> **Attribution & Licensing Notice:** CartPulse is a frontend UI/UX redesign and portfolio presentation built on top of the original **RetailRadar** recommendation engine repository. All upstream recommendation algorithms, training scripts, dataset preprocessing, evaluation logic, and FastAPI backend endpoints are preserved from the original repository. **No `LICENSE` file was identified in the upstream repository**—this README remains a draft for final review, and the modified source must **not** be published or redistributed until permission or licensing from the original author is resolved.

---

## Overview

CartPulse is an end-to-end e-commerce product recommendation application built on **542K real retail transactions** from the [UCI Online Retail](https://archive.ics.uci.edu/dataset/352/online+retail) dataset. It pairs an implicit-feedback hybrid recommender backend (FastAPI + NumPy/SciPy) with a modern, responsive, zero-build Vanilla HTML/CSS/JavaScript storefront and evaluation analytics workspace.

---

## Features

### Frontend & User Experience (Implemented)
- **Sticky Navigation & Hero Storefront:** Responsive header with section links, synchronized global product search, live model KPI pills, mobile drawer menu, and catalog keyword shortcuts.
- **Recommendation Dashboard:**
  - Sampled shopper selector + validated Customer ID lookup.
  - Interactive customer purchase history list (click any past purchase to explore similar products).
  - Reusable product cards rendered in a responsive 2-column grid with rank badges, SKU codes, match score meters, deterministic monogram placeholders, and **Find Similar** actions.
- **Product Discovery & Recursive Similar-Product Navigation:**
  - Debounced catalog search (`/api/products/search`), keyword filter chips, and ALS latent-space neighbor exploration (`/api/similar/{stock_code}`).
  - Navigation history stack (**Previous Product**, **Back to Recommendations**, **Close**) that preserves dashboard state.
- **Six-Metric Offline Analytics Dashboard:**
  - Custom responsive inline SVG bar charts comparing `Popularity`, `Item-KNN`, `ALS (scratch)`, and `Hybrid` across all six evaluation metrics (`Precision@10`, `Recall@10`, `NDCG@10`, `Hit Rate@10`, `MAP@10`, `Catalog Coverage`) from `results/metrics.json`.
  - Dynamic percentage-lift KPI cards and explicit offline-evaluation disclaimer.
- **Resilience & Accessibility:** `AbortController` stale-request cancellation, inline retry actions, skeleton loaders, skip-to-content link, sequential heading hierarchy, and responsive breakpoints down to `360px`.

### Recommendation & Evaluation Pipeline (Upstream)
- **Confidence-Weighted Implicit ALS** (`src/models/als.py`): Derived from Hu, Koren & Volinsky (ICDM 2008), implemented with closed-form ridge solves and confidence weights $C_{ui} = 1 + 40 \cdot \log(1 + \text{qty})$.
- **Item-to-Item Collaborative Filtering** (`src/models/neighbors.py`): Cosine similarity over top-100 co-purchased neighbors (`ItemKNN`).
- **Hybrid Ranker** (`src/api/main.py`): Normalized score blend (`0.6 ALS + 0.4 Item-KNN`) with owned-item filtering.
- **TF-IDF Content Model** (`src/models/neighbors.py`): Description-based content similarity for cold-start items.
- **Temporal Holdout Evaluation** (`src/evaluation/metrics.py`): 30-day temporal split across 1,378 test users.

---

## Architecture

```text
Raw Transactions (UCI Online Retail, 542K rows)
        │  clean & index (src/data/preprocess.py)
        ▼
Confidence Matrix  C_ui = 1 + 40·log(1 + qty)
        │  30-day temporal train/test split
        ├──► ImplicitALS (64 factors) ──┐
        ├──► ItemKNN (top-100 cosine)  ─┼─► Hybrid Ranker (0.6 ALS + 0.4 KNN)
        └──► TF-IDF Content Model ──────┘         │
                                                  ▼
                                      FastAPI (/api/* + /static)
                                                  │
                                                  ▼
                         CartPulse Frontend (HTML5 / CSS3 / Vanilla JS / SVG)
```

---

## Technology Stack

- **Backend & ML (Upstream):** Python 3.12+, FastAPI, Uvicorn, NumPy, SciPy, Pandas, scikit-learn
- **Frontend (Redesigned):** Zero-build Vanilla HTML5, CSS3, ES6+ JavaScript, inline SVG charts
- **Deployment:** Render Blueprint ([render.yaml](render.yaml))

---

## Screenshots

*(Captured via automated Playwright testing against an isolated mock FastAPI server; `results/metrics.json` was served directly from the repository.)*

### Desktop (`1440 × 900`)
![CartPulse Desktop View](screenshots/cartpulse_desktop_1440x900.png)

### Mobile (`390 × 844`)
![CartPulse Mobile View](screenshots/cartpulse_mobile_390x844.png)

---

## Setup & Execution

```bash
# 1. Install Python dependencies (if requirements.txt is present in your environment)
pip install fastapi uvicorn numpy scipy pandas scikit-learn

# 2. Download the UCI Online Retail dataset (not executed in this environment)
python scripts/download_data.py

# 3. Train models and generate results/artifacts.pkl (not executed in this environment)
python -m src.train

# 4. Start the FastAPI server (requires results/artifacts.pkl)
uvicorn src.api.main:app --host 0.0.0.0 --port 8000
```

---

## Project Structure

```text
├── .gitignore                # Excludes venvs, caches, secrets, datasets, and artifacts
├── README.md                 # Project documentation (draft for final review)
├── render.yaml               # Render deployment blueprint (service: cart-pulse)
├── results/
│   └── metrics.json          # Offline evaluation metrics (30-day temporal holdout)
├── screenshots/
│   ├── cartpulse_desktop_1440x900.png
│   └── cartpulse_mobile_390x844.png
├── scripts/
│   └── download_data.py      # Upstream dataset download script
├── src/
│   ├── api/
│   │   └── main.py           # FastAPI server (/api/* endpoints + static mount)
│   ├── data/
│   │   └── preprocess.py     # Upstream cleaning, indexing, temporal split
│   ├── evaluation/
│   │   └── metrics.py        # Upstream ranking & coverage metrics
│   ├── models/
│   │   ├── als.py            # Upstream Implicit ALS implementation
│   │   └── neighbors.py      # Upstream ItemKNN, Popularity, TF-IDF, Hybrid
│   └── train.py              # Upstream training & benchmarking entrypoint
└── static/
    ├── index.html            # Redesigned storefront & analytics HTML
    ├── styles.css            # Design system & responsive CSS
    └── app.js                # Vanilla JS UI, SVG charts, and API client
```

---

## Testing & Verification Disclosure

- **Frontend Browser Testing (Verified with Mock API):** Automated Playwright tests in headless Chrome passed across homepage rendering, customer selection, purchase history, personalized recommendations, global product search, recursive similar-product navigation, six-metric SVG analytics, empty/validation/404 error states, mobile menu toggle, and zero horizontal overflow at `1440×900` and `390×844` with `0` unexpected console/page/network errors. These tests ran against an **isolated mock FastAPI server**.
- **Live Model Inference (Not Yet Verified):** `results/artifacts.pkl` is not present locally, and dataset download / model training have not been executed. Live ML inference and end-to-end production backend serving remain **untested**.

---

## Contributions & Upstream Attribution

- **My Contributions:** Complete frontend UI/UX redesign (`static/index.html`, `static/styles.css`, `static/app.js`), reusable product cards, interactive purchase-history & similar-product navigation, six-metric SVG analytics dashboard, `AbortController` request safety, accessibility polish, and CartPulse rebranding (`render.yaml`, `src/api/main.py` title/docstring, `README.md`, `screenshots/`).
- **Upstream Attribution:** Original **RetailRadar** ML pipeline, FastAPI backend architecture, and offline evaluation metrics; [UCI Online Retail Dataset](https://archive.ics.uci.edu/dataset/352/online+retail); Hu, Y., Koren, Y., & Volinsky, C. (2008), *Collaborative Filtering for Implicit Feedback Datasets*, IEEE ICDM.
