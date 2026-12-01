/**
 * Cyber Shield — Tab 3 Idle Mail-Sorting Robot Scene (Upgraded & Tunable)
 *
 * Adjust `SPEED` below (> 1.0 = faster, < 1.0 = slower).
 * At `SPEED = 1.0`, a full catch-and-sort cycle takes ~1.25–1.55 seconds,
 * with 2–3 envelopes in the air simultaneously.
 *
 * Lifecycle:
 *  - Runs ONLY while Tab 3 (#panel-spam) is open, visible, and no result is shown.
 *  - Stops immediately and fades out (~380-400ms) when "Check Email" is clicked.
 *  - Fades back in and restarts when "Clear" is clicked.
 */
(function (global) {
  "use strict";

  const SPEED = 1.0;

  function initSpamIdleScene() {
    const doc = global.document;
    if (!doc) return;

    const panelSpam = doc.getElementById("panel-spam");
    const idleCard = doc.getElementById("spam-idle-scene");
    const stage = doc.getElementById("spam-scene-stage");
    const envLayer = doc.getElementById("spam-scene-envelopes");
    const fxLayer = doc.getElementById("spam-scene-fx");
    const robotWrap = doc.getElementById("spam-robot-wrap");
    const trashTarget = doc.getElementById("spam-target-trash");
    const inboxTarget = doc.getElementById("spam-target-inbox");
    const blockedCountEl = doc.getElementById("spam-scene-blocked");
    const safeCountEl = doc.getElementById("spam-scene-safe");
    const blockedChip = blockedCountEl ? blockedCountEl.closest(".spam-counter-pill") : null;
    const safeChip = safeCountEl ? safeCountEl.closest(".spam-counter-pill") : null;
    const resultCard = doc.getElementById("spam-result-card");

    if (!panelSpam || !idleCard || !stage || !envLayer || !robotWrap) return;

    const motionQuery = global.matchMedia
      ? global.matchMedia("(prefers-reduced-motion: reduce)")
      : { matches: false };

    let rafId = null;
    let isRunning = false;
    let isChecking = false;
    let fadeTimer = null;
    let spawnTimer = null;
    let blockedCount = 0;
    let safeCount = 0;
    let lastTs = 0;
    const activeEnvelopes = [];

    /**
     * Build a detailed inline SVG envelope:
     *  - Flap, subtle shadow, neon glow
     *  - RED spam: skull/danger mark
     *  - GREEN real: checkmark tick + tick ring element
     */
    function createEnvelopeElement(isSpam) {
      const ns = "http://www.w3.org/2000/svg";
      const wrap = doc.createElement("div");
      wrap.className = `spam-env ${isSpam ? "spam-env-red" : "spam-env-green"}`;

      if (!isSpam) {
        const ring = doc.createElement("span");
        ring.className = "spam-env-ring";
        wrap.appendChild(ring);
      }

      const svg = doc.createElementNS(ns, "svg");
      svg.setAttribute("viewBox", "0 0 48 34");
      svg.setAttribute("fill", "none");

      const rect = doc.createElementNS(ns, "rect");
      rect.setAttribute("x", "2");
      rect.setAttribute("y", "2");
      rect.setAttribute("width", "44");
      rect.setAttribute("height", "30");
      rect.setAttribute("rx", "5");
      rect.setAttribute("fill", isSpam ? "rgba(42, 12, 20, 0.92)" : "rgba(8, 32, 24, 0.9)");
      rect.setAttribute("stroke", isSpam ? "#ff5c6c" : "#00ff88");
      rect.setAttribute("stroke-width", "1.8");
      svg.appendChild(rect);

      // Envelope flap fold
      const flap = doc.createElementNS(ns, "path");
      flap.setAttribute("d", "M3.5 4.5L24 18.5L44.5 4.5");
      flap.setAttribute("stroke", isSpam ? "#ff8c97" : "#00e5ff");
      flap.setAttribute("stroke-width", "1.5");
      flap.setAttribute("stroke-linecap", "round");
      flap.setAttribute("stroke-linejoin", "round");
      svg.appendChild(flap);

      // Subtle inner fold lines
      const foldL = doc.createElementNS(ns, "path");
      foldL.setAttribute("d", "M4 29L16 19M44 29L32 19");
      foldL.setAttribute("stroke", isSpam ? "rgba(255,140,151,0.38)" : "rgba(0,229,255,0.35)");
      foldL.setAttribute("stroke-width", "1.2");
      foldL.setAttribute("stroke-linecap", "round");
      svg.appendChild(foldL);

      // Corner badge
      const badgeBg = doc.createElementNS(ns, "circle");
      badgeBg.setAttribute("cx", "36");
      badgeBg.setAttribute("cy", "23");
      badgeBg.setAttribute("r", "7.5");
      badgeBg.setAttribute("fill", "#060b12");
      badgeBg.setAttribute("stroke", isSpam ? "#ff5c6c" : "#00ff88");
      badgeBg.setAttribute("stroke-width", "1.5");
      svg.appendChild(badgeBg);

      if (isSpam) {
        // Stylized mini skull icon inside badge
        const skull = doc.createElementNS(ns, "circle");
        skull.setAttribute("cx", "36");
        skull.setAttribute("cy", "22");
        skull.setAttribute("r", "3.2");
        skull.setAttribute("fill", "#ff6b7a");
        svg.appendChild(skull);

        const eyeL = doc.createElementNS(ns, "circle");
        eyeL.setAttribute("cx", "34.9");
        eyeL.setAttribute("cy", "21.8");
        eyeL.setAttribute("r", "0.8");
        eyeL.setAttribute("fill", "#060b12");
        svg.appendChild(eyeL);

        const eyeR = doc.createElementNS(ns, "circle");
        eyeR.setAttribute("cx", "37.1");
        eyeR.setAttribute("cy", "21.8");
        eyeR.setAttribute("r", "0.8");
        eyeR.setAttribute("fill", "#060b12");
        svg.appendChild(eyeR);

        const jaw = doc.createElementNS(ns, "path");
        jaw.setAttribute("d", "M34.4 25.4H37.6");
        jaw.setAttribute("stroke", "#ff6b7a");
        jaw.setAttribute("stroke-width", "1.4");
        jaw.setAttribute("stroke-linecap", "round");
        svg.appendChild(jaw);
      } else {
        const mark = doc.createElementNS(ns, "path");
        mark.setAttribute("d", "M32.4 23L34.9 25.5L39.6 20.6");
        mark.setAttribute("stroke", "#00ff88");
        mark.setAttribute("stroke-width", "1.9");
        mark.setAttribute("stroke-linecap", "round");
        mark.setAttribute("stroke-linejoin", "round");
        svg.appendChild(mark);
      }

      wrap.appendChild(svg);
      return wrap;
    }

    function spawnMotionTrail(x, y) {
      if (!fxLayer) return;
      const trail = doc.createElement("div");
      trail.className = "spam-trail";
      trail.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
      fxLayer.appendChild(trail);
      global.setTimeout(() => trail.remove(), 270);
    }

    function spawnBurstAndLabel(x, y, isSpam) {
      if (!fxLayer) return;
      const count = 6;
      for (let i = 0; i < count; i += 1) {
        const spark = doc.createElement("span");
        spark.className = `spam-fx-particle ${isSpam ? "spam-fx-particle-red" : "spam-fx-particle-green"}`;
        const angle = -Math.PI + (i / (count - 1)) * Math.PI;
        const dist = 16 + Math.random() * 18;
        spark.style.left = `${x}px`;
        spark.style.top = `${y}px`;
        spark.style.setProperty("--dx", `${(Math.cos(angle) * dist).toFixed(1)}px`);
        spark.style.setProperty("--dy", `${(Math.sin(angle) * dist - 6).toFixed(1)}px`);
        fxLayer.appendChild(spark);
        global.setTimeout(() => spark.remove(), 460);
      }

      const label = doc.createElement("span");
      label.className = `spam-fx-label ${isSpam ? "spam-fx-label-red" : "spam-fx-label-green"}`;
      label.textContent = isSpam ? "BLOCKED" : "SAFE";
      label.style.left = `${x}px`;
      label.style.top = `${y - 16}px`;
      fxLayer.appendChild(label);
      global.setTimeout(() => label.remove(), 720);
    }

    function pulseChip(chipEl) {
      if (!chipEl) return;
      chipEl.classList.remove("is-pulsing");
      void chipEl.offsetWidth;
      chipEl.classList.add("is-pulsing");
    }

    function clearRobotState() {
      robotWrap.classList.remove(
        "is-anticipating",
        "is-catching",
        "is-throwing-spam",
        "is-placing-safe",
        "is-happy",
        "is-alert",
        "is-scanning-green"
      );
    }

    function clearSceneDom() {
      activeEnvelopes.length = 0;
      envLayer.innerHTML = "";
      if (fxLayer) fxLayer.innerHTML = "";
      clearRobotState();
      if (trashTarget) trashTarget.classList.remove("is-hit");
      if (inboxTarget) inboxTarget.classList.remove("is-hit");
    }

    function renderStaticScene() {
      clearSceneDom();
      const w = stage.clientWidth || 360;
      const h = stage.clientHeight || 280;

      const spamEnv = createEnvelopeElement(true);
      spamEnv.style.transform = `translate3d(${Math.round(w * 0.22)}px, ${Math.round(h * 0.56)}px, 0) rotate(-14deg)`;
      envLayer.appendChild(spamEnv);

      const safeEnv = createEnvelopeElement(false);
      safeEnv.classList.add("is-tick-ring");
      safeEnv.style.transform = `translate3d(${Math.round(w * 0.68)}px, ${Math.round(h * 0.56)}px, 0) rotate(8deg)`;
      envLayer.appendChild(safeEnv);
    }

    function scheduleNextSpawn() {
      if (!isRunning) return;
      if (spawnTimer) global.clearTimeout(spawnTimer);
      const baseDelay = (460 + Math.random() * 240) / SPEED;
      spawnTimer = global.setTimeout(() => {
        if (!isRunning) return;
        if (activeEnvelopes.length < 3) {
          spawnEnvelope();
        }
        scheduleNextSpawn();
      }, baseDelay);
    }

    function spawnEnvelope() {
      const w = stage.clientWidth || 360;
      const isSpam = Math.random() < 0.52;
      const el = createEnvelopeElement(isSpam);
      envLayer.appendChild(el);

      const startX = Math.max(24, Math.min(w - 72, w * (0.25 + Math.random() * 0.5)));
      activeEnvelopes.push({
        el,
        isSpam,
        phase: "falling",
        t: 0,
        trailTimer: 0,
        startX,
        x: startX,
        y: -36,
        swayAmp: 8 + Math.random() * 10,
        swayFreq: 3.4 * SPEED,
        swayPhase: Math.random() * Math.PI * 2,
        rot: (Math.random() - 0.5) * 16,
        fallSpeed: (205 + Math.random() * 45) * SPEED,
        fromX: 0,
        fromY: 0,
        targetX: 0,
        targetY: 0
      });
    }

    function tick(nowMs) {
      if (!isRunning) return;
      if (!lastTs) lastTs = nowMs;
      const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastTs) / 1000));
      lastTs = nowMs;

      const w = stage.clientWidth || 360;
      const h = stage.clientHeight || 300;
      const robotX = w * 0.5 - 24;
      const robotCatchY = h * 0.36;

      let anyAnticipating = false;

      for (let i = activeEnvelopes.length - 1; i >= 0; i -= 1) {
        const env = activeEnvelopes[i];

        if (env.phase === "falling") {
          env.t += dt;
          env.y += env.fallSpeed * dt;
          const pull = Math.max(0, Math.min(1, env.y / Math.max(1, robotCatchY)));
          const sway = Math.sin(env.t * env.swayFreq + env.swayPhase) * env.swayAmp * (1 - pull * 0.65);
          env.x = env.startX + (robotX - env.startX) * (pull * 0.88) + sway;
          const rot = env.rot * (1 - pull * 0.65) + sway * 0.4;
          env.el.style.transform = `translate3d(${env.x.toFixed(1)}px, ${env.y.toFixed(1)}px, 0) rotate(${rot.toFixed(1)}deg)`;

          if (pull > 0.55) {
            anyAnticipating = true;
          }

          if (env.y >= robotCatchY) {
            env.phase = "caught";
            env.t = 0;
            env.fromX = env.x;
            env.fromY = env.y;
            robotWrap.classList.remove("is-anticipating");
            robotWrap.classList.add("is-catching");
            if (env.isSpam) {
              robotWrap.classList.add("is-alert");
              robotWrap.classList.remove("is-happy", "is-scanning-green");
            } else {
              robotWrap.classList.add("is-happy", "is-scanning-green");
              robotWrap.classList.remove("is-alert");
              env.el.classList.add("is-tick-ring");
            }
          }
        } else if (env.phase === "caught") {
          env.t += dt;
          const holdTime = 0.14 / SPEED;
          if (env.t >= holdTime) {
            env.phase = "sorting";
            env.t = 0;
            env.trailTimer = 0;
            env.fromX = env.x;
            env.fromY = env.y;
            robotWrap.classList.remove("is-catching", "is-scanning-green");
            if (env.isSpam) {
              env.targetX = 24;
              env.targetY = h - 54;
              robotWrap.classList.add("is-throwing-spam");
            } else {
              env.targetX = w - 72;
              env.targetY = h - 52;
              robotWrap.classList.add("is-placing-safe");
            }
          }
        } else if (env.phase === "sorting") {
          const sortDuration = (env.isSpam ? 0.42 : 0.46) / SPEED;
          env.t += dt / sortDuration;
          const p = Math.min(1, env.t);
          const ease = 1 - Math.pow(1 - p, 2);

          env.x = env.fromX + (env.targetX - env.fromX) * ease;
          const arcLift = env.isSpam ? Math.sin(p * Math.PI) * 68 : Math.sin(p * Math.PI) * 28;
          env.y = env.fromY + (env.targetY - env.fromY) * ease - arcLift;
          const rot = env.isSpam ? -p * 420 : (1 - p) * 6;
          const scale = p > 0.72 ? 1 - ((p - 0.72) / 0.28) * 0.42 : 1;
          const opacity = p > 0.82 ? 1 - (p - 0.82) / 0.18 : 1;

          env.el.style.opacity = opacity.toFixed(2);
          env.el.style.transform = `translate3d(${env.x.toFixed(1)}px, ${env.y.toFixed(1)}px, 0) rotate(${rot.toFixed(1)}deg) scale(${scale.toFixed(2)})`;

          if (env.isSpam) {
            env.trailTimer += dt;
            if (env.trailTimer >= 0.055 / SPEED && p < 0.88) {
              env.trailTimer = 0;
              spawnMotionTrail(env.x, env.y);
            }
          }

          if (p >= 1) {
            env.el.remove();
            activeEnvelopes.splice(i, 1);
            robotWrap.classList.remove("is-throwing-spam", "is-placing-safe", "is-happy", "is-alert");

            if (env.isSpam) {
              blockedCount += 1;
              if (blockedCountEl) blockedCountEl.textContent = String(blockedCount);
              pulseChip(blockedChip);
              spawnBurstAndLabel(42, h - 56, true);
              if (trashTarget) {
                trashTarget.classList.remove("is-hit");
                void trashTarget.offsetWidth;
                trashTarget.classList.add("is-hit");
              }
            } else {
              safeCount += 1;
              if (safeCountEl) safeCountEl.textContent = String(safeCount);
              pulseChip(safeChip);
              spawnBurstAndLabel(w - 42, h - 56, false);
              if (inboxTarget) {
                inboxTarget.classList.remove("is-hit");
                void inboxTarget.offsetWidth;
                inboxTarget.classList.add("is-hit");
              }
            }
          }
        }
      }

      if (anyAnticipating && !robotWrap.classList.contains("is-catching")) {
        robotWrap.classList.add("is-anticipating");
      } else {
        robotWrap.classList.remove("is-anticipating");
      }

      rafId = global.requestAnimationFrame(tick);
    }

    function canRun() {
      return !panelSpam.hidden && !doc.hidden && !isChecking && resultCard.hidden;
    }

    function start() {
      if (!canRun()) return;
      if (fadeTimer) {
        global.clearTimeout(fadeTimer);
        fadeTimer = null;
      }
      idleCard.hidden = false;
      idleCard.classList.remove("is-fading-out");

      if (motionQuery.matches) {
        stopLoopOnly();
        renderStaticScene();
        return;
      }

      if (isRunning) return;
      isRunning = true;
      lastTs = 0;
      // Seed 2 envelopes right away for lively immediate rhythm
      if (activeEnvelopes.length === 0) {
        spawnEnvelope();
        global.setTimeout(() => {
          if (isRunning && activeEnvelopes.length < 2) {
            spawnEnvelope();
          }
        }, 280 / SPEED);
      }
      scheduleNextSpawn();
      rafId = global.requestAnimationFrame(tick);
    }

    function stopLoopOnly() {
      isRunning = false;
      if (rafId !== null) {
        global.cancelAnimationFrame(rafId);
        rafId = null;
      }
      if (spawnTimer) {
        global.clearTimeout(spawnTimer);
        spawnTimer = null;
      }
    }

    function stopAndFadeOut() {
      isChecking = true;
      stopLoopOnly();
      clearSceneDom();
      if (idleCard.hidden) return;
      idleCard.classList.add("is-fading-out");
      if (fadeTimer) global.clearTimeout(fadeTimer);
      fadeTimer = global.setTimeout(() => {
        idleCard.hidden = true;
        fadeTimer = null;
      }, 380);
    }

    function resumeFromClear() {
      isChecking = false;
      start();
    }

    function syncVisibility() {
      if (canRun()) {
        start();
      } else {
        stopLoopOnly();
      }
    }

    const observer = new MutationObserver(syncVisibility);
    observer.observe(panelSpam, { attributes: true, attributeFilter: ["hidden"] });

    doc.addEventListener("visibilitychange", syncVisibility);
    global.addEventListener("cybershield:entered", syncVisibility);

    if (typeof motionQuery.addEventListener === "function") {
      motionQuery.addEventListener("change", () => {
        if (motionQuery.matches) {
          stopLoopOnly();
          if (canRun()) renderStaticScene();
        } else {
          clearSceneDom();
          syncVisibility();
        }
      });
    }

    global.CyberShieldSpamScene = Object.freeze({
      start: resumeFromClear,
      stopForCheck: stopAndFadeOut,
      restoreOnError: resumeFromClear
    });

    syncVisibility();
  }

  if (typeof global.document !== "undefined") {
    if (global.document.readyState === "loading") {
      global.document.addEventListener("DOMContentLoaded", initSpamIdleScene);
    } else {
      initSpamIdleScene();
    }
  }
})(typeof window !== "undefined" ? window : globalThis);
