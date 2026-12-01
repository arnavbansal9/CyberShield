/**
 * Cyber Shield — Landing Layered 3D Particle/Wireframe Globe
 *
 * Renders on `<canvas id="landing-globe-canvas">` ABOVE the horizon grid/sparks
 * (`landing_bg.js`) and BELOW the landing UI (`.intro-content`):
 *  - Fine additive-blended neon green/cyan particles with soft radial sprites
 *  - Low-contrast connected wireframe sphere with soft faded edges (no hard rim)
 *  - Floating wireframe polyhedra at varying depths with soft exponential fog
 *  - Slower rotation + gentle mouse parallax (slow auto-drift on touch devices)
 *  - Pauses on `document.hidden` and when intro closes; static under reduced motion
 */
(function (global) {
  "use strict";

  function initLandingGlobe() {
    const doc = global.document;
    if (!doc) return;

    const canvas = doc.getElementById("landing-globe-canvas");
    const overlay = doc.getElementById("intro-overlay");
    if (!canvas || !overlay) return;

    const motionQuery = global.matchMedia
      ? global.matchMedia("(prefers-reduced-motion: reduce)")
      : { matches: false };

    const isTouch =
      "ontouchstart" in global || (global.navigator && global.navigator.maxTouchPoints > 0);

    let isRunning = false;
    let rafId = null;
    let controller = null;
    const pointer = { x: 0, y: 0, active: false };

    function createSoftParticleTexture(THREE) {
      const spriteCanvas = doc.createElement("canvas");
      spriteCanvas.width = 32;
      spriteCanvas.height = 32;
      const sctx = spriteCanvas.getContext("2d");
      if (!sctx) return null;

      const grad = sctx.createRadialGradient(16, 16, 0, 16, 16, 16);
      grad.addColorStop(0, "rgba(255, 255, 255, 1)");
      grad.addColorStop(0.35, "rgba(200, 255, 240, 0.7)");
      grad.addColorStop(1, "rgba(0, 0, 0, 0)");
      sctx.fillStyle = grad;
      sctx.fillRect(0, 0, 32, 32);

      const tex = new THREE.CanvasTexture(spriteCanvas);
      tex.needsUpdate = true;
      return tex;
    }

    function createThreeGlobe() {
      const THREE = global.THREE;
      if (!THREE) return null;

      let renderer;
      try {
        renderer = new THREE.WebGLRenderer({
          canvas,
          alpha: true,
          antialias: true,
          powerPreference: "low-power"
        });
      } catch (_err) {
        return null;
      }

      const scene = new THREE.Scene();
      scene.fog = new THREE.FogExp2(0x041118, 0.082);

      const camera = new THREE.PerspectiveCamera(48, 1, 0.1, 60);
      camera.position.z = 9.8;

      const rootGroup = new THREE.Group();
      scene.add(rootGroup);

      const isMobile = (global.innerWidth || 1024) < 640;
      const radius = isMobile ? 2.1 : 2.6;
      rootGroup.position.y = isMobile ? 0.55 : 0.68;

      // Subtle wireframe sphere (low opacity + additive blending -> soft glow, no hard edges)
      const wireBaseGeo = new THREE.IcosahedronGeometry(radius, isMobile ? 2 : 3);
      const wireGeo = new THREE.WireframeGeometry(wireBaseGeo);
      const wireMat = new THREE.LineBasicMaterial({
        color: 0x00e5ff,
        transparent: true,
        opacity: 0.08,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      const globeWire = new THREE.LineSegments(wireGeo, wireMat);
      rootGroup.add(globeWire);

      // Finer additive particle layer over higher-density icosahedron vertices
      const particleGeo = new THREE.IcosahedronGeometry(radius, isMobile ? 3 : 4);
      const particleTex = createSoftParticleTexture(THREE);
      const pointsMat = new THREE.PointsMaterial({
        color: 0x00ff88,
        map: particleTex,
        size: isMobile ? 0.08 : 0.072,
        transparent: true,
        opacity: 0.48,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      const globePoints = new THREE.Points(particleGeo, pointsMat);
      rootGroup.add(globePoints);

      // Faint inner counter-rotating core
      const innerGeo = new THREE.IcosahedronGeometry(radius * 0.68, 2);
      const innerWire = new THREE.LineSegments(
        new THREE.WireframeGeometry(innerGeo),
        new THREE.LineBasicMaterial({
          color: 0x00ff88,
          transparent: true,
          opacity: 0.05,
          blending: THREE.AdditiveBlending,
          depthWrite: false
        })
      );
      rootGroup.add(innerWire);

      // Floating wireframe polyhedra at varying depths
      const floaters = [];
      const floaterCount = isMobile ? 2 : 5;
      const shapeFactories = [
        () => new THREE.OctahedronGeometry(0.38, 0),
        () => new THREE.TetrahedronGeometry(0.36, 0),
        () => new THREE.IcosahedronGeometry(0.34, 0)
      ];

      for (let i = 0; i < floaterCount; i += 1) {
        const geo = shapeFactories[i % shapeFactories.length]();
        const mesh = new THREE.LineSegments(
          new THREE.WireframeGeometry(geo),
          new THREE.LineBasicMaterial({
            color: i % 2 === 0 ? 0x00ff88 : 0x00e5ff,
            transparent: true,
            opacity: 0.12 + (i % 2) * 0.04,
            blending: THREE.AdditiveBlending,
            depthWrite: false
          })
        );
        const angle = (i / floaterCount) * Math.PI * 2 + 0.5;
        const dist = (isMobile ? 3.2 : 4.6) + (i % 2) * 1.1;
        mesh.position.set(
          Math.cos(angle) * dist,
          Math.sin(angle * 1.4) * 2.1 + 0.2,
          -2.4 + (i % 3) * 1.4
        );
        mesh.userData = {
          baseY: mesh.position.y,
          speedX: 0.0018 + (i % 3) * 0.0008,
          speedY: 0.0024 + (i % 2) * 0.001,
          phase: i * 1.3
        };
        scene.add(mesh);
        floaters.push(mesh);
      }

      function resize() {
        const w = global.innerWidth || 1024;
        const h = global.innerHeight || 768;
        const dpr = Math.min(global.devicePixelRatio || 1, 2);
        renderer.setPixelRatio(dpr);
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
      }

      function render(stepMotion, timeSec) {
        if (stepMotion) {
          // Slower, serene rotation
          globeWire.rotation.y += 0.00085;
          globeWire.rotation.x += 0.00024;
          globePoints.rotation.copy(globeWire.rotation);

          innerWire.rotation.y -= 0.00065;
          innerWire.rotation.z += 0.00032;

          for (let i = 0; i < floaters.length; i += 1) {
            const f = floaters[i];
            f.rotation.x += f.userData.speedX;
            f.rotation.y += f.userData.speedY;
            f.position.y = f.userData.baseY + Math.sin(timeSec * 0.55 + f.userData.phase) * 0.22;
          }

          // Gentle mouse parallax (auto-drift on touch screens)
          const targetX = !isTouch && pointer.active
            ? pointer.x * 0.45
            : Math.sin(timeSec * 0.32) * 0.3;
          const targetY = !isTouch && pointer.active
            ? pointer.y * 0.28
            : Math.cos(timeSec * 0.25) * 0.18;

          rootGroup.rotation.y += (targetX * 0.28 - rootGroup.rotation.y) * 0.035;
          rootGroup.rotation.x += (-targetY * 0.28 - rootGroup.rotation.x) * 0.035;
          camera.position.x += (targetX * 0.38 - camera.position.x) * 0.03;
          camera.position.y += (-targetY * 0.26 - camera.position.y) * 0.03;
          camera.lookAt(0, 0.2, 0);
        }

        renderer.render(scene, camera);
      }

      resize();
      return { resize, render };
    }

    /**
     * Pseudo-3D canvas fallback if WebGL is unavailable.
     */
    function createFallbackGlobe() {
      const ctx = canvas.getContext("2d");
      if (!ctx) return null;

      let width = 0;
      let height = 0;
      let angleY = 0;
      const pts = [];
      const rings = 9;
      const segs = 16;

      for (let i = 1; i < rings; i += 1) {
        const phi = (i / rings) * Math.PI;
        for (let j = 0; j < segs; j += 1) {
          const theta = (j / segs) * Math.PI * 2;
          pts.push({
            x: Math.sin(phi) * Math.cos(theta),
            y: Math.cos(phi),
            z: Math.sin(phi) * Math.sin(theta)
          });
        }
      }

      function resize() {
        width = global.innerWidth || 1024;
        height = global.innerHeight || 768;
        const dpr = Math.min(global.devicePixelRatio || 1, 2);
        canvas.width = Math.floor(width * dpr);
        canvas.height = Math.floor(height * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }

      function render(stepMotion) {
        ctx.clearRect(0, 0, width, height);
        if (stepMotion) angleY += 0.0022;

        const r = Math.min(width, height) * 0.24;
        const cx = width / 2 + pointer.x * 12;
        const cy = height * 0.42 + pointer.y * 8;
        const cosA = Math.cos(angleY);
        const sinA = Math.sin(angleY);

        for (let i = 0; i < pts.length; i += 1) {
          const p = pts[i];
          const rx = p.x * cosA - p.z * sinA;
          const rz = p.x * sinA + p.z * cosA;
          const scale = 2.8 / (2.8 - rz);
          const sx = cx + rx * r * scale;
          const sy = cy + p.y * r * scale;
          const alpha = Math.max(0.05, Math.min(0.45, (rz + 1) * 0.22));

          ctx.beginPath();
          ctx.arc(sx, sy, 1.3, 0, Math.PI * 2);
          ctx.fillStyle = i % 2 === 0
            ? `rgba(0, 255, 136, ${alpha.toFixed(2)})`
            : `rgba(0, 229, 255, ${alpha.toFixed(2)})`;
          ctx.fill();
        }
      }

      resize();
      return { resize, render };
    }

    controller = createThreeGlobe() || createFallbackGlobe();
    if (!controller) return;

    function loop(nowMs) {
      if (!isRunning) return;
      controller.render(true, (nowMs || 0) * 0.001);
      rafId = global.requestAnimationFrame(loop);
    }

    function start() {
      if (overlay.hidden) return;
      if (motionQuery.matches || doc.hidden) {
        controller.render(false, 0);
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

    global.addEventListener("resize", () => {
      controller.resize();
      if (!isRunning) controller.render(false, 0);
    }, { passive: true });

    doc.addEventListener("visibilitychange", () => {
      if (doc.hidden) stop();
      else if (!overlay.hidden) start();
    });

    if (typeof motionQuery.addEventListener === "function") {
      motionQuery.addEventListener("change", () => {
        if (motionQuery.matches) {
          stop();
          controller.render(false, 0);
        } else if (!overlay.hidden) {
          start();
        }
      });
    }

    global.CyberShieldLandingGlobe = Object.freeze({ start, stop });
    start();
  }

  if (typeof global.document !== "undefined") {
    if (global.document.readyState === "loading") {
      global.document.addEventListener("DOMContentLoaded", initLandingGlobe);
    } else {
      initLandingGlobe();
    }
  }
})(typeof window !== "undefined" ? window : globalThis);
