/**
 * Cyber Shield — Lightweight Particle Network Canvas Background
 *
 * Performance & Accessibility:
 *  - Uses requestAnimationFrame and devicePixelRatio scaling.
 *  - Reduces particle density on narrow viewports (< 640px).
 *  - Pauses automatically when the browser tab is hidden (`visibilitychange`).
 *  - Disables animation when `prefers-reduced-motion: reduce` is enabled.
 */
(function (global) {
  "use strict";

  function initCyberBackground() {
    const doc = global.document;
    if (!doc) return;

    const canvas = doc.getElementById("cyber-bg-canvas");
    if (!canvas || typeof canvas.getContext !== "function") return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const motionQuery = global.matchMedia
      ? global.matchMedia("(prefers-reduced-motion: reduce)")
      : { matches: false };

    let width = 0;
    let height = 0;
    let dpr = 1;
    let particles = [];
    let rafId = null;
    let isRunning = false;
    const mouse = { x: -9999, y: -9999, active: false };

    function desiredParticleCount() {
      if (width < 640) return 24;
      if (width < 1024) return 42;
      return 62;
    }

    function createParticles() {
      const count = desiredParticleCount();
      particles = [];
      for (let i = 0; i < count; i += 1) {
        particles.push({
          x: Math.random() * width,
          y: Math.random() * height,
          vx: (Math.random() - 0.5) * 0.42,
          vy: (Math.random() - 0.5) * 0.42,
          radius: 1.3 + Math.random() * 1.6,
          cyan: i % 3 === 0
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
      createParticles();
      drawFrame(false);
    }

    function drawFrame(stepPositions) {
      ctx.clearRect(0, 0, width, height);
      const maxLinkDist = width < 640 ? 95 : 135;
      const mouseRadius = 150;

      for (let i = 0; i < particles.length; i += 1) {
        const p = particles[i];
        if (stepPositions) {
          p.x += p.vx;
          p.y += p.vy;

          if (p.x < 0 || p.x > width) p.vx *= -1;
          if (p.y < 0 || p.y > height) p.vy *= -1;
          p.x = Math.max(0, Math.min(width, p.x));
          p.y = Math.max(0, Math.min(height, p.y));

          // Gentle mouse repulsion/reaction
          if (mouse.active) {
            const dx = p.x - mouse.x;
            const dy = p.y - mouse.y;
            const distSq = dx * dx + dy * dy;
            if (distSq > 1 && distSq < mouseRadius * mouseRadius) {
              const dist = Math.sqrt(distSq);
              const force = (1 - dist / mouseRadius) * 0.45;
              p.x += (dx / dist) * force;
              p.y += (dy / dist) * force;
            }
          }
        }

        // Draw particle dot
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
        ctx.fillStyle = p.cyan ? "rgba(0, 229, 255, 0.72)" : "rgba(0, 255, 136, 0.68)";
        ctx.fill();

        // Connect nearby particles
        for (let j = i + 1; j < particles.length; j += 1) {
          const q = particles[j];
          const dx = p.x - q.x;
          const dy = p.y - q.y;
          const dist = Math.sqrt(dx * dx + dy * dy);
          if (dist < maxLinkDist) {
            const alpha = (1 - dist / maxLinkDist) * 0.22;
            ctx.beginPath();
            ctx.moveTo(p.x, p.y);
            ctx.lineTo(q.x, q.y);
            ctx.strokeStyle = `rgba(0, 229, 255, ${alpha.toFixed(3)})`;
            ctx.lineWidth = 1;
            ctx.stroke();
          }
        }

        // Connect to mouse pointer when nearby
        if (mouse.active) {
          const mdx = p.x - mouse.x;
          const mdy = p.y - mouse.y;
          const mdist = Math.sqrt(mdx * mdx + mdy * mdy);
          if (mdist < mouseRadius) {
            const alpha = (1 - mdist / mouseRadius) * 0.35;
            ctx.beginPath();
            ctx.moveTo(p.x, p.y);
            ctx.lineTo(mouse.x, mouse.y);
            ctx.strokeStyle = `rgba(0, 255, 136, ${alpha.toFixed(3)})`;
            ctx.lineWidth = 1;
            ctx.stroke();
          }
        }
      }
    }

    function loop() {
      if (!isRunning) return;
      drawFrame(true);
      rafId = global.requestAnimationFrame(loop);
    }

    function start() {
      if (motionQuery.matches || doc.hidden || isRunning) {
        drawFrame(false);
        return;
      }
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
      mouse.x = evt.clientX;
      mouse.y = evt.clientY;
      mouse.active = true;
    }, { passive: true });

    global.addEventListener("mouseleave", () => {
      mouse.active = false;
    });

    global.addEventListener("resize", resize, { passive: true });

    doc.addEventListener("visibilitychange", () => {
      if (doc.hidden) {
        stop();
      } else {
        start();
      }
    });

    if (typeof motionQuery.addEventListener === "function") {
      motionQuery.addEventListener("change", () => {
        if (motionQuery.matches) {
          stop();
          drawFrame(false);
        } else {
          start();
        }
      });
    }

    resize();
    start();
  }

  if (typeof global.document !== "undefined") {
    if (global.document.readyState === "loading") {
      global.document.addEventListener("DOMContentLoaded", initCyberBackground);
    } else {
      initCyberBackground();
    }
  }
})(typeof window !== "undefined" ? window : globalThis);
