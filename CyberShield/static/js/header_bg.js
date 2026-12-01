/**
 * Cyber Shield — Header & Tab Bar Animated Circuit-Board Background
 *
 * Distinct from the landing 3D globe and Tab 1's floating particle background:
 *  - Draws dark circuit-board traces (orthogonal + 45-degree bends + solder pads)
 *  - Animates small neon green/cyan light pulses traveling along traces
 *  - Softly fades out below the tab bar via CSS mask so tab content stays readable
 *  - Pauses on `document.hidden` and respects `prefers-reduced-motion: reduce`
 */
(function (global) {
  "use strict";

  function initHeaderCircuit() {
    const doc = global.document;
    if (!doc) return;

    const header = doc.querySelector(".site-header");
    const canvas = doc.getElementById("header-circuit-canvas");
    if (!header || !canvas || typeof canvas.getContext !== "function") return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const motionQuery = global.matchMedia
      ? global.matchMedia("(prefers-reduced-motion: reduce)")
      : { matches: false };

    let width = 0;
    let height = 0;
    let dpr = 1;
    let traces = [];
    let pulses = [];
    let rafId = null;
    let isRunning = false;

    function buildTraces() {
      traces = [];
      pulses = [];
      if (width <= 0 || height <= 0) return;

      const isMobile = width < 640;
      const laneCount = isMobile ? 6 : 11;

      for (let i = 0; i < laneCount; i += 1) {
        const fromLeft = i % 2 === 0;
        const y1 = 14 + ((i * 19) % Math.max(40, height - 24));
        const segLen1 = width * (0.14 + ((i * 17) % 28) / 100);
        const jogY = (i % 3 === 0 ? 1 : -1) * (14 + (i % 2) * 10);
        const y2 = Math.max(10, Math.min(height - 10, y1 + jogY));
        const segLen2 = segLen1 + Math.abs(jogY);
        const segLen3 = segLen2 + width * (0.12 + ((i * 13) % 24) / 100);

        const pts = fromLeft
          ? [
              { x: 0, y: y1 },
              { x: segLen1, y: y1 },
              { x: segLen2, y: y2 },
              { x: Math.min(width - 14, segLen3), y: y2 }
            ]
          : [
              { x: width, y: y1 },
              { x: width - segLen1, y: y1 },
              { x: width - segLen2, y: y2 },
              { x: Math.max(14, width - segLen3), y: y2 }
            ];

        // Precompute cumulative segment lengths for smooth constant-speed pulses
        let totalLen = 0;
        const segLengths = [];
        for (let k = 0; k < pts.length - 1; k += 1) {
          const dx = pts[k + 1].x - pts[k].x;
          const dy = pts[k + 1].y - pts[k].y;
          const len = Math.sqrt(dx * dx + dy * dy);
          segLengths.push(len);
          totalLen += len;
        }

        const isCyan = i % 2 === 0;
        traces.push({ pts, segLengths, totalLen, isCyan, glow: 0 });

        pulses.push({
          traceIndex: i,
          progress: (i * 0.27) % 1,
          speed: 0.0028 + (i % 4) * 0.0007
        });
      }
    }

    function pointOnTrace(trace, t) {
      let targetDist = t * trace.totalLen;
      for (let k = 0; k < trace.segLengths.length; k += 1) {
        const len = trace.segLengths[k];
        if (targetDist <= len || k === trace.segLengths.length - 1) {
          const ratio = len > 0 ? targetDist / len : 0;
          const a = trace.pts[k];
          const b = trace.pts[k + 1];
          return {
            x: a.x + (b.x - a.x) * ratio,
            y: a.y + (b.y - a.y) * ratio
          };
        }
        targetDist -= len;
      }
      return trace.pts[trace.pts.length - 1];
    }

    function resize() {
      const rect = header.getBoundingClientRect();
      width = Math.max(1, Math.floor(rect.width));
      height = Math.max(1, Math.floor(rect.height));
      dpr = Math.min(global.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      buildTraces();
      draw(false);
    }

    function draw(stepMotion) {
      ctx.clearRect(0, 0, width, height);

      // Draw PCB traces & terminal pads
      for (let i = 0; i < traces.length; i += 1) {
        const tr = traces[i];
        if (tr.glow > 0) tr.glow = Math.max(0, tr.glow - 0.02);

        ctx.beginPath();
        ctx.moveTo(tr.pts[0].x, tr.pts[0].y);
        for (let k = 1; k < tr.pts.length; k += 1) {
          ctx.lineTo(tr.pts[k].x, tr.pts[k].y);
        }
        ctx.strokeStyle = tr.isCyan
          ? "rgba(0, 229, 255, 0.14)"
          : "rgba(0, 255, 136, 0.12)";
        ctx.lineWidth = 1.25;
        ctx.stroke();

        // Solder pad node at the trace end
        const endPt = tr.pts[tr.pts.length - 1];
        ctx.beginPath();
        ctx.arc(endPt.x, endPt.y, 3, 0, Math.PI * 2);
        ctx.fillStyle = tr.isCyan
          ? `rgba(0, 229, 255, ${(0.22 + tr.glow * 0.55).toFixed(2)})`
          : `rgba(0, 255, 136, ${(0.22 + tr.glow * 0.55).toFixed(2)})`;
        ctx.fill();
      }

      if (!stepMotion) return;

      // Animate traveling neon pulses
      for (let i = 0; i < pulses.length; i += 1) {
        const p = pulses[i];
        const tr = traces[p.traceIndex];
        if (!tr || tr.totalLen <= 0) continue;

        p.progress += p.speed;
        if (p.progress >= 1) {
          p.progress -= 1;
          tr.glow = 1;
        }

        const head = pointOnTrace(tr, p.progress);
        const tail = pointOnTrace(tr, Math.max(0, p.progress - 0.09));

        const grad = ctx.createLinearGradient(tail.x, tail.y, head.x, head.y);
        const colorRgb = tr.isCyan ? "0, 229, 255" : "0, 255, 136";
        grad.addColorStop(0, `rgba(${colorRgb}, 0)`);
        grad.addColorStop(1, `rgba(${colorRgb}, 0.85)`);

        ctx.beginPath();
        ctx.moveTo(tail.x, tail.y);
        ctx.lineTo(head.x, head.y);
        ctx.strokeStyle = grad;
        ctx.lineWidth = 2.2;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(head.x, head.y, 2.3, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${colorRgb}, 0.95)`;
        ctx.fill();
      }
    }

    function loop() {
      if (!isRunning) return;
      draw(true);
      rafId = global.requestAnimationFrame(loop);
    }

    function start() {
      if (motionQuery.matches || doc.hidden || isRunning) {
        draw(false);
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

    global.addEventListener("resize", resize, { passive: true });
    global.addEventListener("scroll", resize, { passive: true });
    global.addEventListener("cybershield:entered", resize);

    doc.addEventListener("visibilitychange", () => {
      if (doc.hidden) stop();
      else start();
    });

    if (typeof motionQuery.addEventListener === "function") {
      motionQuery.addEventListener("change", () => {
        if (motionQuery.matches) {
          stop();
          draw(false);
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
      global.document.addEventListener("DOMContentLoaded", initHeaderCircuit);
    } else {
      initHeaderCircuit();
    }
  }
})(typeof window !== "undefined" ? window : globalThis);
