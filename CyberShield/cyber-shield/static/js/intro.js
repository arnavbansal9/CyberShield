/**
 * Cyber Shield — Cinematic Intro Overlay Controller
 *
 * Plays on EVERY page load (no Skip link, no sessionStorage skip).
 * Orchestrates:
 *  - Transparent Cyber Shield logo entrance + orbiting ring + pulsing neon glow
 *  - Letter-by-letter "CYBER SHIELD" reveal + short glitch + steady neon glow
 *  - Typed tagline ("Your Digital Security Toolkit")
 *  - Boot sequence with progress bar ("All systems secure ✓")
 *  - Staggered feature chips + pulsing "Enter Cyber Shield" button (sole entry)
 */
(function (global) {
  "use strict";

  const TITLE_TEXT = "CYBER SHIELD";
  const TAGLINE_TEXT = "Your Digital Security Toolkit";

  const BOOT_STEPS = [
    { text: "Initializing password module…", pct: 32, delay: 450 },
    { text: "Initializing file integrity module…", pct: 68, delay: 1050 },
    { text: "Initializing spam filter…", pct: 92, delay: 1650 },
    { text: "All systems secure ✓", pct: 100, delay: 2200, done: true }
  ];

  function initIntro() {
    const doc = global.document;
    if (!doc) return;

    const overlay = doc.getElementById("intro-overlay");
    if (!overlay) return;

    const logoStage = doc.getElementById("intro-logo-stage");
    const titleEl = doc.getElementById("intro-title");
    const taglineEl = doc.getElementById("intro-tagline-text");
    const bootLine = doc.getElementById("intro-boot-line");
    const bootFill = doc.getElementById("intro-boot-fill");
    const bootBar = doc.getElementById("intro-boot-bar");
    const chips = Array.from(doc.querySelectorAll(".intro-chip"));
    const enterBtn = doc.getElementById("intro-enter-btn");
    const replayBtn = doc.getElementById("replay-intro-btn");

    const timers = [];
    const prefersReduced = Boolean(
      global.matchMedia && global.matchMedia("(prefers-reduced-motion: reduce)").matches
    );

    function clearTimers() {
      while (timers.length > 0) {
        global.clearTimeout(timers.pop());
      }
    }

    function schedule(fn, ms) {
      const id = global.setTimeout(fn, ms);
      timers.push(id);
      return id;
    }

    function buildTitleLetters(immediate) {
      titleEl.innerHTML = "";
      titleEl.classList.remove("is-glitching", "is-steady");

      for (let i = 0; i < TITLE_TEXT.length; i += 1) {
        const ch = TITLE_TEXT[i];
        const span = doc.createElement("span");
        if (ch === " ") {
          span.className = "intro-letter intro-letter-space";
          span.innerHTML = "&nbsp;";
        } else {
          span.className = "intro-letter";
          span.textContent = ch;
        }
        span.style.animationDelay = immediate ? "0ms" : `${i * 55 + 220}ms`;
        titleEl.appendChild(span);
      }

      if (!immediate) {
        const revealFinish = TITLE_TEXT.length * 55 + 320;
        schedule(() => titleEl.classList.add("is-glitching"), revealFinish);
        schedule(() => {
          titleEl.classList.remove("is-glitching");
          titleEl.classList.add("is-steady");
        }, revealFinish + 430);
      }
    }

    function runSequence() {
      clearTimers();
      overlay.classList.remove("is-exiting");
      overlay.hidden = false;
      doc.body.classList.add("is-intro-active");

      if (global.CyberShieldLandingBG && typeof global.CyberShieldLandingBG.start === "function") {
        global.CyberShieldLandingBG.start();
      }
      if (global.CyberShieldLandingGlobe && typeof global.CyberShieldLandingGlobe.start === "function") {
        global.CyberShieldLandingGlobe.start();
      }

      if (logoStage) {
        logoStage.classList.remove("is-animated");
        void logoStage.offsetWidth;
        logoStage.classList.add("is-animated");
      }

      if (prefersReduced) {
        buildTitleLetters(true);
        taglineEl.textContent = TAGLINE_TEXT;
        bootLine.textContent = "All systems secure ✓";
        bootLine.classList.add("is-complete");
        bootFill.style.width = "100%";
        if (bootBar) bootBar.setAttribute("aria-valuenow", "100");
        chips.forEach((chip) => chip.classList.add("is-visible"));
        return;
      }

      buildTitleLetters(false);
      taglineEl.textContent = "";
      bootLine.textContent = "Booting Cyber Shield core…";
      bootLine.classList.remove("is-complete");
      bootFill.style.width = "8%";
      if (bootBar) bootBar.setAttribute("aria-valuenow", "8");
      chips.forEach((chip) => chip.classList.remove("is-visible"));

      // Typed tagline
      const typeStart = 720;
      for (let i = 0; i <= TAGLINE_TEXT.length; i += 1) {
        schedule(() => {
          taglineEl.textContent = TAGLINE_TEXT.slice(0, i);
        }, typeStart + i * 32);
      }

      // Boot sequence steps
      BOOT_STEPS.forEach((step) => {
        schedule(() => {
          bootLine.textContent = step.text;
          bootLine.classList.toggle("is-complete", Boolean(step.done));
          bootFill.style.width = `${step.pct}%`;
          if (bootBar) bootBar.setAttribute("aria-valuenow", String(step.pct));
        }, step.delay);
      });

      // Staggered feature chips
      chips.forEach((chip, idx) => {
        schedule(() => {
          chip.classList.add("is-visible");
        }, 1250 + idx * 220);
      });
    }

    function enterDashboard() {
      clearTimers();

      const finish = () => {
        overlay.hidden = true;
        overlay.classList.remove("is-exiting");
        doc.body.classList.remove("is-intro-active");
        if (global.CyberShieldLandingBG && typeof global.CyberShieldLandingBG.stop === "function") {
          global.CyberShieldLandingBG.stop();
        }
        if (global.CyberShieldLandingGlobe && typeof global.CyberShieldLandingGlobe.stop === "function") {
          global.CyberShieldLandingGlobe.stop();
        }
        global.dispatchEvent(new CustomEvent("cybershield:entered"));
      };

      if (prefersReduced) {
        finish();
        return;
      }

      overlay.classList.add("is-exiting");
      schedule(finish, 520);
    }

    enterBtn.addEventListener("click", enterDashboard);

    if (replayBtn) {
      replayBtn.addEventListener("click", () => {
        runSequence();
        enterBtn.focus();
      });
    }

    // Play the cinematic landing screen on every load
    runSequence();
  }

  if (typeof global.document !== "undefined") {
    if (global.document.readyState === "loading") {
      global.document.addEventListener("DOMContentLoaded", initIntro);
    } else {
      initIntro();
    }
  }
})(typeof window !== "undefined" ? window : globalThis);
