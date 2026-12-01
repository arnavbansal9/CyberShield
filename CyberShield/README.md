# Cyber Shield

**Cyber Shield** is a local-first security toolkit built with a Python Flask backend, scikit-learn ML pipeline, and plain HTML/CSS/vanilla JavaScript frontend.

All three modules are now live:
1. **Tab 1 — Password Tools:** 100% client-side Live Password Strength Analyzer and `crypto.getRandomValues()` Password/Passphrase Generator.
2. **Tab 2 — File Integrity Checker:** Plain-language file fingerprint checker powered by streaming SHA-256 verification (compare two files, save/check `.fingerprint.json`, or check a website download checksum).
3. **Tab 3 — Spam Mail Filter:** Machine-learning email classifier (TF-IDF 1–2 grams + Logistic Regression trained on the Apache SpamAssassin public corpus) combined with plain-language scam warning checks and XSS-safe suspicious text/link highlighting.

---

## Project Structure

```text
cyber-shield/
├── app.py                     # Flask application factory, startup model load, security headers
├── file_integrity.py          # Tab 2: Streaming SHA-256/checksum endpoints & rate limiter
├── spam_filter.py             # Tab 3: Spam ML inference, rule checks, & rate limiter
├── train_model.py             # Offline/CLI trainer for TF-IDF + NB/Logistic Regression
├── requirements.txt           # Python dependencies (Flask, scikit-learn, joblib)
├── README.md                  # Setup, training, API docs, and usage
├── data/
│   └── spam_dataset.csv       # Generated/user-provided CSV ('label', 'text')
├── model/
│   └── spam_model.joblib      # Trained best model bundle loaded by Flask at startup
├── templates/
│   └── index.html             # Single-page shell & ARIA-accessible tab panels
└── static/
    ├── css/
    │   ├── style.css          # Mobile-first dark cyber theme
    │   ├── animations.css     # Intro, circuit header, pill tabs & 60fps UI motion
    │   └── spam_scene.css     # Tab 3 idle mail-sorting robot scene styles
    ├── images/
    │   ├── logo.jpg           # Original Cyber Shield logo
    │   └── logo.png           # Transparent RGBA logo & browser favicon
    ├── vendor/
    │   └── three.min.js       # Local Three.js build (CSP-safe, no external CDNs)
    └── js/
        ├── landing_bg.js      # Horizon perspective grid + rising sparks landing canvas
        ├── landing_globe.js   # Layered additive 3D wireframe/particle globe canvas
        ├── header_bg.js       # Header & tab bar circuit-trace + data pulse canvas
        ├── background.js      # Dashboard particle network canvas (pauses when hidden)
        ├── intro.js           # Landing screen sequence (plays every load, Enter only)
        ├── effects.js         # Sticky shrinking header, click ripples, and toast alerts
        ├── app.js             # Directional tab switching, pill indicator & URL hash router
        ├── wordlist.js        # Embedded 325 common passwords & 4,319 passphrase words
        ├── password.js        # Tab 1: Shared scoring engine, analyzer UI, crypto generator
        ├── file_integrity.js  # Tab 2: Compare, Protect/Check, and Website Checksum UI
        ├── spam_scene.js      # Tab 3: Idle robot mail-sorting SVG animation & counters
        └── spam_filter.js     # Tab 3: Email check UI, confidence meter & safe highlights
```

---

## Setup, Train & Run

### 1. Create Environment & Install Dependencies

**macOS & Linux:**
```bash
cd cyber-shield
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
```

**Windows (Command Prompt):**
```cmd
cd cyber-shield
python -m venv venv
venv\Scripts\activate.bat
pip install -r requirements.txt
```

**Windows (PowerShell):**
```powershell
cd cyber-shield
python -m venv venv
.\venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

### 2. Train the Spam Model

```bash
python train_model.py
```

`train_model.py` downloads the public Apache SpamAssassin corpus into `data/spam_dataset.csv` if not already present (or reads your own CSV with `label` and `text` columns at `data/spam_dataset.csv`), evaluates Multinomial Naive Bayes and Logistic Regression on a stratified 80/20 split, and saves the higher-F1 pipeline to `model/spam_model.joblib`.

### 3. Start the App

```bash
python app.py
```

Once started, open **http://127.0.0.1:5000** in your browser.

> **macOS Note (HTTP 403 on port 5000):** macOS AirPlay Receiver (`ControlCenter`) listens on port `5000` by default and returns `403 Forbidden` if Flask is not running or if you visit `http://localhost:5000` (IPv6). Always use **http://127.0.0.1:5000** while `python app.py` is running, or set a custom port via `CYBER_SHIELD_PORT=5050 python app.py`.

---

## API Endpoints

- **Tab 2 (File Integrity):** `POST /api/compare`, `POST /api/fingerprint`, `POST /api/fingerprint/check`, `POST /api/checksum` (100 MB limit, 8 KB streaming, zero disk storage).
- **Tab 3 (Spam Filter):** `POST /api/spam-check` — accepts JSON `{"text": "..."}` (1–20,000 chars), rate limited (60 req/60s per IP), never stores or logs email text, returns `verdict` (`fake` / `real` / `not sure` when spam probability is 40%–60%), `confidence`, `reasons`, and `highlights`.


---

## Animations & Distinct Backgrounds

- **Landing Screen (`landing_bg.js`, `landing_globe.js`, `intro.js`, `three.min.js`):** Plays on every page load (click **Enter Cyber Shield** to enter). Layers a subtle additive-blended Three.js wireframe/particle globe with soft faded edges on top of the deep black-to-dark-teal perspective horizon grid, rising data sparks, light streaks, and vignette, beneath the floating logo and glitching title.
- **Header & Tab Bar (`header_bg.js`):** Renders a dedicated animated circuit-board trace canvas with glowing data pulses and a faint gradient sweep that fades softly below the pill tabs—distinct from both the landing screen and the dashboard backdrop.
- **Tab 3 Idle Robot Scene (`spam_scene.js`, `spam_scene.css`):** While Tab 3 is open and no result is shown, an original metallic-gradient SVG robot (with expressive eyes, scan beam, jointed arms, and hover thrusters) sorts falling red skull-badged spam envelopes (spin-throw + trail + impact sparks + `BLOCKED` popup) and green real envelopes (scan beam + tick ring + sparkle + `SAFE` popup) at `~1.2–1.6s` per cycle (`SPEED` tunable constant). Clicking **Check Email** fades out the scene for the scan/result card; clicking **Clear** restores it.
- **Performance & Reduced Motion:** Canvases scale down density on small screens (`< 640px`), pause when the browser tab is hidden (`visibilitychange`), and render calm static versions under `prefers-reduced-motion: reduce`.

---

## Deploying on Streamlit Community Cloud

1. Push this folder to GitHub (repo root = this folder, `streamlit_app.py` at the top level).
2. Go to share.streamlit.io -> **Create app** -> pick the repo, branch `main`, main file `streamlit_app.py`.
3. In **Advanced settings** choose Python 3.12 or 3.13, then **Deploy**.

Run locally with `streamlit run streamlit_app.py`. The original Flask version (`app.py`) still works with `python app.py`.
