/**
 * Cyber Shield — Client-Side Password Strength Analyzer & Cryptographic Generator
 *
 * Security invariants:
 *  - Zero network calls, zero localStorage/sessionStorage, zero password logging.
 *  - Uses `crypto.getRandomValues()` exclusively with rejection sampling (no modulo bias).
 *  - Single shared `analyzePassword()` scoring engine powers both the Analyzer and Generator.
 */
(function (global) {
  "use strict";

  const wordlists = global.CYBER_SHIELD_WORDLISTS || {
    COMMON_PASSWORDS: [],
    PASSPHRASE_WORDS: []
  };

  const COMMON_SET = new Set(
    wordlists.COMMON_PASSWORDS.map((w) => String(w).toLowerCase())
  );
  const PASSPHRASE_WORDS = wordlists.PASSPHRASE_WORDS;
  const PASSPHRASE_WORD_SET = new Set(
    PASSPHRASE_WORDS.map((w) => String(w).toLowerCase())
  );

  // Common keyboard rows (forward and reverse checked via substring matching)
  const KEYBOARD_ROWS = [
    "1234567890-=",
    "qwertyuiop[]\\",
    "asdfghjkl;'",
    "zxcvbnm,./",
    "1qaz2wsx3edc4rfv5tgb6yhn7ujm8ik,9ol.0p;/",
    "qazwsxedcrfvtgbyhnujmikolp"
  ];

  const LEET_MAP = {
    "@": "a",
    "4": "a",
    "^": "a",
    "8": "b",
    "(": "c",
    "3": "e",
    "6": "g",
    "9": "g",
    "1": "i",
    "!": "i",
    "|": "i",
    "0": "o",
    "5": "s",
    "$": "s",
    "7": "t",
    "+": "t",
    "2": "z"
  };

  const CHAR_SETS = {
    uppercase: "ABCDEFGHIJKLMNOPQRSTUVWXYZ",
    lowercase: "abcdefghijklmnopqrstuvwxyz",
    numbers: "0123456789",
    symbols: "!@#$%^&*()-_=+[]{}|;:,.<>?/~"
  };

  const AMBIGUOUS_CHARS = new Set(["0", "O", "1", "l", "I"]);

  /* ------------------------------------------------------------------------
   * Cryptographic Randomness (Rejection Sampling)
   * ------------------------------------------------------------------------ */

  /**
   * Returns a cryptographically uniform integer in [0, max).
   * Uses rejection sampling over 32-bit unsigned integers to eliminate modulo bias.
   * @param {number} max
   * @returns {number}
   */
  function secureRandomInt(max) {
    if (!Number.isInteger(max) || max <= 0 || max > 0x100000000) {
      throw new RangeError("secureRandomInt max must be a positive 32-bit integer.");
    }
    const cryptoObj = global.crypto;
    if (!cryptoObj || typeof cryptoObj.getRandomValues !== "function") {
      throw new Error("Web Crypto API (crypto.getRandomValues) is unavailable.");
    }

    const range = 0x100000000;
    const limit = range - (range % max);
    const buf = new Uint32Array(1);
    let value;
    do {
      cryptoObj.getRandomValues(buf);
      value = buf[0];
    } while (value >= limit);
    return value % max;
  }

  /**
   * In-place Fisher-Yates shuffle backed by secureRandomInt.
   * @template T
   * @param {T[]} items
   * @returns {T[]}
   */
  function secureShuffle(items) {
    for (let i = items.length - 1; i > 0; i -= 1) {
      const j = secureRandomInt(i + 1);
      const tmp = items[i];
      items[i] = items[j];
      items[j] = tmp;
    }
    return items;
  }

  /**
   * Filter out visually ambiguous characters if requested.
   * @param {string} charset
   * @param {boolean} excludeAmbiguous
   * @returns {string}
   */
  function filterAmbiguous(charset, excludeAmbiguous) {
    if (!excludeAmbiguous) {
      return charset;
    }
    let out = "";
    for (let i = 0; i < charset.length; i += 1) {
      if (!AMBIGUOUS_CHARS.has(charset[i])) {
        out += charset[i];
      }
    }
    return out;
  }

  /**
   * Generate a random password guaranteeing at least one character from each
   * selected set, with zero modulo bias.
   * @param {{
   *   length?: number,
   *   uppercase?: boolean,
   *   lowercase?: boolean,
   *   numbers?: boolean,
   *   symbols?: boolean,
   *   excludeAmbiguous?: boolean
   * }} options
   * @returns {string}
   */
  function generateRandomPassword(options) {
    const opts = Object.assign(
      {
        length: 20,
        uppercase: true,
        lowercase: true,
        numbers: true,
        symbols: true,
        excludeAmbiguous: false
      },
      options
    );

    const activePools = [];
    if (opts.uppercase) {
      activePools.push(filterAmbiguous(CHAR_SETS.uppercase, opts.excludeAmbiguous));
    }
    if (opts.lowercase) {
      activePools.push(filterAmbiguous(CHAR_SETS.lowercase, opts.excludeAmbiguous));
    }
    if (opts.numbers) {
      activePools.push(filterAmbiguous(CHAR_SETS.numbers, opts.excludeAmbiguous));
    }
    if (opts.symbols) {
      activePools.push(filterAmbiguous(CHAR_SETS.symbols, opts.excludeAmbiguous));
    }

    if (activePools.length === 0) {
      activePools.push(filterAmbiguous(CHAR_SETS.lowercase, opts.excludeAmbiguous));
    }

    const length = Math.max(opts.length, activePools.length, 8);
    const combinedPool = activePools.join("");
    const chars = [];

    // Guarantee at least one character from every selected character set
    for (let i = 0; i < activePools.length; i += 1) {
      const pool = activePools[i];
      chars.push(pool.charAt(secureRandomInt(pool.length)));
    }

    // Fill remaining positions uniformly from combined pool
    while (chars.length < length) {
      chars.push(combinedPool.charAt(secureRandomInt(combinedPool.length)));
    }

    return secureShuffle(chars).join("");
  }

  /**
   * Generate a Diceware-style passphrase from the embedded wordlist.
   * @param {{ wordCount?: number, separator?: string }} options
   * @returns {string}
   */
  function generatePassphrase(options) {
    const opts = Object.assign({ wordCount: 5, separator: "-" }, options);
    const count = Math.min(8, Math.max(3, Number(opts.wordCount) || 5));
    const separator = typeof opts.separator === "string" ? opts.separator : "-";
    const words = [];

    for (let i = 0; i < count; i += 1) {
      words.push(PASSPHRASE_WORDS[secureRandomInt(PASSPHRASE_WORDS.length)]);
    }
    return words.join(separator);
  }

  /* ------------------------------------------------------------------------
   * Shared Password Pattern Detection & Scoring Engine
   * ------------------------------------------------------------------------ */

  /**
   * Normalize leetspeak substitutions to plain lowercase letters.
   * @param {string} value
   * @returns {string}
   */
  function normalizeLeetspeak(value) {
    let out = "";
    const lower = value.toLowerCase();
    for (let i = 0; i < lower.length; i += 1) {
      const ch = lower[i];
      out += Object.prototype.hasOwnProperty.call(LEET_MAP, ch) ? LEET_MAP[ch] : ch;
    }
    return out;
  }

  /**
   * Check whether password matches a common password or leetspeak variant.
   * Returns { isExactCommon, isLeetCommon }.
   * @param {string} password
   * @param {boolean} isMultiWordPassphrase
   * @returns {{ isExactCommon: boolean, isLeetCommon: boolean }}
   */
  function detectCommonPassword(password, isMultiWordPassphrase) {
    const lower = password.toLowerCase();
    if (COMMON_SET.has(lower)) {
      return { isExactCommon: true, isLeetCommon: true };
    }

    const leetFull = normalizeLeetspeak(lower);
    if (COMMON_SET.has(leetFull)) {
      return { isExactCommon: true, isLeetCommon: true };
    }

    // Also inspect without trailing digits/symbols (e.g., "Tr0ub4dor&3" -> "troubador")
    const strippedSuffix = lower.replace(/[^a-z]+$/g, "");
    const strippedCore = normalizeLeetspeak(
      lower.replace(/[^a-z0-9@$!|+]+/g, "").replace(/[0-9]+$/g, "")
    );
    const strippedLeetAlpha = normalizeLeetspeak(strippedSuffix).replace(/[^a-z]/g, "");

    if (
      (strippedCore.length >= 4 && COMMON_SET.has(strippedCore)) ||
      (strippedLeetAlpha.length >= 4 && COMMON_SET.has(strippedLeetAlpha))
    ) {
      return { isExactCommon: false, isLeetCommon: true };
    }

    // Penalize single dictionary words dressed up with leetspeak/digits (unless multi-word passphrase)
    if (!isMultiWordPassphrase) {
      if (
        (strippedCore.length >= 5 && PASSPHRASE_WORD_SET.has(strippedCore)) ||
        (strippedLeetAlpha.length >= 5 && PASSPHRASE_WORD_SET.has(strippedLeetAlpha))
      ) {
        return { isExactCommon: false, isLeetCommon: true };
      }
    }

    return { isExactCommon: false, isLeetCommon: false };
  }

  /**
   * Detect 3+ identical consecutive characters (e.g. "aaa", "111").
   * @param {string} password
   * @returns {boolean}
   */
  function hasRepeatedChars(password) {
    return /(.)\1\1/.test(password);
  }

  /**
   * Detect 3+ ascending or descending alphanumeric sequences (e.g. "abc", "cba", "123", "321").
   * @param {string} password
   * @returns {boolean}
   */
  function hasSequentialChars(password) {
    if (password.length < 3) {
      return false;
    }
    const lower = password.toLowerCase();
    let streak = 1;
    let prevDiff = 0;

    for (let i = 1; i < lower.length; i += 1) {
      const prevCode = lower.charCodeAt(i - 1);
      const currCode = lower.charCodeAt(i);
      const isAlphaNumPair =
        (/[a-z]/.test(lower[i - 1]) && /[a-z]/.test(lower[i])) ||
        (/[0-9]/.test(lower[i - 1]) && /[0-9]/.test(lower[i]));

      const diff = currCode - prevCode;
      if (isAlphaNumPair && (diff === 1 || diff === -1)) {
        if (diff === prevDiff) {
          streak += 1;
        } else {
          streak = 2;
          prevDiff = diff;
        }
        if (streak >= 3) {
          return true;
        }
      } else {
        streak = 1;
        prevDiff = 0;
      }
    }
    return false;
  }

  /**
   * Detect 4+ character keyboard walk patterns (e.g. "qwerty", "asdf", "zxcv", "1qaz")
   * in both forward and reverse directions.
   * @param {string} password
   * @returns {boolean}
   */
  function hasKeyboardPattern(password) {
    if (password.length < 4) {
      return false;
    }
    const lower = password.toLowerCase();
    const minRun = 4;

    for (let r = 0; r < KEYBOARD_ROWS.length; r += 1) {
      const row = KEYBOARD_ROWS[r];
      const rev = row.split("").reverse().join("");
      for (let i = 0; i <= row.length - minRun; i += 1) {
        const forwardSlice = row.slice(i, i + minRun);
        const reverseSlice = rev.slice(i, i + minRun);
        if (lower.includes(forwardSlice) || lower.includes(reverseSlice)) {
          return true;
        }
      }
    }
    return false;
  }

  /**
   * Check whether the password is a multi-word passphrase (e.g. "acorn-marble-orbit-quartz-zenith").
   * @param {string} password
   * @returns {{ isPassphrase: boolean, words: string[] }}
   */
  function detectPassphraseStructure(password) {
    const parts = password.split(/[-_./\s]+/).filter((p) => p.length > 0);
    if (parts.length < 3) {
      return { isPassphrase: false, words: parts };
    }
    const alphaWords = parts.filter((p) => /^[A-Za-z]{3,}$/.test(p));
    const isPassphrase = alphaWords.length >= 3 && alphaWords.length >= parts.length - 1;
    return { isPassphrase, words: parts };
  }

  /**
   * Format estimated crack time from effective entropy bits.
   * Assumes a realistic offline GPU cluster rate of 10^9 guesses/sec.
   * @param {number} entropyBits
   * @returns {string}
   */
  function formatCrackTime(entropyBits) {
    if (entropyBits <= 0) {
      return "Instantly";
    }
    const guessesPerSec = 1e9;
    // Average expected guesses is half the search space: 2^(entropyBits - 1)
    const log10Seconds = (entropyBits - 1) * Math.LOG10E * Math.LN2 - Math.log10(guessesPerSec);

    if (log10Seconds < 0) {
      return "Instantly";
    }
    const seconds = Math.pow(10, Math.min(log10Seconds, 20));

    if (seconds < 1) {
      return "Instantly";
    }
    if (seconds < 60) {
      const s = Math.round(seconds);
      return `${s} second${s === 1 ? "" : "s"}`;
    }
    const minutes = seconds / 60;
    if (minutes < 60) {
      const m = Math.round(minutes);
      return `${m} minute${m === 1 ? "" : "s"}`;
    }
    const hours = minutes / 60;
    if (hours < 24) {
      const h = Math.round(hours);
      return `${h} hour${h === 1 ? "" : "s"}`;
    }
    const days = hours / 24;
    if (days < 365.25) {
      const d = Math.round(days);
      return `${d} day${d === 1 ? "" : "s"}`;
    }
    const years = days / 365.25;
    if (years < 1e3) {
      const y = Math.round(years);
      return `${y} year${y === 1 ? "" : "s"}`;
    }
    if (years < 1e6) {
      return `${Math.round(years / 1e3).toLocaleString()} thousand years`;
    }
    if (years < 1e9) {
      return `${Math.round(years / 1e6).toLocaleString()} million years`;
    }
    if (years < 1e12) {
      return `${Math.round(years / 1e9).toLocaleString()} billion years`;
    }
    return "Trillions of years";
  }

  /**
   * Map numeric score [0..100] to label and CSS data-level token.
   * @param {number} score
   * @returns {{ label: string, level: string }}
   */
  function getRatingMeta(score) {
    if (score < 20) {
      return { label: "Very Weak", level: "very-weak" };
    }
    if (score < 40) {
      return { label: "Weak", level: "weak" };
    }
    if (score < 60) {
      return { label: "Fair", level: "fair" };
    }
    if (score < 80) {
      return { label: "Strong", level: "strong" };
    }
    return { label: "Very Strong", level: "very-strong" };
  }

  /**
   * Shared Password Strength Scoring Function.
   * Evaluates a password entirely in memory and returns score, rating, entropy,
   * crack time, 9 checklist booleans, and actionable improvement tips.
   * @param {string} password
   */
  function analyzePassword(password) {
    if (typeof password !== "string" || password.length === 0) {
      return {
        empty: true,
        score: 0,
        label: "Waiting for input",
        level: "empty",
        entropyBits: 0,
        crackTime: "—",
        criteria: {
          length: false,
          uppercase: false,
          lowercase: false,
          number: false,
          symbol: false,
          notCommon: false,
          noRepeats: false,
          noSequences: false,
          noKeyboard: false
        },
        tips: ["Start typing a password to receive tailored security guidance."]
      };
    }

    const hasUpper = /[A-Z]/.test(password);
    const hasLower = /[a-z]/.test(password);
    const hasNumber = /[0-9]/.test(password);
    const hasSymbol = /[^A-Za-z0-9]/.test(password);

    const passphraseInfo = detectPassphraseStructure(password);
    const commonCheck = detectCommonPassword(password, passphraseInfo.isPassphrase);
    const repeatsFound = hasRepeatedChars(password);
    const sequencesFound = hasSequentialChars(password);
    const keyboardFound = hasKeyboardPattern(password);

    const criteria = {
      length: password.length >= 12,
      uppercase: hasUpper,
      lowercase: hasLower,
      number: hasNumber,
      symbol: hasSymbol,
      notCommon: !commonCheck.isExactCommon && !commonCheck.isLeetCommon,
      noRepeats: !repeatsFound,
      noSequences: !sequencesFound,
      noKeyboard: !keyboardFound
    };

    // Character pool size calculation
    let poolSize = 0;
    if (hasLower) poolSize += 26;
    if (hasUpper) poolSize += 26;
    if (hasNumber) poolSize += 10;
    if (hasSymbol) poolSize += 32;
    if (poolSize === 0) poolSize = 26;

    // Effective entropy estimation
    let entropyBits;
    if (passphraseInfo.isPassphrase) {
      const bitsPerWord = Math.log2(Math.max(PASSPHRASE_WORDS.length, 500));
      entropyBits = passphraseInfo.words.length * bitsPerWord;
      if (hasUpper) entropyBits += 4;
      if (hasNumber) entropyBits += 4;
    } else {
      entropyBits = password.length * Math.log2(poolSize);
    }

    // Penalize predictable structures in effective entropy
    if (commonCheck.isExactCommon) {
      entropyBits = Math.min(entropyBits, 10);
    } else if (commonCheck.isLeetCommon) {
      // Leetspeak dictionary words have dramatically lower real entropy than naive pool math suggests
      entropyBits = Math.min(entropyBits * 0.45, 30);
    }

    if (repeatsFound) {
      entropyBits = Math.max(4, entropyBits - 12);
    }
    if (sequencesFound) {
      entropyBits = Math.max(4, entropyBits - 14);
    }
    if (keyboardFound) {
      entropyBits = Math.max(4, entropyBits - 16);
    }

    // Compute 0-100 score from effective entropy, variety, and penalties
    let score = 0;
    if (passphraseInfo.isPassphrase) {
      // 3 words (~31 bits) -> ~45; 4 words (~42 bits) -> ~56; 5 words (~52 bits) -> ~72; 6+ words -> 82+
      score = Math.round(entropyBits * 1.25 + (password.length >= 24 ? 8 : 0));
    } else {
      const varietyCount = [hasUpper, hasLower, hasNumber, hasSymbol].filter(Boolean).length;
      score = Math.round(Math.min(76, entropyBits * 0.68) + varietyCount * 5 + (criteria.length ? 8 : 0));
    }

    // Apply explicit security penalties
    if (password.length < 8) {
      score = Math.min(score, 22);
    } else if (!criteria.length) {
      score -= 8;
    }

    if (repeatsFound) score -= 12;
    if (sequencesFound) score -= 12;
    if (keyboardFound) score -= 15;

    if (commonCheck.isExactCommon) {
      score = Math.min(score, 10);
    } else if (commonCheck.isLeetCommon) {
      score = Math.min(score - 12, 42);
    }

    score = Math.max(0, Math.min(100, Math.round(score)));
    const rating = getRatingMeta(score);

    // Build specific, actionable tips
    const tips = [];
    if (!criteria.notCommon) {
      tips.push("Avoid common passwords and predictable leetspeak substitutions (e.g., @ for a, 0 for o).");
    }
    if (!criteria.length) {
      const needed = 12 - password.length;
      tips.push(`Add ${needed} more character${needed === 1 ? "" : "s"} to reach at least 12 characters.`);
    }
    if (!criteria.noRepeats) {
      tips.push("Remove repeated characters in a row (e.g., aaa or 111).");
    }
    if (!criteria.noSequences) {
      tips.push("Avoid sequential letters or numbers (e.g., abc or 123).");
    }
    if (!criteria.noKeyboard) {
      tips.push("Avoid keyboard walk patterns (e.g., qwerty or asdf).");
    }
    if (!passphraseInfo.isPassphrase) {
      if (!criteria.uppercase) tips.push("Add uppercase letters (A–Z).");
      if (!criteria.lowercase) tips.push("Add lowercase letters (a–z).");
      if (!criteria.number) tips.push("Add numbers (0–9).");
      if (!criteria.symbol) tips.push("Add special symbols (e.g., !@#$%).");
    } else if (passphraseInfo.words.length < 5) {
      tips.push("Add another random word to increase passphrase strength.");
    }

    if (tips.length === 0) {
      if (score >= 80) {
        tips.push("Excellent password — high entropy with no common patterns detected.");
      } else {
        tips.push("Solid password. Adding extra length will boost resistance against offline cracking.");
      }
    }

    return {
      empty: false,
      score,
      label: rating.label,
      level: rating.level,
      entropyBits: Number(entropyBits.toFixed(1)),
      crackTime: formatCrackTime(entropyBits),
      criteria,
      tips,
      isStrong: score >= 60
    };
  }

  /* ------------------------------------------------------------------------
   * DOM Wiring (runs only when executed in browser with Cyber Shield markup)
   * ------------------------------------------------------------------------ */

  function bindUI() {
    const doc = global.document;
    if (!doc) return;

    const passwordInput = doc.getElementById("password-input");
    if (!passwordInput) return;

    // Analyzer elements
    const toggleVisBtn = doc.getElementById("toggle-visibility");
    const toggleVisLabel = doc.getElementById("toggle-visibility-label");
    const clearBtn = doc.getElementById("clear-password");
    const strengthLabel = doc.getElementById("strength-label");
    const strengthScore = doc.getElementById("strength-score");
    const strengthBar = doc.getElementById("strength-progressbar");
    const strengthFill = doc.getElementById("strength-fill");
    const entropyValue = doc.getElementById("entropy-value");
    const crackTimeValue = doc.getElementById("crack-time-value");
    const checklistItems = Array.from(doc.querySelectorAll("#criteria-checklist .check-item"));
    const tipsList = doc.getElementById("analyzer-tips");
    const suggestionsPanel = doc.getElementById("suggestions-panel");
    const suggestionsList = doc.getElementById("suggestions-list");
    const refreshSuggestionsBtn = doc.getElementById("refresh-suggestions");

    // Generator elements
    const modeRandomBtn = doc.getElementById("mode-random");
    const modePassphraseBtn = doc.getElementById("mode-passphrase");
    const randomControls = doc.getElementById("random-controls");
    const passphraseControls = doc.getElementById("passphrase-controls");
    const generatedOutput = doc.getElementById("generated-output");
    const copyGeneratedBtn = doc.getElementById("copy-generated");
    const regenerateBtn = doc.getElementById("regenerate-btn");
    const generateBtn = doc.getElementById("generate-btn");

    const genStrengthLabel = doc.getElementById("gen-strength-label");
    const genStrengthScore = doc.getElementById("gen-strength-score");
    const genStrengthBar = doc.getElementById("gen-strength-progressbar");
    const genStrengthFill = doc.getElementById("gen-strength-fill");
    const genEntropyValue = doc.getElementById("gen-entropy-value");
    const genCrackTimeValue = doc.getElementById("gen-crack-time-value");

    const lengthSlider = doc.getElementById("length-slider");
    const lengthValue = doc.getElementById("length-value");
    const optUpper = doc.getElementById("opt-uppercase");
    const optLower = doc.getElementById("opt-lowercase");
    const optNumbers = doc.getElementById("opt-numbers");
    const optSymbols = doc.getElementById("opt-symbols");
    const optExcludeAmbiguous = doc.getElementById("opt-exclude-ambiguous");

    const wordCountSlider = doc.getElementById("word-count-slider");
    const wordCountValue = doc.getElementById("word-count-value");
    const separatorSelect = doc.getElementById("separator-select");

    let generatorMode = "random";
    let suggestionsVisible = false;

    /**
     * Copy text to clipboard with temporary "Copied!" visual confirmation.
     * @param {string} text
     * @param {HTMLButtonElement} button
     */
    function copyWithFeedback(text, button) {
      if (!text) return;
      const originalText = button.dataset.originalLabel || button.textContent.trim();
      button.dataset.originalLabel = originalText;

      const finish = () => {
        button.textContent = "Copied!";
        button.classList.add("is-copied");
        if (global.CyberShieldUI && typeof global.CyberShieldUI.showToast === "function") {
          global.CyberShieldUI.showToast("Copied!");
        }
        if (button._copyTimer) {
          global.clearTimeout(button._copyTimer);
        }
        button._copyTimer = global.setTimeout(() => {
          button.textContent = originalText;
          button.classList.remove("is-copied");
        }, 1600);
      };

      if (global.navigator && global.navigator.clipboard && global.navigator.clipboard.writeText) {
        global.navigator.clipboard.writeText(text).then(finish).catch(() => {
          fallbackCopy(text);
          finish();
        });
      } else {
        fallbackCopy(text);
        finish();
      }
    }

    function fallbackCopy(text) {
      const temp = doc.createElement("textarea");
      temp.value = text;
      temp.setAttribute("readonly", "");
      temp.style.position = "fixed";
      temp.style.opacity = "0";
      doc.body.appendChild(temp);
      temp.select();
      try {
        doc.execCommand("copy");
      } catch (_err) {
        // Ignore clipboard denial
      }
      doc.body.removeChild(temp);
    }

    /**
     * Animate numeric score count-up smoothly while keeping aria-valuenow exact.
     */
    function animateScoreCount(scoreEl, targetScore) {
      const reduced = Boolean(
        global.matchMedia && global.matchMedia("(prefers-reduced-motion: reduce)").matches
      );
      const from = Number(scoreEl.dataset.currentScore || scoreEl.textContent || 0);
      scoreEl.dataset.currentScore = String(targetScore);

      if (reduced || from === targetScore || typeof global.requestAnimationFrame !== "function") {
        scoreEl.textContent = String(targetScore);
        return;
      }

      if (scoreEl._scoreRaf) {
        global.cancelAnimationFrame(scoreEl._scoreRaf);
      }
      const start = global.performance ? global.performance.now() : Date.now();
      const duration = 260;

      const step = (now) => {
        const elapsed = (now || Date.now()) - start;
        const progress = Math.min(1, elapsed / duration);
        const eased = 1 - Math.pow(1 - progress, 3);
        scoreEl.textContent = String(Math.round(from + (targetScore - from) * eased));
        if (progress < 1) {
          scoreEl._scoreRaf = global.requestAnimationFrame(step);
        } else {
          scoreEl.textContent = String(targetScore);
          scoreEl._scoreRaf = null;
        }
      };
      scoreEl._scoreRaf = global.requestAnimationFrame(step);
    }

    /**
     * Render strength meter UI for either Analyzer or Generator.
     */
    function renderStrengthMeter(result, els) {
      els.label.textContent = result.label;
      els.label.dataset.level = result.level;
      animateScoreCount(els.score, result.score);
      els.bar.setAttribute("aria-valuenow", String(result.score));
      els.fill.dataset.level = result.level;
      els.fill.style.width = `${result.empty ? 0 : Math.max(4, result.score)}%`;
      els.entropy.textContent = `${result.entropyBits.toFixed(1)} bits`;
      els.crackTime.textContent = result.crackTime;
    }

    /**
     * Build 3 independent random passwords + 1 memorable passphrase.
     * Never derives anything from the user's typed password.
     */
    function populateSuggestions() {
      const suggestions = [
        {
          kind: "Random (16 chars)",
          value: generateRandomPassword({
            length: 16,
            uppercase: true,
            lowercase: true,
            numbers: true,
            symbols: true,
            excludeAmbiguous: true
          })
        },
        {
          kind: "Random (18 chars)",
          value: generateRandomPassword({
            length: 18,
            uppercase: true,
            lowercase: true,
            numbers: true,
            symbols: true,
            excludeAmbiguous: false
          })
        },
        {
          kind: "Random (20 chars)",
          value: generateRandomPassword({
            length: 20,
            uppercase: true,
            lowercase: true,
            numbers: true,
            symbols: true,
            excludeAmbiguous: true
          })
        },
        {
          kind: "Memorable Passphrase",
          value: generatePassphrase({ wordCount: 5, separator: "-" })
        }
      ];

      suggestionsList.innerHTML = "";
      suggestions.forEach((item) => {
        const li = doc.createElement("li");
        li.className = "suggestion-item";

        const main = doc.createElement("div");
        main.className = "suggestion-main";

        const kindSpan = doc.createElement("span");
        kindSpan.className = "suggestion-kind";
        kindSpan.textContent = item.kind;

        const codeEl = doc.createElement("code");
        codeEl.className = "suggestion-code";
        codeEl.textContent = item.value;

        main.appendChild(kindSpan);
        main.appendChild(codeEl);

        const actions = doc.createElement("div");
        actions.className = "suggestion-actions";

        const copyBtn = doc.createElement("button");
        copyBtn.type = "button";
        copyBtn.className = "cyber-btn cyber-btn-ghost cyber-btn-sm";
        copyBtn.textContent = "Copy";
        copyBtn.addEventListener("click", () => copyWithFeedback(item.value, copyBtn));

        const useBtn = doc.createElement("button");
        useBtn.type = "button";
        useBtn.className = "cyber-btn cyber-btn-primary cyber-btn-sm";
        useBtn.textContent = "Use this";
        useBtn.addEventListener("click", () => {
          passwordInput.value = item.value;
          updateAnalyzer();
          passwordInput.focus();
        });

        actions.appendChild(copyBtn);
        actions.appendChild(useBtn);

        li.appendChild(main);
        li.appendChild(actions);
        suggestionsList.appendChild(li);
      });
    }

    /**
     * Run live analysis on the password input and update all Analyzer UI sections.
     */
    function updateAnalyzer() {
      const value = passwordInput.value;
      clearBtn.hidden = value.length === 0;

      const result = analyzePassword(value);

      renderStrengthMeter(result, {
        label: strengthLabel,
        score: strengthScore,
        bar: strengthBar,
        fill: strengthFill,
        entropy: entropyValue,
        crackTime: crackTimeValue
      });

      // Update 9-point checklist
      checklistItems.forEach((item) => {
        const key = item.dataset.criterion;
        const passed = !result.empty && Boolean(result.criteria[key]);
        item.classList.toggle("is-pass", passed);
        const icon = item.querySelector(".check-icon");
        if (icon) {
          icon.textContent = passed ? "✓" : "✕";
        }
      });

      // Update actionable tips
      tipsList.innerHTML = "";
      result.tips.forEach((tipText) => {
        const li = doc.createElement("li");
        if (result.empty) {
          li.className = "tip-item tip-neutral";
        } else if (result.score >= 60 && result.tips.length === 1) {
          li.className = "tip-item tip-good";
        } else {
          li.className = "tip-item";
        }
        li.textContent = tipText;
        tipsList.appendChild(li);
      });

      // Show independent strong suggestions automatically when score is below Strong
      const shouldShowSuggestions = !result.empty && result.score < 60;
      if (shouldShowSuggestions) {
        if (!suggestionsVisible) {
          populateSuggestions();
          suggestionsVisible = true;
        }
        suggestionsPanel.hidden = false;
      } else {
        suggestionsVisible = false;
        suggestionsPanel.hidden = true;
        suggestionsList.innerHTML = "";
      }
    }

    /**
     * Generate a secret according to current Generator controls and score it
     * with the shared `analyzePassword()` engine.
     */
    function runGenerator() {
      let secret;
      if (generatorMode === "passphrase") {
        secret = generatePassphrase({
          wordCount: Number(wordCountSlider.value),
          separator: separatorSelect.value
        });
      } else {
        secret = generateRandomPassword({
          length: Number(lengthSlider.value),
          uppercase: optUpper.checked,
          lowercase: optLower.checked,
          numbers: optNumbers.checked,
          symbols: optSymbols.checked,
          excludeAmbiguous: optExcludeAmbiguous.checked
        });
      }

      generatedOutput.value = secret;
      const result = analyzePassword(secret);
      renderStrengthMeter(result, {
        label: genStrengthLabel,
        score: genStrengthScore,
        bar: genStrengthBar,
        fill: genStrengthFill,
        entropy: genEntropyValue,
        crackTime: genCrackTimeValue
      });
    }

    function setGeneratorMode(mode) {
      generatorMode = mode;
      const isPassphrase = mode === "passphrase";
      modeRandomBtn.classList.toggle("is-active", !isPassphrase);
      modeRandomBtn.setAttribute("aria-pressed", String(!isPassphrase));
      modePassphraseBtn.classList.toggle("is-active", isPassphrase);
      modePassphraseBtn.setAttribute("aria-pressed", String(isPassphrase));

      randomControls.hidden = isPassphrase;
      passphraseControls.hidden = !isPassphrase;
      runGenerator();
    }

    // Analyzer events
    passwordInput.addEventListener("input", updateAnalyzer);

    toggleVisBtn.addEventListener("click", () => {
      const showing = passwordInput.type === "text";
      passwordInput.type = showing ? "password" : "text";
      toggleVisBtn.setAttribute("aria-pressed", String(!showing));
      toggleVisBtn.setAttribute("aria-label", showing ? "Show password" : "Hide password");
      toggleVisLabel.textContent = showing ? "Show" : "Hide";
    });

    clearBtn.addEventListener("click", () => {
      passwordInput.value = "";
      updateAnalyzer();
      passwordInput.focus();
    });

    refreshSuggestionsBtn.addEventListener("click", () => {
      populateSuggestions();
    });

    // Generator events
    modeRandomBtn.addEventListener("click", () => setGeneratorMode("random"));
    modePassphraseBtn.addEventListener("click", () => setGeneratorMode("passphrase"));

    lengthSlider.addEventListener("input", () => {
      lengthValue.textContent = lengthSlider.value;
      runGenerator();
    });

    wordCountSlider.addEventListener("input", () => {
      wordCountValue.textContent = `${wordCountSlider.value} words`;
      runGenerator();
    });

    separatorSelect.addEventListener("change", runGenerator);
    optExcludeAmbiguous.addEventListener("change", runGenerator);

    // Ensure at least one character set stays checked
    const charsetCheckboxes = [optUpper, optLower, optNumbers, optSymbols];
    charsetCheckboxes.forEach((checkbox) => {
      checkbox.addEventListener("change", () => {
        const checkedCount = charsetCheckboxes.filter((cb) => cb.checked).length;
        if (checkedCount === 0) {
          checkbox.checked = true;
          return;
        }
        runGenerator();
      });
    });

    regenerateBtn.addEventListener("click", runGenerator);
    generateBtn.addEventListener("click", runGenerator);
    copyGeneratedBtn.addEventListener("click", () => {
      copyWithFeedback(generatedOutput.value, copyGeneratedBtn);
    });

    // Initialize both views
    updateAnalyzer();
    runGenerator();
  }

  if (typeof global.document !== "undefined") {
    if (global.document.readyState === "loading") {
      global.document.addEventListener("DOMContentLoaded", bindUI);
    } else {
      bindUI();
    }
  }

  global.CyberShieldPassword = Object.freeze({
    analyzePassword,
    generateRandomPassword,
    generatePassphrase,
    secureRandomInt
  });
})(typeof window !== "undefined" ? window : globalThis);
