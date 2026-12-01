"""
train_model.py - fits and checks the ImmunoAgent explainable risk model.

What it does (in plain English):
  1. Makes a synthetic (made-up) training set whose true pattern matches the
     illustrative weights used in js/model.js, OR loads your own CSV file.
  2. Fits a logistic-regression model (a simple, explainable model where each
     input has one weight that can be shown as a bar).
  3. Checks it on data it has not seen: AUROC (how well it ranks people),
     Brier score (how close the probabilities are) and a calibration table.
  4. Saves the learned weights to model/output/weights.json so they can be
     pasted into js/model.js after review by the clinical safety officer.

Run:   python model/train_model.py              (synthetic data)
       python model/train_model.py --csv my.csv (your own data; columns = feature ids + "outcome")

Synthetic data is for demonstrating the method only. Real use needs consented,
local data, a data protection impact assessment and clinical safety sign-off.
"""
import argparse
import json
import os

import numpy as np

try:
    import pandas as pd
    from sklearn.linear_model import LogisticRegression
    from sklearn.metrics import brier_score_loss, roc_auc_score
    from sklearn.model_selection import train_test_split
except ImportError as exc:  # pragma: no cover
    raise SystemExit("Please run: pip install -r requirements.txt") from exc

# Feature definitions: id, plain-English label, illustrative weight, reference value,
# and how to simulate it (("binary", prevalence) or ("int", low, high)).
FEATURES = [
    {"id": "earSinus", "label": "4+ ear/sinus infections a year", "w": 0.7, "ref": 0, "sim": ("binary", 0.25)},
    {"id": "pneumonia", "label": "2+ pneumonias", "w": 0.95, "ref": 0, "sim": ("binary", 0.12)},
    {"id": "lowIgG", "label": "Low IgG", "w": 1.3, "ref": 0, "sim": ("binary", 0.1)},
    {"id": "iv", "label": "Needs IV antibiotics", "w": 0.8, "ref": 0, "sim": ("binary", 0.1)},
    {"id": "family", "label": "Family history", "w": 0.9, "ref": 0, "sim": ("binary", 0.05)},
    {"id": "diarrhoea", "label": "Chronic diarrhoea with weight loss", "w": 0.6, "ref": 0, "sim": ("binary", 0.08)},
    {"id": "abscess", "label": "Deep abscesses", "w": 0.6, "ref": 0, "sim": ("binary", 0.05)},
    {"id": "thrush", "label": "Persistent thrush", "w": 0.55, "ref": 0, "sim": ("binary", 0.08)},
    {"id": "growth", "label": "Normal growth and weight", "w": -0.35, "ref": 0, "sim": ("binary", 0.8)},
    {"id": "oralOK", "label": "Infections clear with oral antibiotics", "w": -0.5, "ref": 0, "sim": ("binary", 0.7)},
]
B0 = -3.0
SEED = 2027


def simulate(n=5000, seed=SEED):
    """Create a made-up cohort whose true log-odds follow the illustrative weights."""
    rng = np.random.default_rng(seed)
    cols = {}
    for f in FEATURES:
        kind = f["sim"][0]
        if kind == "binary":
            cols[f["id"]] = rng.binomial(1, f["sim"][1], n)
        else:
            cols[f["id"]] = rng.integers(f["sim"][1], f["sim"][2] + 1, n)
    df = pd.DataFrame(cols)
    logit = B0 + sum(f["w"] * (df[f["id"]] - f["ref"]) for f in FEATURES)
    p = 1 / (1 + np.exp(-logit))
    df["outcome"] = rng.binomial(1, p)
    return df


def fit(df):
    ids = [f["id"] for f in FEATURES]
    X = df[ids].astype(float).values - np.array([f["ref"] for f in FEATURES])
    y = df["outcome"].values
    Xtr, Xte, ytr, yte = train_test_split(X, y, test_size=0.3, random_state=SEED, stratify=y)
    model = LogisticRegression(C=10.0, max_iter=2000)
    model.fit(Xtr, ytr)
    prob = model.predict_proba(Xte)[:, 1]
    bins = np.clip((prob * 5).astype(int), 0, 4)
    calib = [
        {"band": f"{b*20}-{b*20+20}%", "n": int((bins == b).sum()),
          "predicted": float(prob[bins == b].mean()) if (bins == b).any() else None,
          "observed": float(yte[bins == b].mean()) if (bins == b).any() else None}
        for b in range(5)
    ]
    return {
        "auroc": float(roc_auc_score(yte, prob)),
        "brier": float(brier_score_loss(yte, prob)),
        "intercept": float(model.intercept_[0]),
        "weights": {f["id"]: float(w) for f, w in zip(FEATURES, model.coef_[0])},
        "illustrative": {f["id"]: f["w"] for f in FEATURES},
        "calibration": calib,
        "n_train": int(len(ytr)), "n_test": int(len(yte)), "outcome_rate": float(y.mean()),
    }


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--csv", help="your own data file (columns = feature ids + outcome)")
    ap.add_argument("--n", type=int, default=5000, help="synthetic cohort size")
    ap.add_argument("--out", default=os.path.join(os.path.dirname(__file__), "output"))
    a = ap.parse_args(argv)
    df = pd.read_csv(a.csv) if a.csv else simulate(a.n)
    res = fit(df)
    os.makedirs(a.out, exist_ok=True)
    with open(os.path.join(a.out, "weights.json"), "w") as fh:
        json.dump(res, fh, indent=2)
    print(f"ImmunoAgent model check  (train {res['n_train']}, test {res['n_test']}, outcome rate {res['outcome_rate']:.2f})")
    print(f"  AUROC  {res['auroc']:.3f}   (0.5 = coin toss, 1.0 = perfect ranking)")
    print(f"  Brier  {res['brier']:.3f}   (lower is better)")
    print(f"  {'feature':<14}{'illustrative':>14}{'learned':>10}")
    for f in FEATURES:
        print(f"  {f['id']:<14}{f['w']:>14.2f}{res['weights'][f['id']]:>10.2f}")
    print("  calibration:", ", ".join(f"{c['band']}: pred {c['predicted']:.2f} / obs {c['observed']:.2f}" for c in res["calibration"] if c["n"]))
    return res


if __name__ == "__main__":
    main()
