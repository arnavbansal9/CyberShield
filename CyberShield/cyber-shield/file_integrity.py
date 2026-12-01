"""Cyber Shield — Simplified File Integrity Checker API Blueprint.

Provides streaming, zero-disk-storage endpoints for Tab 2:
  - POST /api/compare            Compare two files using SHA-256 + hmac.compare_digest
  - POST /api/fingerprint        Compute a SHA-256 fingerprint for one file
  - POST /api/fingerprint/check  Check a file against a saved .fingerprint.json file
  - POST /api/checksum           Verify a download against a pasted checksum (auto-detect)

Security guarantees:
  - Uploaded files are read incrementally in 8 KB chunks and never saved to disk.
  - Uses SHA-256 for all primary operations; checksum endpoint auto-detects
    MD5 (32), SHA-1 (40), SHA-256 (64), or SHA-512 (128) strictly from length.
  - Constant-time comparison via hmac.compare_digest.
  - Enforces 100 MB upload limit and per-IP sliding-window rate limiting.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import re
import time
from collections import defaultdict, deque
from functools import wraps
from threading import Lock
from typing import Any, Callable, Final

from flask import Blueprint, Response, jsonify, request
from werkzeug.datastructures import FileStorage

CHUNK_SIZE: Final[int] = 8192  # 8 KB streaming chunk size
MAX_UPLOAD_BYTES: Final[int] = 100 * 1024 * 1024  # 100 MB

# Auto-detected checksum lengths -> hashlib algorithm name
LENGTH_TO_ALGORITHM: Final[dict[int, str]] = {
    32: "md5",
    40: "sha1",
    64: "sha256",
    128: "sha512",
}

HEX_PATTERN: Final[re.Pattern[str]] = re.compile(r"^[0-9a-f]+$")

# Simple in-memory sliding-window rate limiter (60 requests / 60 seconds per IP)
RATE_LIMIT_MAX_REQUESTS: Final[int] = 60
RATE_LIMIT_WINDOW_SECONDS: Final[int] = 60
_rate_buckets: dict[str, deque[float]] = defaultdict(deque)
_rate_lock = Lock()

file_integrity_bp = Blueprint("file_integrity", __name__, url_prefix="/api")


def reset_rate_limiter() -> None:
    """Clear in-memory rate limit buckets (intended for automated tests)."""
    with _rate_lock:
        _rate_buckets.clear()


def rate_limited(fn: Callable[..., tuple[Response, int] | Response]) -> Callable[..., Any]:
    """Decorator enforcing a sliding-window per-IP request limit."""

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
                    {
                        "error": "Too many checks in a short time. Please wait a few seconds and try again."
                    }
                )
                resp.status_code = 429
                resp.headers["Retry-After"] = str(retry_after)
                return resp
            bucket.append(now)

        return fn(*args, **kwargs)

    return wrapper


def _json_error(message: str, status_code: int = 400) -> tuple[Response, int]:
    """Return a friendly JSON error payload."""
    return jsonify({"error": message}), status_code


def _clean_filename(raw_name: str | None) -> str:
    """Extract a safe display filename without directory traversal."""
    name = (raw_name or "file").replace("\\", "/").rsplit("/", 1)[-1].strip()
    return name or "file"


def _stream_digest(
    storage: FileStorage,
    algorithm: str,
    running_total_bytes: int,
) -> tuple[str, int, int]:
    """Stream a FileStorage in 8 KB chunks, compute hex digest, and discard stream."""
    if algorithm not in ("md5", "sha1", "sha256", "sha512"):
        raise ValueError("INVALID_ALGORITHM")

    hasher = hashlib.new(algorithm)
    file_size = 0

    try:
        storage.stream.seek(0)
    except (OSError, AttributeError):
        pass

    try:
        while True:
            chunk = storage.stream.read(CHUNK_SIZE)
            if not chunk:
                break
            chunk_len = len(chunk)
            file_size += chunk_len
            running_total_bytes += chunk_len
            if running_total_bytes > MAX_UPLOAD_BYTES:
                raise ValueError("TOO_LARGE")
            hasher.update(chunk)
    finally:
        # Discard stream immediately; never save uploaded files to disk
        try:
            storage.close()
        except Exception:
            pass

    return hasher.hexdigest(), file_size, running_total_bytes


@file_integrity_bp.post("/compare")
@rate_limited
def compare_two_files() -> Any:
    """Compare two uploaded files by SHA-256 fingerprint using hmac.compare_digest."""
    if request.content_length and request.content_length > MAX_UPLOAD_BYTES:
        return _json_error("Your files are too large. Please keep total uploads under 100 MB.", 413)

    orig_file = request.files.get("original")
    check_file = request.files.get("candidate")

    if not orig_file or not orig_file.filename:
        return _json_error("Please choose the Original file first.", 400)
    if not check_file or not check_file.filename:
        return _json_error("Please choose the File to check first.", 400)

    try:
        orig_fp, orig_size, total_bytes = _stream_digest(orig_file, "sha256", 0)
        check_fp, check_size, _ = _stream_digest(check_file, "sha256", total_bytes)
    except ValueError as exc:
        if str(exc) == "TOO_LARGE":
            return _json_error("Your files are too large. Please keep total uploads under 100 MB.", 413)
        return _json_error("We could not read one of the selected files. Please try again.", 400)

    same = hmac.compare_digest(orig_fp, check_fp)
    return jsonify(
        {
            "same": same,
            "original": {
                "filename": _clean_filename(orig_file.filename),
                "size": orig_size,
                "fingerprint": orig_fp,
            },
            "candidate": {
                "filename": _clean_filename(check_file.filename),
                "size": check_size,
                "fingerprint": check_fp,
            },
        }
    )


@file_integrity_bp.post("/fingerprint")
@rate_limited
def create_fingerprint() -> Any:
    """Compute a SHA-256 fingerprint for a single protected file."""
    if request.content_length and request.content_length > MAX_UPLOAD_BYTES:
        return _json_error("Your file is too large. Please keep uploads under 100 MB.", 413)

    storage = request.files.get("file")
    if not storage or not storage.filename:
        return _json_error("Please choose a file first.", 400)

    try:
        fingerprint, file_size, _ = _stream_digest(storage, "sha256", 0)
    except ValueError as exc:
        if str(exc) == "TOO_LARGE":
            return _json_error("Your file is too large. Please keep uploads under 100 MB.", 413)
        return _json_error("We could not read that file. Please try again.", 400)

    return jsonify(
        {
            "filename": _clean_filename(storage.filename),
            "size": file_size,
            "fingerprint": fingerprint,
        }
    )


@file_integrity_bp.post("/fingerprint/check")
@rate_limited
def check_fingerprint() -> Any:
    """Verify a file against a previously saved .fingerprint.json file."""
    if request.content_length and request.content_length > MAX_UPLOAD_BYTES:
        return _json_error("Your file is too large. Please keep uploads under 100 MB.", 413)

    target_file = request.files.get("file")
    fp_file = request.files.get("fingerprint_file")

    if not target_file or not target_file.filename:
        return _json_error("Please choose the file you want to check.", 400)
    if not fp_file or not fp_file.filename:
        return _json_error("Please choose your saved fingerprint file.", 400)

    try:
        raw_fp_bytes = fp_file.stream.read(1024 * 1024 + 1)
    finally:
        try:
            fp_file.close()
        except Exception:
            pass

    if len(raw_fp_bytes) > 1024 * 1024:
        return _json_error("That fingerprint file is too large to be valid.", 400)

    try:
        fp_data = json.loads(raw_fp_bytes.decode("utf-8", errors="strict"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        return _json_error("That doesn't look like a valid Cyber Shield fingerprint file.", 400)

    expected_fp = ""
    if isinstance(fp_data, dict):
        expected_fp = re.sub(r"\s+", "", str(fp_data.get("fingerprint") or "")).lower()

    if len(expected_fp) != 64 or not HEX_PATTERN.match(expected_fp):
        return _json_error("That doesn't look like a valid Cyber Shield fingerprint file.", 400)

    try:
        actual_fp, file_size, _ = _stream_digest(target_file, "sha256", len(raw_fp_bytes))
    except ValueError as exc:
        if str(exc) == "TOO_LARGE":
            return _json_error("Your file is too large. Please keep uploads under 100 MB.", 413)
        return _json_error("We could not read that file. Please try again.", 400)

    unchanged = hmac.compare_digest(actual_fp, expected_fp)
    return jsonify(
        {
            "unchanged": unchanged,
            "filename": _clean_filename(target_file.filename),
            "size": file_size,
            "expected_fingerprint": expected_fp,
            "actual_fingerprint": actual_fp,
        }
    )


@file_integrity_bp.post("/checksum")
@rate_limited
def check_checksum() -> Any:
    """Verify a downloaded file against a pasted website checksum (auto-detected length)."""
    if request.content_length and request.content_length > MAX_UPLOAD_BYTES:
        return _json_error("Your file is too large. Please keep uploads under 100 MB.", 413)

    storage = request.files.get("file")
    if not storage or not storage.filename:
        return _json_error("Please choose a file first.", 400)

    cleaned_code = re.sub(r"\s+", "", request.form.get("checksum", "")).lower()
    if not cleaned_code:
        return _json_error("Please paste the code from the website first.", 400)

    if not HEX_PATTERN.match(cleaned_code):
        return _json_error(
            "That code contains invalid characters. Please paste the full letters-and-numbers code.",
            400,
        )

    algorithm = LENGTH_TO_ALGORITHM.get(len(cleaned_code))
    if not algorithm:
        return _json_error(
            "That code doesn't look complete. Expected 32, 40, 64, or 128 characters.",
            400,
        )

    try:
        actual_code, file_size, _ = _stream_digest(storage, algorithm, 0)
    except ValueError as exc:
        if str(exc) == "TOO_LARGE":
            return _json_error("Your file is too large. Please keep uploads under 100 MB.", 413)
        return _json_error("We could not read that file. Please try again.", 400)

    match = hmac.compare_digest(actual_code, cleaned_code)
    return jsonify(
        {
            "match": match,
            "algorithm": algorithm.upper(),
            "filename": _clean_filename(storage.filename),
            "size": file_size,
            "expected_fingerprint": cleaned_code,
            "actual_fingerprint": actual_code,
        }
    )
