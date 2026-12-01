"""Cyber Shield — Spam Mail Filter API Blueprint & Explanation Engine.

Loads the trained scikit-learn TF-IDF + classifier pipeline once at startup from
`model/spam_model.joblib` and serves `POST /api/spam-check`.

Security guarantees:
  - Email text is never stored on disk or logged.
  - Rejects empty text and inputs longer than 20,000 characters.
  - Enforces per-IP sliding-window rate limiting.
"""

from __future__ import annotations

import html
import re
import time
from collections import defaultdict, deque
from functools import wraps
from pathlib import Path
from threading import Lock
from typing import Any, Callable, Final

import joblib
from flask import Blueprint, Response, jsonify, request
from sklearn.naive_bayes import MultinomialNB

BASE_DIR: Final[Path] = Path(__file__).resolve().parent
MODEL_PATH: Final[Path] = BASE_DIR / "model" / "spam_model.joblib"
MAX_EMAIL_CHARS: Final[int] = 20_000

# Rate limit: 60 checks per 60 seconds per IP
RATE_LIMIT_MAX_REQUESTS: Final[int] = 60
RATE_LIMIT_WINDOW_SECONDS: Final[int] = 60
_rate_buckets: dict[str, deque[float]] = defaultdict(deque)
_rate_lock = Lock()

_model_bundle: dict[str, Any] | None = None
_model_lock = Lock()

spam_filter_bp = Blueprint("spam_filter", __name__, url_prefix="/api")

# Regexes for text cleaning and rule-based warning detection
_HTML_TAG_RE = re.compile(r"<[^>]+>")
_URL_RE = re.compile(r"(?:https?://|www\.)[^\s<>\"')]+", re.IGNORECASE)
_EMAIL_RE = re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")
_NUMBER_RE = re.compile(r"\b\d+(?:[.,]\d+)?\b")
_WHITESPACE_RE = re.compile(r"\s+")

_SHORT_LINK_RE = re.compile(
    r"(?:https?://)?(?:bit\.ly|tinyurl\.com|t\.co|goo\.gl|ow\.ly|is\.gd|rb\.gy|cutt\.ly|shorturl\.at)/[^\s<>\"')]+",
    re.IGNORECASE,
)
_IP_LINK_RE = re.compile(
    r"https?://(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?[^\s<>\"')]*",
    re.IGNORECASE,
)

_URGENT_PHRASES = [
    "act now",
    "verify immediately",
    "immediate action",
    "urgent",
    "immediately",
    "account suspended",
    "account will be suspended",
    "account locked",
    "final notice",
    "limited time",
    "expires today",
    "within 24 hours",
    "last chance",
    "respond now",
]

_PRIZE_WORDS = [
    "congratulations",
    "winner",
    "you have won",
    "you won",
    "lottery",
    "jackpot",
    "prize",
    "claim your",
    "cash reward",
    "million dollars",
    "free money",
    "inheritance",
    "gift card",
    "unclaimed funds",
]

_CREDENTIAL_PHRASES = [
    "password",
    "passcode",
    "otp",
    "one-time code",
    "verification code",
    "security code",
    "pin",
    "cvv",
    "bank account",
    "credit card",
    "debit card",
    "routing number",
    "social security",
    "ssn",
    "login credentials",
    "confirm your account",
    "verify your account",
]


def clean_text(text: str) -> str:
    """Normalize raw email text for TF-IDF vectorization."""
    decoded = html.unescape(text or "")
    no_tags = _HTML_TAG_RE.sub(" ", decoded)
    with_url_token = _URL_RE.sub(" urltoken ", no_tags)
    with_email_token = _EMAIL_RE.sub(" emailtoken ", with_url_token)
    with_num_token = _NUMBER_RE.sub(" numtoken ", with_email_token)
    lowered = with_num_token.lower()
    cleaned = re.sub(r"[^a-z0-9\s]", " ", lowered)
    return _WHITESPACE_RE.sub(" ", cleaned).strip()


def load_spam_model(force_reload: bool = False) -> dict[str, Any] | None:
    """Load the trained spam model bundle once into memory."""
    global _model_bundle
    with _model_lock:
        if _model_bundle is not None and not force_reload:
            return _model_bundle
        if not MODEL_PATH.exists():
            _model_bundle = None
            return None
        _model_bundle = joblib.load(MODEL_PATH)
        return _model_bundle


def reset_spam_rate_limiter() -> None:
    """Clear in-memory rate limit buckets (for automated tests)."""
    with _rate_lock:
        _rate_buckets.clear()


def _rate_limited(fn: Callable[..., Any]) -> Callable[..., Any]:
    """Per-IP sliding-window rate limiter decorator."""

    @wraps(fn)
    def wrapper(*args: Any, **kwargs: Any) -> Any:
        client_ip = request.remote_addr or "unknown"
        now = time.monotonic()
        cutoff = now - RATE_LIMIT_WINDOW_SECONDS

        with _rate_lock:
            bucket = _rate_buckets[client_ip]
            while bucket and bucket[0] < cutoff:
                bucket.popleft()
            if len(bucket) >= RATE_LIMIT_MAX_REQUESTS:
                retry_after = max(1, int(RATE_LIMIT_WINDOW_SECONDS - (now - bucket[0])))
                resp = jsonify(
                    {"error": "Too many requests right now. Please wait a moment and try again."}
                )
                resp.status_code = 429
                resp.headers["Retry-After"] = str(retry_after)
                return resp
            bucket.append(now)

        return fn(*args, **kwargs)

    return wrapper


def _top_spam_model_words(pipeline: Any, cleaned_text: str, max_words: int = 5) -> list[str]:
    """Extract the top words/bigrams in this email that pushed the model toward spam."""
    tfidf = pipeline.named_steps.get("tfidf")
    clf = pipeline.named_steps.get("clf")
    if tfidf is None or clf is None:
        return []

    vec = tfidf.transform([cleaned_text])
    nonzero_cols = vec.nonzero()[1]
    if len(nonzero_cols) == 0:
        return []

    classes = list(clf.classes_)
    spam_idx = classes.index(1) if 1 in classes else len(classes) - 1
    ham_idx = 0 if spam_idx != 0 else 1

    if isinstance(clf, MultinomialNB):
        weights = clf.feature_log_prob_[spam_idx] - clf.feature_log_prob_[ham_idx]
    elif hasattr(clf, "coef_"):
        weights = clf.coef_[0] if spam_idx == 1 else -clf.coef_[0]
    else:
        return []

    feature_names = tfidf.get_feature_names_out()
    skip_tokens = {"urltoken", "emailtoken", "numtoken"}

    scored: list[tuple[float, str]] = []
    for col in nonzero_cols:
        term = str(feature_names[col])
        if any(tok in term.split() for tok in skip_tokens) or len(term) < 3:
            continue
        contribution = float(vec[0, col] * weights[col])
        if contribution > 0:
            scored.append((contribution, term))

    scored.sort(key=lambda item: item[0], reverse=True)
    selected: list[str] = []
    for _score, term in scored:
        if term not in selected:
            selected.append(term)
        if len(selected) >= max_words:
            break
    return selected


def _find_phrase_matches(text: str, phrases: list[str]) -> list[str]:
    """Return case-insensitive whole-word/phrase matches found in raw text."""
    found: list[str] = []
    for phrase in phrases:
        pattern = re.compile(rf"\b{re.escape(phrase)}\b", re.IGNORECASE)
        for m in pattern.finditer(text):
            matched = m.group(0)
            if matched.lower() not in [f.lower() for f in found]:
                found.append(matched)
    return found


def _analyze_rules(raw_text: str) -> tuple[list[str], list[str], list[str]]:
    """Run plain-language rule checks on raw email text.

    Returns (reasons, highlight_words, highlight_links).
    """
    reasons: list[str] = []
    highlight_words: list[str] = []
    highlight_links: list[str] = []

    urgent_hits = _find_phrase_matches(raw_text, _URGENT_PHRASES)
    if urgent_hits:
        reasons.append(
            f'Uses urgent pressure language ({", ".join(urgent_hits[:3])}) to rush you.'
        )
        highlight_words.extend(urgent_hits)

    prize_hits = _find_phrase_matches(raw_text, _PRIZE_WORDS)
    if prize_hits:
        reasons.append(
            f'Mentions prizes, winnings, or unexpected money ({", ".join(prize_hits[:3])}).'
        )
        highlight_words.extend(prize_hits)

    cred_hits = _find_phrase_matches(raw_text, _CREDENTIAL_PHRASES)
    if cred_hits:
        reasons.append(
            f'Asks for sensitive details like passwords, OTPs, or banking info ({", ".join(cred_hits[:3])}).'
        )
        highlight_words.extend(cred_hits)

    all_urls = _URL_RE.findall(raw_text)
    short_links = _SHORT_LINK_RE.findall(raw_text)
    ip_links = _IP_LINK_RE.findall(raw_text)

    if short_links or ip_links:
        reasons.append(
            "Contains shortened or raw IP-address links that hide where the link actually goes."
        )
        highlight_links.extend(short_links)
        highlight_links.extend(ip_links)

    if len(all_urls) >= 3:
        reasons.append(f"Contains many links ({len(all_urls)} web links found).")
        highlight_links.extend(all_urls)

    # Excessive ALL CAPS words or exclamation marks
    caps_words = re.findall(r"\b[A-Z]{4,}\b", raw_text)
    alpha_chars = [ch for ch in raw_text if ch.isalpha()]
    upper_ratio = (
        sum(1 for ch in alpha_chars if ch.isupper()) / len(alpha_chars)
        if len(alpha_chars) >= 25
        else 0.0
    )
    excl_count = raw_text.count("!")
    if len(caps_words) >= 4 or upper_ratio > 0.30 or excl_count >= 3:
        reasons.append("Uses excessive CAPITAL LETTERS or exclamation marks to grab attention.")
        highlight_words.extend(caps_words[:6])

    # Deduplicate highlight lists preserving order
    dedup_words = list(dict.fromkeys(highlight_words))
    dedup_links = list(dict.fromkeys(highlight_links))
    return reasons, dedup_words, dedup_links


@spam_filter_bp.post("/spam-check")
@_rate_limited
def check_spam_email() -> Any:
    """Analyze pasted email text and return verdict, confidence, reasons, and highlights."""
    if not request.is_json:
        return jsonify({"error": "Please send a valid JSON request."}), 400

    payload = request.get_json(silent=True)
    if not isinstance(payload, dict) or not isinstance(payload.get("text"), str):
        return jsonify({"error": "Please paste the email text first."}), 400

    raw_text = payload["text"]
    if not raw_text.strip():
        return jsonify({"error": "Please paste the email text first."}), 400

    if len(raw_text) > MAX_EMAIL_CHARS:
        return (
            jsonify(
                {
                    "error": (
                        f"Email text is too long ({len(raw_text):,} characters). "
                        f"Please keep it under {MAX_EMAIL_CHARS:,} characters."
                    )
                }
            ),
            400,
        )

    bundle = load_spam_model()
    if bundle is None:
        return (
            jsonify(
                {
                    "error": (
                        "The spam model has not been trained yet. "
                        "Run `python train_model.py` first."
                    )
                }
            ),
            503,
        )

    pipeline = bundle["pipeline"]
    cleaned = clean_text(raw_text)

    classes = list(pipeline.classes_)
    spam_idx = classes.index(1) if 1 in classes else len(classes) - 1
    probs = pipeline.predict_proba([cleaned])[0]
    spam_prob_pct = round(float(probs[spam_idx]) * 100.0, 1)

    # "not sure" verdict when confidence / probability falls in the 40% - 60% band
    if 40.0 <= spam_prob_pct <= 60.0:
        verdict = "not sure"
        confidence = round(max(spam_prob_pct, 100.0 - spam_prob_pct), 1)
    elif spam_prob_pct > 60.0:
        verdict = "fake"
        confidence = spam_prob_pct
    else:
        verdict = "real"
        confidence = round(100.0 - spam_prob_pct, 1)

    rule_reasons, highlight_words, highlight_links = _analyze_rules(raw_text)
    model_words = _top_spam_model_words(pipeline, cleaned, max_words=5)

    reasons: list[str] = list(rule_reasons)
    if model_words and verdict in ("fake", "not sure"):
        quoted = ", ".join(f'"{w}"' for w in model_words)
        reasons.insert(0, f"Flagged spam-related terms detected by the model: {quoted}.")
        for word in model_words:
            if word not in [w.lower() for w in highlight_words]:
                highlight_words.append(word)

    if not reasons:
        if verdict == "real":
            reasons.append("No common scam phrases, suspicious links, or urgent credential requests were found.")
        else:
            reasons.append("The overall wording looks similar to emails in the training dataset.")

    return jsonify(
        {
            "verdict": verdict,
            "confidence": confidence,
            "spam_probability": spam_prob_pct,
            "model_name": bundle.get("model_name", "scikit-learn"),
            "reasons": reasons,
            "highlights": {
                "words": highlight_words,
                "links": highlight_links,
            },
        }
    )
