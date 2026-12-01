/**
 * Cyber Shield — Application Shell, Animated Pill Tabs & URL Hash Router
 *
 * Handles:
 *  - Reload-free tab switching with directional 200ms slide/fade transitions
 *  - Glowing sliding indicator under the active pill tab
 *  - Staggered card entrance animations
 *  - URL hash synchronization (#password-tools, #file-integrity, #spam-filter)
 *  - WAI-ARIA keyboard navigation (ArrowLeft/Right/Home/End)
 */
(function (global) {
  "use strict";

  const tabButtons = Array.from(document.querySelectorAll('.tab-list > [role="tab"]'));
  const tabPanels = Array.from(document.querySelectorAll('.main-content > [role="tabpanel"]'));
  const tabIndicator = document.getElementById("tab-indicator");

  if (tabButtons.length === 0 || tabPanels.length === 0) {
    return;
  }

  let activeIndex = 0;
  let transitionTimer = null;

  function prefersReducedMotion() {
    return Boolean(
      global.matchMedia && global.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
  }

  /**
   * Position the sliding glow pill indicator over the active tab button.
   * @param {HTMLElement} targetTab
   */
  function moveIndicator(targetTab) {
    if (!tabIndicator || !targetTab) return;
    const width = targetTab.offsetWidth;
    const left = targetTab.offsetLeft;
    if (width <= 0) {
      tabIndicator.style.opacity = "0";
      return;
    }
    tabIndicator.style.opacity = "1";
    tabIndicator.style.width = `${width}px`;
    tabIndicator.style.transform = `translate3d(${left}px, 0, 0)`;
  }

  /**
   * Trigger staggered entrance for cards inside `panel`.
   * @param {HTMLElement} panel
   */
  function triggerCardStagger(panel) {
    if (!panel || prefersReducedMotion()) return;
    panel.classList.remove("is-staggering");
    void panel.offsetWidth;
    panel.classList.add("is-staggering");
  }

  /**
   * Activate a tab by its `data-tab` slug or fallback to the first tab.
   * @param {string} tabSlug
   * @param {{ updateHash?: boolean, focusTab?: boolean, animate?: boolean }} options
   */
  function activateTab(tabSlug, options) {
    const opts = Object.assign(
      { updateHash: true, focusTab: false, animate: true },
      options
    );
    const nextIdx = Math.max(
      0,
      tabButtons.findIndex((btn) => btn.dataset.tab === tabSlug)
    );
    const targetTab = tabButtons[nextIdx] || tabButtons[0];
    const targetPanelId = targetTab.getAttribute("aria-controls");
    const nextPanel = tabPanels.find((p) => p.id === targetPanelId) || tabPanels[0];
    const currentPanel = tabPanels.find((p) => !p.hidden);

    tabButtons.forEach((btn) => {
      const isSelected = btn === targetTab;
      btn.classList.toggle("is-active", isSelected);
      btn.setAttribute("aria-selected", String(isSelected));
      btn.setAttribute("tabindex", isSelected ? "0" : "-1");
    });

    moveIndicator(targetTab);

    if (opts.updateHash) {
      const desiredHash = `#${targetTab.dataset.tab}`;
      if (global.location.hash !== desiredHash) {
        global.history.replaceState(null, "", desiredHash);
      }
    }

    if (opts.focusTab) {
      targetTab.focus();
    }

    if (transitionTimer !== null) {
      global.clearTimeout(transitionTimer);
      transitionTimer = null;
    }

    // Clean any residual animation classes
    tabPanels.forEach((p) => {
      p.classList.remove(
        "is-leaving-left",
        "is-leaving-right",
        "is-entering-from-right",
        "is-entering-from-left"
      );
    });

    if (!opts.animate || prefersReducedMotion() || !currentPanel || currentPanel === nextPanel) {
      tabPanels.forEach((panel) => {
        const isMatch = panel === nextPanel;
        panel.classList.toggle("is-active", isMatch);
        panel.hidden = !isMatch;
      });
      activeIndex = nextIdx;
      triggerCardStagger(nextPanel);
      return;
    }

    const movingForward = nextIdx > activeIndex;
    activeIndex = nextIdx;

    currentPanel.classList.add(movingForward ? "is-leaving-left" : "is-leaving-right");

    transitionTimer = global.setTimeout(() => {
      currentPanel.classList.remove("is-leaving-left", "is-leaving-right", "is-active");
      currentPanel.hidden = true;

      nextPanel.hidden = false;
      nextPanel.classList.add(
        "is-active",
        movingForward ? "is-entering-from-right" : "is-entering-from-left"
      );
      triggerCardStagger(nextPanel);
      transitionTimer = null;
    }, 185);
  }

  /**
   * Resolve initial tab from window.location.hash.
   */
  function syncFromHash(animate) {
    const slug = global.location.hash.replace(/^#/, "").trim();
    activateTab(slug, { updateHash: false, focusTab: false, animate: Boolean(animate) });
  }

  tabButtons.forEach((btn, index) => {
    btn.addEventListener("click", () => {
      activateTab(btn.dataset.tab, { updateHash: true, focusTab: false, animate: true });
    });

    btn.addEventListener("keydown", (event) => {
      let nextIndex = null;
      if (event.key === "ArrowRight") {
        nextIndex = (index + 1) % tabButtons.length;
      } else if (event.key === "ArrowLeft") {
        nextIndex = (index - 1 + tabButtons.length) % tabButtons.length;
      } else if (event.key === "Home") {
        nextIndex = 0;
      } else if (event.key === "End") {
        nextIndex = tabButtons.length - 1;
      }

      if (nextIndex !== null) {
        event.preventDefault();
        const nextTab = tabButtons[nextIndex];
        activateTab(nextTab.dataset.tab, { updateHash: true, focusTab: true, animate: true });
      }
    });
  });

  global.addEventListener("hashchange", () => syncFromHash(true));
  global.addEventListener("resize", () => {
    const activeTab = tabButtons.find((b) => b.classList.contains("is-active")) || tabButtons[0];
    moveIndicator(activeTab);
  }, { passive: true });

  // Re-measure indicator & stagger cards when intro finishes
  global.addEventListener("cybershield:entered", () => {
    const activeTab = tabButtons.find((b) => b.classList.contains("is-active")) || tabButtons[0];
    moveIndicator(activeTab);
    const activePanel = tabPanels.find((p) => !p.hidden);
    triggerCardStagger(activePanel);
  });

  syncFromHash(false);
})(typeof window !== "undefined" ? window : globalThis);
