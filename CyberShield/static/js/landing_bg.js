/**
 * Cyber Shield — Cinematic Horizon Grid & Rising Sparks Landing Background
 *
 * Replaces the old 3D globe with a subtle, low-contrast cyber horizon:
 *  - Perspective neon green/cyan grid floor moving gently toward the viewer
 *  - Glowing horizon haze
 *  - Slowly rising soft glowing data sparks with mouse parallax (auto-drift on touch)
 *  - Faint slow diagonal light streaks
 *
 * Performance & Accessibility:
 *  - Lightweight 2D canvas, pauses on `document.hidden` and when intro closes
 *  - Reduces particle/streak counts on small screens (< 640px)
 *  - Draws a calm static frame under `prefers-reduced-motion: reduce`
 */
(function (global) {
  "use strict";

  function initLandingBackground() {
    const doc = global.document;
    if (!doc) return;

    const canvas = doc.getElementById("landing-bg-canvas");
    const overlay = doc.getElementById("intro-overlay");
    if (!canvas || !overlay || typeof canvas.getContext !== "function") return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const motionQuery = global.matchMedia
      ? global.matchMedia("(prefers-reduced-motion: reduce)")
      : { matches: false };

    const isTouch = "ontouchstart" in global || (global.navigator && global.navigator.maxTouchPoints > 0);

    let width = 0;
    let height = 0;
    let dpr = 1;
    let sparks = [];
    let streaks = [];
    let gridOffset = 0;
    let rafId = null;
    let isRunning = false;

    const pointer = { x: 0, y: 0, active: false };
    const smoothParallax = { x: 0, y: 0 };

    function createSceneElements() {
      const isMobile = width < 640;
      const sparkCount = isMobile ? 22 : 44;
      const streakCount = isMobile ? 2 : 4;

      sparks = [];
      for (let i = 0; i < sparkCount; i += 1) {
        sparks.push({
          x: Math.random() * width,
          y: Math.random() * height,
          vy: 0.24 + Math.random() * 0.45,
          drift: (Math.random() - 0.5) * 0.16,
          radius: 1 + Math.random() * 1.8,
          alpha: 0.16 + Math.random() * 0.34,
          cyan: i % 2 === 0,
          depth: 0.4 + Math.random() * 0.8
        });
      }

      streaks = [];
      for (let i = 0; i < streakCount; i += 1) {
        streaks.push({
          x: Math.random() * width,
          y: Math.random() * (height * 0.52),
          len: 90 + Math.random() * 130,
          speed: 0.45 + Math.random() * 0.4,
          alpha: 0.04 + Math.random() * 0.05,
          cyan: i % 2 === 0
        });
      }
    }

    function resize() {
      width = global.innerWidth || 1024;
      height = global.innerHeight || 768;
      dpr = Math.min(global.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      createSceneElements();
      drawFrame(false, 0);
    }

    function drawFrame(stepMotion, timeSec) {
      ctx.clearRect(0, 0, width, height);

      // Update gentle parallax (auto-drift on touch screens)
      if (stepMotion) {
        const targetX = !isTouch && pointer.active
          ? pointer.x * 26
          : Math.sin(timeSec * 0.4) * 18;
        const targetY = !isTouch && pointer.active
          ? pointer.y * 12
          : Math.cos(timeSec * 0.3) * 7;
        smoothParallax.x += (targetX - smoothParallax.x) * 0.05;
        smoothParallax.y += (targetY - smoothParallax.y) * 0.05;
        gridOffset = (gridOffset + 0.012) % 1;
      }

      const horizonY = height * 0.54 + smoothParallax.y * 0.6;
      const vanishX = width * 0.5 + smoothParallax.x;

      // 1. Subtle glowing horizon band
      const horizonGrad = ctx.createLinearGradient(0, horizonY - 90, 0, horizonY + 80);
      horizonGrad.addColorStop(0, "rgba(0, 229, 255, 0)");
      horizonGrad.addColorStop(0.52, "rgba(0, 229, 255, 0.11)");
      horizonGrad.addColorStop(0.6, "rgba(0, 255, 136, 0.07)");
      horizonGrad.addColorStop(1, "rgba(0, 255, 136, 0)");
      ctx.fillStyle = horizonGrad;
      ctx.fillRect(0, horizonY - 90, width, 170);

      // Faint horizon line
      ctx.beginPath();
      ctx.moveTo(0, horizonY);
      ctx.lineTo(width, horizonY);
      ctx.strokeStyle = "rgba(0, 229, 255, 0.16)";
      ctx.lineWidth = 1;
      ctx.stroke();

      // 2. Perspective grid floor below horizon, slowly moving toward viewer
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, horizonY, width, height - horizonY);
      ctx.clip();

      const floorHeight = height - horizonY;
      const colSpread = width * 1.45;
      const colCount = width < 640 ? 14 : 22;

      // Vertical perspective spokes
      for (let i = -colCount; i <= colCount; i += 1) {
        const bottomX = vanishX + (i / colCount) * colSpread;
        ctx.beginPath();
        ctx.moveTo(vanishX + (i / colCount) * (width * 0.06), horizonY);
        ctx.lineTo(bottomX, height);
        ctx.strokeStyle = i % 2 === 0
          ? "rgba(0, 229, 255, 0.10)"
          : "rgba(0, 255, 136, 0.07)";
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      // Horizontal perspective rows accelerating toward bottom edge
      const rowCount = 14;
      for (let r = 0; r < rowCount; r += 1) {
        const t = (r + gridOffset) / rowCount;
        const easedY = horizonY + Math.pow(t, 2.35) * floorHeight;
        const alpha = Math.min(0.2, t * 0.22);
        ctx.beginPath();
        ctx.moveTo(0, easedY);
        ctx.lineTo(width, easedY);
        ctx.strokeStyle = `rgba(0, 229, 255, ${alpha.toFixed(3)})`;
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.restore();

      // 3. Faint slow light streaks in upper sky
      for (let i = 0; i < streaks.length; i += 1) {
        const s = streaks[i];
        if (stepMotion) {
          s.x += s.speed;
          if (s.x - s.len > width) {
            s.x = -s.len;
            s.y = Math.random() * (horizonY * 0.85);
          }
        }
        const streakGrad = ctx.createLinearGradient(s.x - s.len, s.y, s.x, s.y);
        const rgb = s.cyan ? "0, 229, 255" : "0, 255, 136";
        streakGrad.addColorStop(0, `rgba(${rgb}, 0)`);
        streakGrad.addColorStop(1, `rgba(${rgb}, ${s.alpha.toFixed(3)})`);
        ctx.beginPath();
        ctx.moveTo(s.x - s.len, s.y);
        ctx.lineTo(s.x, s.y);
        ctx.strokeStyle = streakGrad;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }

      // 4. Soft glowing rising data sparks
      for (let i = 0; i < sparks.length; i += 1) {
        const sp = sparks[i];
        if (stepMotion) {
          sp.y -= sp.vy;
          sp.x += sp.drift;
          if (sp.y < -10) {
            sp.y = height + 8;
            sp.x = Math.random() * width;
          }
          if (sp.x < -10) sp.x = width + 8;
          if (sp.x > width + 10) sp.x = -8;
        }

        const drawX = sp.x + smoothParallax.x * 0.35 * sp.depth;
        const drawY = sp.y + smoothParallax.y * 0.35 * sp.depth;
        const rgb = sp.cyan ? "0, 229, 255" : "0, 255, 136";

        ctx.beginPath();
        ctx.arc(drawX, drawY, sp.radius, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${rgb}, ${sp.alpha.toFixed(2)})`;
        ctx.fill();
      }
    }

    function loop(nowMs) {
      if (!isRunning) return;
      drawFrame(true, (nowMs || 0) * 0.001);
      rafId = global.requestAnimationFrame(loop);
    }

    function start() {
      if (overlay.hidden) return;
      if (motionQuery.matches || doc.hidden) {
        drawFrame(false, 0);
        return;
      }
      if (isRunning) return;
      isRunning = true;
      rafId = global.requestAnimationFrame(loop);
    }

    function stop() {
      isRunning = false;
      if (rafId !== null) {
        global.cancelAnimationFrame(rafId);
        rafId = null;
      }
    }

    global.addEventListener("mousemove", (evt) => {
      const w = global.innerWidth || 1;
      const h = global.innerHeight || 1;
      pointer.x = (evt.clientX / w) * 2 - 1;
      pointer.y = (evt.clientY / h) * 2 - 1;
      pointer.active = true;
    }, { passive: true });

    global.addEventListener("resize", resize, { passive: true });

    doc.addEventListener("visibilitychange", () => {
      if (doc.hidden) stop();
      else if (!overlay.hidden) start();
    });

    if (typeof motionQuery.addEventListener === "function") {
      motionQuery.addEventListener("change", () => {
        if (motionQuery.matches) {
          stop();
          drawFrame(false, 0);
        } else if (!overlay.hidden) {
          start();
        }
      });
    }

    global.CyberShieldLandingBG = Object.freeze({ start, stop });
    resize();
    start();
  }

  if (typeof global.document !== "undefined") {
    if (global.document.readyState === "loading") {
      global.document.addEventListener("DOMContentLoaded", initLandingBackground);
    } else {
      initLandingBackground();
    }
  }
})(typeof window !== "undefined" ? window : globalThis);
