/**
 * Cyber Shield — Tab 3: Spam Mail Filter Client Logic
 *
 * Sends pasted email text to POST /api/spam-check (same-origin) and renders:
 *  - Plain-language verdict card (Fake / Real / Not sure)
 *  - Confidence meter
 *  - "Why?" list of plain-language reasons
 *  - XSS-safe highlighted preview of suspicious words and links
 */
(function (global) {
  "use strict";

  const MAX_CHARS = 20000;

  const EXAMPLE_FAKE_EMAIL =
    "Subject: URGENT: Your Account Will Be Suspended Today!!!\n\n" +
    "CONGRATULATIONS! You have won a $1,000,000 cash reward AND your online banking access is flagged.\n\n" +
    "ACT NOW and verify immediately within 24 hours to claim your prize and avoid account lock.\n" +
    "Click here to confirm your password, OTP, and bank account details:\n" +
    "http://192.168.45.12/verify-login or http://bit.ly/claim-prize-now";

  const EXAMPLE_REAL_EMAIL =
    "Subject: Updated notes for Thursday's product sync\n\n" +
    "Hi team,\n\n" +
    "Here is the draft agenda for Thursday's 10:00 AM sync:\n" +
    "1. Review Q4 onboarding checklist\n" +
    "2. Finalize release dates with QA\n" +
    "3. Open questions on documentation\n\n" +
    "Let me know if you want to add anything before tomorrow afternoon.\n\n" +
    "Best,\nMaya";

  function escapeRegExp(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  /**
   * Render email text into `containerEl` using DOM text nodes and <mark> elements
   * so any HTML/script tags in the pasted email are strictly escaped (zero XSS).
   */
  function renderHighlightedEmail(doc, containerEl, rawText, highlights) {
    containerEl.innerHTML = "";
    const links = Array.isArray(highlights && highlights.links) ? highlights.links : [];
    const words = Array.isArray(highlights && highlights.words) ? highlights.words : [];

    // Build non-overlapping highlight ranges sorted by start offset
    const ranges = [];
    const occupied = [];

    function overlaps(start, end) {
      for (let i = 0; i < occupied.length; i += 1) {
        if (start < occupied[i].end && end > occupied[i].start) {
          return true;
        }
      }
      return false;
    }

    // Highlight links first (higher priority)
    links.forEach((link) => {
      if (!link) return;
      const re = new RegExp(escapeRegExp(link), "gi");
      let match;
      while ((match = re.exec(rawText)) !== null) {
        const start = match.index;
        const end = start + match[0].length;
        if (!overlaps(start, end)) {
          occupied.push({ start, end });
          ranges.push({ start, end, kind: "link" });
        }
      }
    });

    // Highlight suspicious words/phrases
    words.forEach((word) => {
      if (!word || word.length < 2) return;
      const re = new RegExp(`\\b${escapeRegExp(word)}\\b`, "gi");
      let match;
      while ((match = re.exec(rawText)) !== null) {
        const start = match.index;
        const end = start + match[0].length;
        if (!overlaps(start, end)) {
          occupied.push({ start, end });
          ranges.push({ start, end, kind: "word" });
        }
      }
    });

    ranges.sort((a, b) => a.start - b.start);

    let cursor = 0;
    ranges.forEach((range) => {
      if (range.start > cursor) {
        containerEl.appendChild(doc.createTextNode(rawText.slice(cursor, range.start)));
      }
      const mark = doc.createElement("mark");
      mark.className = range.kind === "link" ? "spam-mark-link" : "spam-mark-word";
      mark.textContent = rawText.slice(range.start, range.end);
      containerEl.appendChild(mark);
      cursor = range.end;
    });

    if (cursor < rawText.length) {
      containerEl.appendChild(doc.createTextNode(rawText.slice(cursor)));
    }
  }

  function initSpamFilter() {
    const doc = global.document;
    if (!doc) return;

    const panel = doc.getElementById("panel-spam");
    if (!panel) return;

    const emailInput = doc.getElementById("spam-email-input");
    const textareaWrap = doc.getElementById("spam-textarea-wrap");
    const charCount = doc.getElementById("spam-char-count");
    const checkBtn = doc.getElementById("spam-check-btn");
    const clearBtn = doc.getElementById("spam-clear-btn");
    const fakeExampleBtn = doc.getElementById("spam-example-fake");
    const realExampleBtn = doc.getElementById("spam-example-real");

    const loadingBox = doc.getElementById("spam-loading");
    const errorBanner = doc.getElementById("spam-error-banner");
    const errorText = doc.getElementById("spam-error-text");
    const errorDismiss = doc.getElementById("spam-error-dismiss");

    const resultCard = doc.getElementById("spam-result-card");
    const verdictBanner = doc.getElementById("spam-verdict-banner");
    const verdictText = doc.getElementById("spam-verdict-text");
    const confidencePct = doc.getElementById("spam-confidence-pct");
    const confidenceBar = doc.getElementById("spam-confidence-bar");
    const confidenceFill = doc.getElementById("spam-confidence-fill");
    const reasonsList = doc.getElementById("spam-reasons-list");
    const previewBox = doc.getElementById("spam-highlighted-preview");

    function updateCharCount() {
      const len = emailInput.value.length;
      charCount.textContent = `${len.toLocaleString()} / ${MAX_CHARS.toLocaleString()}`;
    }

    function showError(msg) {
      errorText.textContent = msg;
      errorBanner.hidden = false;
    }

    function clearError() {
      errorBanner.hidden = true;
      errorText.textContent = "";
    }

    function renderResult(rawText, data) {
      resultCard.hidden = false;
      resultCard.classList.remove("is-revealing");
      void resultCard.offsetWidth;
      resultCard.classList.add("is-revealing");
      verdictBanner.classList.remove("is-fake", "is-real", "is-unsure");

      if (data.verdict === "fake") {
        verdictBanner.classList.add("is-fake");
        verdictText.textContent = "⚠ Likely FAKE. This looks like spam or a scam";
      } else if (data.verdict === "real") {
        verdictBanner.classList.add("is-real");
        verdictText.textContent = "✓ Looks REAL. No major warning signs";
      } else {
        verdictBanner.classList.add("is-unsure");
        verdictText.textContent = "? Not sure. Be careful";
      }

      const conf = Math.max(0, Math.min(100, Number(data.confidence) || 0));
      confidencePct.textContent = `${conf.toFixed(0)}%`;
      confidenceBar.setAttribute("aria-valuenow", String(Math.round(conf)));
      confidenceFill.dataset.verdict = data.verdict;
      confidenceFill.style.width = `${Math.max(4, conf)}%`;

      reasonsList.innerHTML = "";
      (data.reasons || []).forEach((reason) => {
        const li = doc.createElement("li");
        li.className = data.verdict === "real" ? "tip-item tip-good" : "tip-item";
        li.textContent = reason;
        reasonsList.appendChild(li);
      });

      renderHighlightedEmail(doc, previewBox, rawText, data.highlights);
    }

    emailInput.addEventListener("input", () => {
      updateCharCount();
      clearError();
    });

    errorDismiss.addEventListener("click", clearError);

    fakeExampleBtn.addEventListener("click", () => {
      emailInput.value = EXAMPLE_FAKE_EMAIL;
      updateCharCount();
      clearError();
      emailInput.focus();
    });

    realExampleBtn.addEventListener("click", () => {
      emailInput.value = EXAMPLE_REAL_EMAIL;
      updateCharCount();
      clearError();
      emailInput.focus();
    });

    clearBtn.addEventListener("click", () => {
      emailInput.value = "";
      updateCharCount();
      clearError();
      resultCard.hidden = true;
      previewBox.innerHTML = "";
      reasonsList.innerHTML = "";
      if (global.CyberShieldSpamScene && typeof global.CyberShieldSpamScene.start === "function") {
        global.CyberShieldSpamScene.start();
      }
      emailInput.focus();
    });

    checkBtn.addEventListener("click", async () => {
      clearError();
      const rawText = emailInput.value;
      if (!rawText.trim()) {
        showError("Please paste the email text first.");
        return;
      }
      if (rawText.length > MAX_CHARS) {
        showError(`Email text is too long. Please keep it under ${MAX_CHARS.toLocaleString()} characters.`);
        return;
      }

      resultCard.hidden = true;
      if (global.CyberShieldSpamScene && typeof global.CyberShieldSpamScene.stopForCheck === "function") {
        global.CyberShieldSpamScene.stopForCheck();
      }

      loadingBox.hidden = false;
      if (textareaWrap) textareaWrap.classList.add("is-scanning");
      checkBtn.disabled = true;

      const waitMinFade = new Promise((resolve) => global.setTimeout(resolve, 420));

      try {
        const fetchPromise = fetch("/api/spam-check", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: rawText })
        });
        const [resp] = await Promise.all([fetchPromise, waitMinFade]);

        let data = null;
        try {
          data = await resp.json();
        } catch (_err) {
          throw new Error("Could not read the server response. Please try again.");
        }
        if (!resp.ok) {
          throw new Error((data && data.error) || "Unable to check this email right now.");
        }
        renderResult(rawText, data);
      } catch (err) {
        resultCard.hidden = true;
        showError(err.message);
        if (global.CyberShieldSpamScene && typeof global.CyberShieldSpamScene.restoreOnError === "function") {
          global.CyberShieldSpamScene.restoreOnError();
        }
      } finally {
        loadingBox.hidden = true;
        if (textareaWrap) textareaWrap.classList.remove("is-scanning");
        checkBtn.disabled = false;
      }
    });

    updateCharCount();
  }

  if (typeof global.document !== "undefined") {
    if (global.document.readyState === "loading") {
      global.document.addEventListener("DOMContentLoaded", initSpamFilter);
    } else {
      initSpamFilter();
    }
  }
})(typeof window !== "undefined" ? window : globalThis);
