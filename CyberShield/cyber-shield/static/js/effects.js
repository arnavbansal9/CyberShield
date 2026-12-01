/**
 * Cyber Shield — Global UI Effects (Sticky Header Shrink, Button Ripples & Toasts)
 *
 * Security notes:
 *  - Purely visual UI helpers; stores nothing and makes zero network calls.
 *  - Respects `prefers-reduced-motion: reduce`.
 */
(function (global) {
  "use strict";

  function prefersReducedMotion() {
    return Boolean(
      global.matchMedia && global.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
  }

  /**
   * Display a brief slide-in toast notification (e.g. "Copied!").
   * @param {string} message
   */
  function showToast(message) {
    const doc = global.document;
    if (!doc || !message) return;

    const container = doc.getElementById("toast-container");
    if (!container) return;

    const toast = doc.createElement("div");
    toast.className = "cyber-toast";
    toast.setAttribute("role", "status");
    toast.textContent = message;
    container.appendChild(toast);

    global.setTimeout(() => {
      if (toast.parentNode === container) {
        container.removeChild(toast);
      }
    }, 2300);
  }

  function initEffects() {
    const doc = global.document;
    if (!doc) return;

    // 1. Sticky shrinking header on scroll
    const header = doc.querySelector(".site-header");
    if (header) {
      let ticking = false;
      const onScroll = () => {
        if (ticking) return;
        ticking = true;
        global.requestAnimationFrame(() => {
          header.classList.toggle("is-scrolled", global.scrollY > 32);
          ticking = false;
        });
      };
      global.addEventListener("scroll", onScroll, { passive: true });
      onScroll();
    }

    // 2. Delegated button click ripple effect
    doc.addEventListener("pointerdown", (evt) => {
      if (prefersReducedMotion()) return;
      const btn = evt.target && evt.target.closest
        ? evt.target.closest(".cyber-btn, .icon-btn, .mode-btn")
        : null;
      if (!btn || btn.disabled) return;

      const rect = btn.getBoundingClientRect();
      const size = Math.max(rect.width, rect.height);
      const ripple = doc.createElement("span");
      ripple.className = "btn-ripple";
      ripple.style.width = `${size}px`;
      ripple.style.height = `${size}px`;
      ripple.style.left = `${evt.clientX - rect.left - size / 2}px`;
      ripple.style.top = `${evt.clientY - rect.top - size / 2}px`;

      btn.appendChild(ripple);
      ripple.addEventListener("animationend", () => ripple.remove(), { once: true });
      global.setTimeout(() => {
        if (ripple.parentNode) ripple.remove();
      }, 600);
    });
  }

  if (typeof global.document !== "undefined") {
    if (global.document.readyState === "loading") {
      global.document.addEventListener("DOMContentLoaded", initEffects);
    } else {
      initEffects();
    }
  }

  global.CyberShieldUI = Object.freeze({
    showToast
  });
})(typeof window !== "undefined" ? window : globalThis);
