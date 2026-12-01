"""Cyber Shield - Streamlit edition (password tools, file integrity, spam filter)."""

from __future__ import annotations

import hashlib
import hmac
import math
import re
import secrets
import string
from pathlib import Path

import joblib
import streamlit as st

from spam_filter import (
    MAX_EMAIL_CHARS,
    _analyze_rules,
    _top_spam_model_words,
    clean_text,
)

BASE_DIR = Path(__file__).resolve().parent
LOGO = BASE_DIR / "static" / "images" / "logo.png"

st.set_page_config(
    page_title="Cyber Shield",
    page_icon=str(LOGO) if LOGO.exists() else "🛡️",
    layout="centered",
)


# ---------------------------------------------------------------- helpers
@st.cache_resource
def load_model():
    path = BASE_DIR / "model" / "spam_model.joblib"
    return joblib.load(path) if path.exists() else None


@st.cache_data
def load_list(name: str) -> list[str]:
    path = BASE_DIR / "data" / name
    if not path.exists():
        return []
    return [w.strip() for w in path.read_text().splitlines() if w.strip()]


def fmt_time(seconds: float) -> str:
    units = [
        (31_536_000 * 1000, "millennia"),
        (31_536_000, "years"),
        (86_400, "days"),
        (3_600, "hours"),
        (60, "minutes"),
    ]
    if seconds < 1:
        return "instantly"
    for size, name in units:
        if seconds >= size:
            value = seconds / size
            return f"{value:,.0f} {name}" if value < 1e9 else "billions of " + name
    return f"{seconds:,.0f} seconds"


def analyze_password(pw: str) -> dict:
    common = set(load_list("common_passwords.txt"))
    notes: list[str] = []
    if not pw:
        return {}

    pool = 0
    if re.search(r"[a-z]", pw):
        pool += 26
    if re.search(r"[A-Z]", pw):
        pool += 26
    if re.search(r"\d", pw):
        pool += 10
    if re.search(r"[^A-Za-z0-9]", pw):
        pool += 33
    entropy = len(pw) * math.log2(pool) if pool else 0

    leet = pw.lower().translate(str.maketrans("@4310$5!7", "aaeiosslt"))
    if pw.lower() in common or leet in common:
        notes.append("This is a very common password that attackers try first.")
        entropy = min(entropy, 10)
    if re.search(r"(.)\1{2,}", pw):
        notes.append("Repeated characters (like 'aaa') make it easier to guess.")
        entropy *= 0.8
    lowered = pw.lower()
    seqs = ["abcdefghijklmnopqrstuvwxyz", "0123456789", "qwertyuiop", "asdfghjkl", "zxcvbnm"]
    for seq in seqs:
        for i in range(len(seq) - 3):
            chunk = seq[i : i + 4]
            if chunk in lowered or chunk[::-1] in lowered:
                notes.append("Sequences like 'abcd', '1234' or 'qwer' are easy to guess.")
                entropy *= 0.8
                break
        else:
            continue
        break
    if len(pw) < 12:
        notes.append("Aim for at least 12 characters.")
    if not re.search(r"[A-Z]", pw) or not re.search(r"[a-z]", pw):
        notes.append("Mix upper and lower case letters (or use a long passphrase).")
    if not re.search(r"\d", pw) and not re.search(r"[^A-Za-z0-9]", pw):
        notes.append("Add numbers or symbols.")

    score = max(0, min(100, int(entropy / 80 * 100)))
    if score < 25:
        label = "Very weak"
    elif score < 45:
        label = "Weak"
    elif score < 65:
        label = "Fair"
    elif score < 85:
        label = "Strong"
    else:
        label = "Very strong"
    crack = fmt_time(2 ** max(entropy - 1, 0) / 1e10)
    return {"score": score, "label": label, "entropy": entropy, "crack": crack, "notes": notes}


def generate_password(length: int, upper: bool, digits: bool, symbols: bool, no_ambiguous: bool) -> str:
    sets = [string.ascii_lowercase]
    if upper:
        sets.append(string.ascii_uppercase)
    if digits:
        sets.append(string.digits)
    if symbols:
        sets.append("!@#$%^&*()-_=+[]{};:,.?")
    if no_ambiguous:
        sets = ["".join(c for c in s if c not in "O0oIl1|") for s in sets]
    alphabet = "".join(sets)
    chars = [secrets.choice(s) for s in sets]
    chars += [secrets.choice(alphabet) for _ in range(max(length - len(chars), 0))]
    secrets.SystemRandom().shuffle(chars)
    return "".join(chars)


def generate_passphrase(words: int, sep: str, capitalize: bool, add_number: bool) -> str:
    wl = load_list("passphrase_words.txt") or ["correct", "horse", "battery", "staple"]
    picked = [secrets.choice(wl) for _ in range(words)]
    if capitalize:
        picked = [w.capitalize() for w in picked]
    phrase = sep.join(picked)
    return phrase + (sep + str(secrets.randbelow(100)) if add_number else "")


def stream_hash(file, algorithm: str) -> tuple[str, int]:
    h = hashlib.new(algorithm)
    size = 0
    file.seek(0)
    while chunk := file.read(8192):
        h.update(chunk)
        size += len(chunk)
    return h.hexdigest(), size


# ------------------------------------------------------------------- UI
col_logo, col_title = st.columns([1, 5])
if LOGO.exists():
    col_logo.image(str(LOGO), width=80)
col_title.title("Cyber Shield")
col_title.caption("Password tools, file integrity checker and spam mail filter. Nothing you enter is stored.")

tab_pw, tab_file, tab_spam = st.tabs(["🔑 Password Tools", "📁 File Integrity", "📧 Spam Mail Filter"])

# ---- Tab 1: passwords
with tab_pw:
    st.subheader("Password strength checker")
    pw = st.text_input("Type a password to check", type="password", key="pw_check")
    if pw:
        r = analyze_password(pw)
        st.progress(r["score"] / 100, text=f"{r['label']} ({r['score']}/100)")
        c1, c2 = st.columns(2)
        c1.metric("Entropy", f"{r['entropy']:.0f} bits")
        c2.metric("Time to crack", r["crack"])
        for n in r["notes"]:
            st.write("• " + n)
        if not r["notes"]:
            st.success("No obvious weaknesses found.")

    st.divider()
    st.subheader("Generator")
    mode = st.radio("Type", ["Random password", "Passphrase"], horizontal=True)
    if mode == "Random password":
        length = st.slider("Length", 8, 64, 16)
        a, b, c, d = st.columns(4)
        up = a.checkbox("A-Z", True)
        dg = b.checkbox("0-9", True)
        sy = c.checkbox("Symbols", True)
        na = d.checkbox("No look-alikes", False)
        if st.button("Generate", key="gen_pw") or "gen_out" not in st.session_state:
            st.session_state["gen_out"] = generate_password(length, up, dg, sy, na)
    else:
        n = st.slider("Words", 3, 10, 5)
        sep = st.selectbox("Separator", ["-", ".", "_", " "])
        a, b = st.columns(2)
        cap = a.checkbox("Capitalize", True)
        num = b.checkbox("Add number", True)
        if st.button("Generate", key="gen_pp") or "gen_out" not in st.session_state:
            st.session_state["gen_out"] = generate_passphrase(n, sep, cap, num)
    st.code(st.session_state.get("gen_out", ""), language=None)
    st.caption("Generated locally with Python's cryptographically secure `secrets` module.")

# ---- Tab 2: file integrity
with tab_file:
    st.subheader("File fingerprint checker (up to 100 MB)")
    st.caption("Files are hashed in memory and never saved.")
    action = st.radio(
        "What do you want to do?",
        ["Compare two files", "Check against a website checksum"],
        horizontal=True,
    )
    if action == "Compare two files":
        f1 = st.file_uploader("First file", key="f1")
        f2 = st.file_uploader("Second file", key="f2")
        if f1 and f2:
            d1, s1 = stream_hash(f1, "sha256")
            d2, s2 = stream_hash(f2, "sha256")
            if hmac.compare_digest(d1, d2):
                st.success("✅ The files are identical.")
            else:
                st.error("❌ The files are different.")
            st.code(f"{f1.name} ({s1:,} bytes)\n{d1}\n\n{f2.name} ({s2:,} bytes)\n{d2}", language=None)
    else:
        f = st.file_uploader("Downloaded file", key="fc")
        code = st.text_input("Paste the checksum shown on the website")
        if f and code:
            cleaned = re.sub(r"\s+", "", code).lower()
            algos = {32: "md5", 40: "sha1", 64: "sha256", 128: "sha512"}
            if not re.fullmatch(r"[0-9a-f]+", cleaned):
                st.error("That code contains invalid characters.")
            elif len(cleaned) not in algos:
                st.error("That code doesn't look complete. Expected 32, 40, 64 or 128 characters.")
            else:
                algo = algos[len(cleaned)]
                actual, size = stream_hash(f, algo)
                if hmac.compare_digest(actual, cleaned):
                    st.success(f"✅ Match ({algo.upper()}). The file is exactly what the website published.")
                else:
                    st.error(f"❌ No match ({algo.upper()}). Do not trust this file.")
                st.code(f"Expected: {cleaned}\nActual:   {actual}\nSize: {size:,} bytes", language=None)

# ---- Tab 3: spam filter
with tab_spam:
    st.subheader("Is this email real or fake?")
    text = st.text_area("Paste the email text here", height=220, max_chars=MAX_EMAIL_CHARS)
    if st.button("Check Email", type="primary"):
        bundle = load_model()
        if not text.strip():
            st.warning("Please paste the email text first.")
        elif bundle is None:
            st.error("Spam model not found. Run `python train_model.py` first.")
        else:
            pipeline = bundle["pipeline"]
            cleaned = clean_text(text)
            classes = list(pipeline.classes_)
            spam_idx = classes.index(1) if 1 in classes else len(classes) - 1
            spam_pct = round(float(pipeline.predict_proba([cleaned])[0][spam_idx]) * 100, 1)
            if 40 <= spam_pct <= 60:
                verdict, conf = "not sure", max(spam_pct, 100 - spam_pct)
            elif spam_pct > 60:
                verdict, conf = "fake", spam_pct
            else:
                verdict, conf = "real", round(100 - spam_pct, 1)

            reasons, words, links = _analyze_rules(text)
            model_words = _top_spam_model_words(pipeline, cleaned, max_words=5)
            if model_words and verdict in ("fake", "not sure"):
                reasons.insert(0, "Spam-related terms found by the model: " + ", ".join(f'"{w}"' for w in model_words) + ".")
            if not reasons:
                reasons.append(
                    "No common scam phrases, suspicious links or urgent credential requests were found."
                    if verdict == "real"
                    else "The overall wording looks similar to spam emails in the training data."
                )

            if verdict == "fake":
                st.error(f"🚨 Likely FAKE / spam ({conf}% confident)")
            elif verdict == "real":
                st.success(f"✅ Looks REAL ({conf}% confident)")
            else:
                st.warning(f"🤔 Not sure ({conf}% confident). Be careful.")
            st.progress(spam_pct / 100, text=f"Spam probability: {spam_pct}%")
            st.markdown("**Why:**")
            for r in reasons:
                st.write("• " + r)
            if links:
                st.markdown("**Suspicious links:**")
                st.code("\n".join(links), language=None)
            st.caption("Your email text is never stored or logged.")
