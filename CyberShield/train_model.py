"""Train Cyber Shield's Spam Mail Filter model using scikit-learn.

Dataset behavior:
  1. Looks for `data/spam_dataset.csv` containing columns `"label"` and `"text"`
     (labels like `spam`/`ham`, `fake`/`real`, or `1`/`0`).
  2. If not found, automatically downloads the public Apache SpamAssassin email
     corpus (`easy_ham`, `spam`, and `spam_2`) and saves `data/spam_dataset.csv`.
  3. If offline / download fails, exits with instructions on where to place a CSV.

Pipeline:
  - `clean_text()` normalization
  - `TfidfVectorizer(ngram_range=(1, 2), stop_words="english")`
  - Evaluates Multinomial Naive Bayes vs. Logistic Regression on a stratified
    80/20 split, prints Accuracy, Precision, Recall, F1, and Confusion Matrix,
    and saves the model with the higher F1 score to `model/spam_model.joblib`.
"""

from __future__ import annotations

import csv
import email
import email.policy
import io
import sys
import tarfile
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Final

import joblib
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (
    accuracy_score,
    confusion_matrix,
    f1_score,
    precision_score,
    recall_score,
)
from sklearn.model_selection import train_test_split
from sklearn.naive_bayes import MultinomialNB
from sklearn.pipeline import Pipeline

from spam_filter import clean_text

BASE_DIR: Final[Path] = Path(__file__).resolve().parent
DATA_DIR: Final[Path] = BASE_DIR / "data"
DATASET_PATH: Final[Path] = DATA_DIR / "spam_dataset.csv"
MODEL_DIR: Final[Path] = BASE_DIR / "model"
MODEL_PATH: Final[Path] = MODEL_DIR / "spam_model.joblib"

# Public Apache SpamAssassin corpus archives
CORPUS_SOURCES: Final[list[tuple[str, str]]] = [
    ("ham", "https://spamassassin.apache.org/old/publiccorpus/20030228_easy_ham.tar.bz2"),
    ("ham", "https://spamassassin.apache.org/old/publiccorpus/20030228_easy_ham_2.tar.bz2"),
    ("ham", "https://spamassassin.apache.org/old/publiccorpus/20030228_hard_ham.tar.bz2"),
    ("spam", "https://spamassassin.apache.org/old/publiccorpus/20030228_spam.tar.bz2"),
    ("spam", "https://spamassassin.apache.org/old/publiccorpus/20050311_spam_2.tar.bz2"),
]

POSITIVE_LABELS: Final[set[str]] = {"spam", "fake", "1", "true", "yes", "phishing"}
NEGATIVE_LABELS: Final[set[str]] = {"ham", "real", "0", "false", "no", "legit"}


def _extract_email_text(raw_bytes: bytes) -> str:
    """Extract Subject + text body from a raw RFC-822 email message."""
    msg = email.message_from_bytes(raw_bytes, policy=email.policy.default)
    subject = str(msg.get("Subject") or "").strip()
    body_parts: list[str] = []

    if msg.is_multipart():
        for part in msg.walk():
            ctype = part.get_content_type()
            if ctype in ("text/plain", "text/html") and not part.get_filename():
                try:
                    payload = part.get_content()
                except Exception:
                    raw_part = part.get_payload(decode=True) or b""
                    payload = raw_part.decode("utf-8", errors="replace")
                if isinstance(payload, str) and payload.strip():
                    body_parts.append(payload)
                    if ctype == "text/plain":
                        break
    else:
        try:
            payload = msg.get_content()
        except Exception:
            raw_part = msg.get_payload(decode=True) or b""
            payload = raw_part.decode("utf-8", errors="replace")
        if isinstance(payload, str):
            body_parts.append(payload)

    combined = f"{subject}\n" + "\n".join(body_parts)
    return combined.strip()


def download_public_corpus() -> Path:
    """Download SpamAssassin public corpus archives and build data/spam_dataset.csv."""
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    rows: list[tuple[str, str]] = []

    for label, url in CORPUS_SOURCES:
        print(f"Downloading {label} emails from {url} ...")
        req = urllib.request.Request(url, headers={"User-Agent": "CyberShield-Trainer/1.0"})
        with urllib.request.urlopen(req, timeout=60) as resp:
            archive_bytes = resp.read()

        with tarfile.open(fileobj=io.BytesIO(archive_bytes), mode="r:bz2") as tf:
            for member in tf.getmembers():
                if not member.isfile():
                    continue
                name = member.name.rsplit("/", 1)[-1]
                if name.startswith(".") or name == "cmds":
                    continue
                extracted = tf.extractfile(member)
                if extracted is None:
                    continue
                text = _extract_email_text(extracted.read())
                if len(text) >= 15:
                    rows.append((label, text))

    with DATASET_PATH.open("w", encoding="utf-8", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(["label", "text"])
        writer.writerows(rows)

    print(f"Saved {len(rows)} emails to {DATASET_PATH}")
    return DATASET_PATH


def load_dataset(csv_path: Path) -> tuple[list[str], list[int]]:
    """Load and validate CSV with 'label' and 'text' columns."""
    texts: list[str] = []
    labels: list[int] = []

    # Increase CSV field limit for long emails
    csv.field_size_limit(min(sys.maxsize, 10_000_000))

    with csv_path.open("r", encoding="utf-8", errors="replace", newline="") as f:
        reader = csv.DictReader(f)
        if not reader.fieldnames or "label" not in reader.fieldnames or "text" not in reader.fieldnames:
            raise ValueError(
                f"CSV at {csv_path} must contain 'label' and 'text' columns. "
                f"Found: {reader.fieldnames}"
            )

        for row in reader:
            raw_label = str(row["label"]).strip().lower()
            raw_text = str(row["text"]).strip()
            if not raw_text:
                continue
            if raw_label in POSITIVE_LABELS:
                y = 1
            elif raw_label in NEGATIVE_LABELS:
                y = 0
            else:
                continue
            cleaned = clean_text(raw_text)
            if cleaned:
                texts.append(cleaned)
                labels.append(y)

    return texts, labels


def build_pipeline(classifier: object) -> Pipeline:
    """Create TF-IDF (1-2 gram, English stop words) + classifier pipeline."""
    return Pipeline(
        [
            (
                "tfidf",
                TfidfVectorizer(
                    ngram_range=(1, 2),
                    stop_words="english",
                    max_features=25_000,
                    sublinear_tf=True,
                ),
            ),
            ("clf", classifier),
        ]
    )


def evaluate_model(name: str, pipeline: Pipeline, x_test: list[str], y_test: list[int]) -> dict[str, object]:
    """Compute and print evaluation metrics on the held-out test set."""
    preds = pipeline.predict(x_test)
    acc = accuracy_score(y_test, preds)
    prec = precision_score(y_test, preds, pos_label=1, zero_division=0)
    rec = recall_score(y_test, preds, pos_label=1, zero_division=0)
    f1 = f1_score(y_test, preds, pos_label=1, zero_division=0)
    cm = confusion_matrix(y_test, preds, labels=[0, 1])

    print(f"\n=== {name} ===")
    print(f"Accuracy : {acc:.4f}")
    print(f"Precision: {prec:.4f}")
    print(f"Recall   : {rec:.4f}")
    print(f"F1 Score : {f1:.4f}")
    print("Confusion Matrix (rows=actual [ham, spam], cols=predicted [ham, spam]):")
    print(cm)

    return {
        "accuracy": round(float(acc), 4),
        "precision": round(float(prec), 4),
        "recall": round(float(rec), 4),
        "f1": round(float(f1), 4),
        "confusion_matrix": cm.tolist(),
    }


def main() -> int:
    if not DATASET_PATH.exists():
        try:
            download_public_corpus()
        except (urllib.error.URLError, OSError, tarfile.TarError) as exc:
            print(
                f"\nUnable to download public spam dataset ({exc}).\n"
                f"Please place a CSV file with columns 'label' and 'text' at:\n"
                f"  {DATASET_PATH}\n"
                "Then re-run: python train_model.py",
                file=sys.stderr,
            )
            return 1

    texts, labels = load_dataset(DATASET_PATH)
    spam_count = sum(labels)
    ham_count = len(labels) - spam_count
    print(f"Loaded dataset: {len(labels)} emails (ham={ham_count}, spam={spam_count})")

    x_train, x_test, y_train, y_test = train_test_split(
        texts,
        labels,
        test_size=0.2,
        random_state=42,
        stratify=labels,
    )
    print(f"Stratified split: train={len(x_train)}, test={len(x_test)}")

    candidates = [
        ("Multinomial Naive Bayes", build_pipeline(MultinomialNB())),
        ("Logistic Regression", build_pipeline(LogisticRegression(max_iter=1000))),
    ]

    best_name = ""
    best_pipeline = None
    best_metrics: dict[str, object] = {}
    best_f1 = -1.0

    for name, pipe in candidates:
        pipe.fit(x_train, y_train)
        metrics = evaluate_model(name, pipe, x_test, y_test)
        if float(metrics["f1"]) > best_f1:
            best_f1 = float(metrics["f1"])
            best_name = name
            best_pipeline = pipe
            best_metrics = metrics

    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    bundle = {
        "pipeline": best_pipeline,
        "model_name": best_name,
        "metrics": best_metrics,
        "dataset_size": len(labels),
        "trained_at": datetime.now(timezone.utc).isoformat(),
    }
    joblib.dump(bundle, MODEL_PATH)
    print(f"\nSaved best model ({best_name}, F1={best_f1:.4f}) to {MODEL_PATH}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
