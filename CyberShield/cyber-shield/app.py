"""CyberShield Streamlit application.

The original Flask application is preserved as flask_app.py.
Run this app with: streamlit run app.py
"""
from __future__ import annotations

import hashlib
import hmac
import secrets
import string
from pathlib import Path

import streamlit as st

from spam_filter import clean_text, load_spam_model

BASE_DIR = Path(__file__).resolve().parent
MAX_UPLOAD_BYTES = 100 * 1024 * 1024
MAX_EMAIL_CHARS = 20_000

st.set_page_config(
    page_title="CyberShield | Security Toolkit",
    page_icon="🛡️",
    layout="wide",
    initial_sidebar_state="expanded",
)

st.markdown(
    """
    <style>
    .stApp { background: #080d16; color: #e8f0ff; }
    section[data-testid="stSidebar"] { background: #101a2a; }
    h1, h2, h3 { color: #38d9c5 !important; }
    div.stButton > button {
        background: #087f8c; color: white; border-radius: 9px;
        border: 0; padding: 0.55rem 1rem;
    }
    div.stButton > button:hover { background: #10a6a0; color: white; }
    </style>
    """,
    unsafe_allow_html=True,
)

st.title("🛡️ CyberShield")
st.caption("Your personal cybersecurity toolkit")
st.divider()

page = st.sidebar.radio(
    "NAVIGATION",
    ["🏠 Dashboard", "🔐 Password Tools", "📁 File Integrity Checker", "📧 Spam Email Detector"],
)

if page == "🏠 Dashboard":
    st.subheader("Welcome to CyberShield")
    st.write(
        "A security toolkit combining password analysis, file integrity "
        "verification, and machine-learning based spam detection."
    )
    c1, c2, c3 = st.columns(3)
    c1.metric("Security Modules", "3")
    c2.metric("File Hashing", "SHA-256")
    c3.metric("Spam Detection", "ML Powered")
    st.info("Choose a security module from the sidebar to begin.")

elif page == "🔐 Password Tools":
    st.header("Password Security Tools")
    st.warning(
        "Demo safety: Streamlit sends entered values to the hosting server. "
        "Do not enter a real or reused password into this public demo."
    )
    analyzer, generator = st.tabs(["Password Analyzer", "Password Generator"])

    with analyzer:
        st.subheader("Analyze Password Strength")
        password = st.text_input("Enter a test password", type="password", max_chars=256)
        if st.button("Analyze Password"):
            if not password:
                st.warning("Please enter a test password.")
            else:
                checks = {
                    "At least 12 characters": len(password) >= 12,
                    "Contains uppercase letters": any(c.isupper() for c in password),
                    "Contains lowercase letters": any(c.islower() for c in password),
                    "Contains numbers": any(c.isdigit() for c in password),
                    "Contains special characters": any(c in string.punctuation for c in password),
                }
                score = sum(checks.values())
                for label, passed in checks.items():
                    (st.success if passed else st.warning)(("✓ " if passed else "✗ ") + label)
                if score <= 2:
                    st.error("Weak password")
                elif score <= 4:
                    st.warning("Moderate password")
                else:
                    st.success("Strong password")
                st.progress(score / 5)
                st.caption("Basic strength heuristic only; not a guarantee against attacks.")

    with generator:
        st.subheader("Generate a Secure Password")
        length = st.slider("Password length", 8, 64, 16)
        use_symbols = st.checkbox("Include special characters", value=True)
        if st.button("Generate Password"):
            alphabet = string.ascii_letters + string.digits
            if use_symbols:
                alphabet += string.punctuation
            generated = "".join(secrets.choice(alphabet) for _ in range(length))
            st.code(generated)
            st.caption("Generated using Python's cryptographically secure secrets module.")

elif page == "📁 File Integrity Checker":
    st.header("File Integrity Checker")
    st.write("Calculate SHA-256 fingerprints and compare files to identify changes.")
    one_file, compare_files = st.tabs(["Generate Fingerprint", "Compare Two Files"])

    with one_file:
        uploaded = st.file_uploader("Upload a file", key="single_file")
        if st.button("Calculate SHA-256"):
            if uploaded is None:
                st.warning("Please upload a file.")
            elif uploaded.size > MAX_UPLOAD_BYTES:
                st.error("File exceeds the 100 MB limit.")
            else:
                fingerprint = hashlib.sha256(uploaded.getvalue()).hexdigest()
                st.success("Fingerprint generated.")
                st.write("File:", uploaded.name)
                st.write("Size:", f"{uploaded.size:,} bytes")
                st.code(fingerprint)
                import json
                fingerprint_json = json.dumps(
                    {"filename": uploaded.name, "algorithm": "SHA-256", "fingerprint": fingerprint},
                    indent=2,
                )
                st.download_button(
                    "Download Fingerprint", fingerprint_json,
                    file_name="fingerprint.json", mime="application/json",
                )

    with compare_files:
        original = st.file_uploader("Upload original file", key="original_file")
        candidate = st.file_uploader("Upload file to verify", key="candidate_file")
        if st.button("Compare Files"):
            if original is None or candidate is None:
                st.warning("Upload both files first.")
            elif original.size + candidate.size > MAX_UPLOAD_BYTES:
                st.error("Combined file size exceeds 100 MB.")
            else:
                original_hash = hashlib.sha256(original.getvalue()).hexdigest()
                candidate_hash = hashlib.sha256(candidate.getvalue()).hexdigest()
                st.write("Original SHA-256")
                st.code(original_hash)
                st.write("Candidate SHA-256")
                st.code(candidate_hash)
                if hmac.compare_digest(original_hash, candidate_hash):
                    st.success("Files are identical.")
                else:
                    st.error("Files are different or modified.")

elif page == "📧 Spam Email Detector":
    st.header("Machine Learning Spam Detector")
    st.write("Analyze email content using your existing trained CyberShield model.")
    st.warning(
        "Do not paste real or confidential emails. Text is processed by the hosted app. "
        "The prediction is an estimate, not proof that a message is safe."
    )
    email_text = st.text_area(
        "Paste sample email content", height=220, max_chars=MAX_EMAIL_CHARS,
        placeholder="Paste a sample email for analysis...",
    )
    if st.button("Analyze Email"):
        if not email_text.strip():
            st.warning("Please paste an email first.")
        else:
            try:
                with st.spinner("Analyzing email..."):
                    bundle = load_spam_model()
                    if not bundle:
                        st.error("Spam model not found. Expected model/spam_model.joblib.")
                    else:
                        pipeline = bundle["pipeline"]
                        cleaned = clean_text(email_text)
                        probabilities = pipeline.predict_proba([cleaned])[0]
                        classes = list(pipeline.classes_)
                        spam_index = classes.index(1) if 1 in classes else len(classes) - 1
                        spam_probability = float(probabilities[spam_index]) * 100
                        st.metric("Spam Probability", f"{spam_probability:.1f}%")
                        st.progress(max(0.0, min(1.0, spam_probability / 100)))
                        if 40 <= spam_probability <= 60:
                            st.warning("UNCERTAIN — review this email carefully.")
                        elif spam_probability > 60:
                            st.error("POTENTIAL SPAM")
                        else:
                            st.success("LIKELY NOT SPAM — still verify links and sender.")
                        model_name = bundle.get("model_name", "CyberShield classifier")
                        st.caption(f"Model: {model_name}. This result is not a security guarantee.")
            except Exception as exc:
                st.error("Email analysis failed. Check the model file and dependencies.")
                st.caption(f"Technical detail: {type(exc).__name__}: {exc}")

st.divider()
st.caption(
    "CyberShield | Security Toolkit | Never enter real passwords or confidential "
    "emails into a public demonstration."
)
