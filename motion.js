(() => {
  "use strict";

  const body = document.body;
  const root = document.documentElement;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)").matches;

  if (reducedMotion) {
    body.classList.add("motion-reduced");
    return;
  }

  const isHome = Boolean(document.querySelector(".hero"));
  const isDetail = Boolean(document.querySelector(".detail-page"));
  body.classList.add("motion-enabled");
  if (isHome) body.classList.add("motion-home");
  if (isDetail) body.classList.add("motion-detail");

  // A restrained, pointer-aware particle field adds depth without changing the portfolio's content.
  function mountHeroField(hero) {
    if (!hero) return;
    const canvas = document.createElement("canvas");
    canvas.className = "motion-field";
    canvas.setAttribute("aria-hidden", "true");
    hero.insertBefore(canvas, hero.firstChild);

    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) { canvas.remove(); return; }

    const readRgb = (value, fallback) => {
      const match = value.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
      if (!match) return fallback;
      const hex = match[1].length === 3 ? match[1].split("").map((v) => v + v).join("") : match[1];
      return [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16)];
    };
    const rgb = readRgb(getComputedStyle(root).getPropertyValue("--md-primary"), [0, 104, 140]);
    let width = 1, height = 1, dpr = 1, particles = [], frame = 0, inViewport = true, lastTick = 0;
    const lowPower = window.matchMedia('(pointer: coarse)').matches;
    let pointerX = 0, pointerY = 0, pointerActive = false;

    const resize = () => {
      const rect = hero.getBoundingClientRect();
      width = Math.max(1, rect.width);
      height = Math.max(1, rect.height);
      dpr = Math.min(window.devicePixelRatio || 1, lowPower || width < 600 ? 1 : 1.5);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      pointerX = width * 0.5;
      pointerY = height * 0.42;
      const count = Math.min(52, Math.max(18, Math.round(width / 30)));
      particles = Array.from({ length: count }, () => ({
        x: Math.random() * width,
        y: Math.random() * height,
        vx: (Math.random() - 0.5) * 0.28,
        vy: (Math.random() - 0.5) * 0.22,
        r: 0.7 + Math.random() * 1.1
      }));
    };

    hero._motionFieldPointer = (x, y, active) => {
      pointerX = (x / 100) * width;
      pointerY = (y / 100) * height;
      pointerActive = active;
    };

    const draw = (now) => {
      frame = 0;
      if (document.hidden || !inViewport) return;
      // Lower frame rate on coarse-pointer devices without stopping the animation.
      if (lowPower && now - lastTick < 32) {
        frame = window.requestAnimationFrame(draw);
        return;
      }
      lastTick = now;
      ctx.clearRect(0, 0, width, height);

      if (pointerActive) {
        const glow = ctx.createRadialGradient(pointerX, pointerY, 0, pointerX, pointerY, 150);
        glow.addColorStop(0, "rgba(" + rgb.join(",") + ",0.105)");
        glow.addColorStop(1, "rgba(" + rgb.join(",") + ",0)");
        ctx.fillStyle = glow;
        ctx.fillRect(0, 0, width, height);
      }

      const reach = width < 600 ? 88 : 138;
      for (const p of particles) {
        p.x += p.vx;
        p.y += p.vy;
        if (pointerActive) {
          const dx = p.x - pointerX, dy = p.y - pointerY;
          const distance = Math.hypot(dx, dy);
          if (distance > 1 && distance < 118) {
            const force = ((118 - distance) / 118) * 0.42;
            p.x += (dx / distance) * force;
            p.y += (dy / distance) * force;
          }
        }
        if (p.x < -8) p.x = width + 8;
        else if (p.x > width + 8) p.x = -8;
        if (p.y < -8) p.y = height + 8;
        else if (p.y > height + 8) p.y = -8;
      }

      ctx.lineWidth = 0.75;
      for (let i = 0; i < particles.length; i++) {
        const a = particles[i];
        for (let j = i + 1; j < particles.length; j++) {
          const b = particles[j];
          const distance = Math.hypot(a.x - b.x, a.y - b.y);
          if (distance >= reach) continue;
          const alpha = ((1 - distance / reach) * 0.22).toFixed(3);
          ctx.strokeStyle = "rgba(" + rgb.join(",") + "," + alpha + ")";
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        }
      }

      ctx.fillStyle = "rgba(" + rgb.join(",") + ",0.44)";
      for (const p of particles) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
      frame = window.requestAnimationFrame(draw);
    };

    const start = () => { if (!frame && !document.hidden && inViewport) frame = window.requestAnimationFrame(draw); };
    const stop = () => { if (frame) window.cancelAnimationFrame(frame); frame = 0; };
    window.addEventListener("resize", resize, { passive: true });
    document.addEventListener("visibilitychange", () => document.hidden ? stop() : start());
    if ("IntersectionObserver" in window) {
      const fieldObserver = new IntersectionObserver((entries) => {
        inViewport = entries[0].isIntersecting;
        if (inViewport) start(); else stop();
      }, { threshold: 0.01 });
      fieldObserver.observe(hero);
    }
    if ("ResizeObserver" in window) new ResizeObserver(resize).observe(hero);
    resize();
    start();
  }

  if (isHome) mountHeroField(document.querySelector(".hero"));

  // Lightweight reading progress indicator; updates once per animation frame.
  const progress = document.createElement("div");
  progress.className = "motion-progress";
  progress.setAttribute("aria-hidden", "true");
  body.appendChild(progress);

  let scrollFrame = 0;
  const updateProgress = () => {
    if (scrollFrame) return;
    scrollFrame = window.requestAnimationFrame(() => {
      scrollFrame = 0;
      const scrollable = root.scrollHeight - window.innerHeight;
      const ratio = scrollable > 0 ? Math.min(1, Math.max(0, window.scrollY / scrollable)) : 0;
      progress.style.transform = "scaleX(" + ratio + ")";

      // Let the hero's ambient layers lag behind the document scroll slightly.
      if (isHome) {
        const hero = document.querySelector(".hero");
        if (hero) {
          const parallax = Math.min(42, Math.max(0, window.scrollY * 0.08));
          hero.style.setProperty("--motion-parallax-y", parallax.toFixed(1) + "px");
          hero.style.setProperty("--motion-grid-parallax-y", (parallax * 0.42).toFixed(1) + "px");
        }
      }
    });
  };
  window.addEventListener("scroll", updateProgress, { passive: true });
  window.addEventListener("resize", updateProgress, { passive: true });
  updateProgress();

  // Reveal existing content only when it approaches the viewport.
  const revealSelector = isHome
    ? ".section-title, .summary-card, .footer"
    : ".detail-hero, .detail-section, .detail-media, .footer";
  const revealTargets = Array.from(document.querySelectorAll(revealSelector));
  let cardRevealIndex = 0;
  revealTargets.forEach((element) => {
    element.classList.add("motion-reveal");
    const delay = isHome && element.classList.contains("summary-card") ? cardRevealIndex++ * 75 : 0;
    element.style.setProperty("--motion-delay", delay + "ms");
  });

  if ("IntersectionObserver" in window) {
    const revealObserver = new IntersectionObserver((entries, observer) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add("motion-visible");
        observer.unobserve(entry.target);
      });
    }, { threshold: 0.1, rootMargin: "0px 0px -5% 0px" });
    revealTargets.forEach((element) => revealObserver.observe(element));
  } else {
    revealTargets.forEach((element) => element.classList.add("motion-visible"));
  }

  // Stagger the original skill chips without changing their content.
  if (isHome) {
    document.querySelectorAll(".hero-tags .hero-tag").forEach((tag, index) => {
      tag.style.setProperty("--motion-delay", (index * 55) + "ms");
    });
  }

  // Pointer-reactive ambient light and restrained card tilt, desktop only.
  if (finePointer && isHome) {
    const hero = document.querySelector(".hero");
    let heroFrame = 0;
    if (hero) {
      hero.addEventListener("pointermove", (event) => {
        if (heroFrame) window.cancelAnimationFrame(heroFrame);
        heroFrame = window.requestAnimationFrame(() => {
          heroFrame = 0;
          const rect = hero.getBoundingClientRect();
          const x = Math.max(0, Math.min(100, ((event.clientX - rect.left) / rect.width) * 100));
          const y = Math.max(0, Math.min(100, ((event.clientY - rect.top) / rect.height) * 100));
          hero.style.setProperty("--motion-pointer-x", x.toFixed(1) + "%");
          hero.style.setProperty("--motion-pointer-y", y.toFixed(1) + "%");
          hero._motionFieldPointer?.(x, y, true);
        });
      }, { passive: true });
      hero.addEventListener("pointerleave", () => {
        hero.style.setProperty("--motion-pointer-x", "50%");
        hero.style.setProperty("--motion-pointer-y", "42%");
        hero._motionFieldPointer?.(50, 42, false);
      }, { passive: true });
    }

    document.querySelectorAll(".summary-card").forEach((card) => {
      let frame = 0;
      card.addEventListener("pointermove", (event) => {
        if (frame) window.cancelAnimationFrame(frame);
        frame = window.requestAnimationFrame(() => {
          frame = 0;
          const rect = card.getBoundingClientRect();
          const x = (event.clientX - rect.left) / rect.width;
          const y = (event.clientY - rect.top) / rect.height;
          card.style.setProperty("--motion-tilt-x", ((0.5 - y) * 2.2).toFixed(2) + "deg");
          card.style.setProperty("--motion-tilt-y", ((x - 0.5) * 2.6).toFixed(2) + "deg");
          card.style.setProperty("--motion-spot-x", (x * 100).toFixed(1) + "%");
          card.style.setProperty("--motion-spot-y", (y * 100).toFixed(1) + "%");
        });
      }, { passive: true });
      card.addEventListener("pointerleave", () => {
        card.style.setProperty("--motion-tilt-x", "0deg");
        card.style.setProperty("--motion-tilt-y", "0deg");
        card.style.setProperty("--motion-spot-x", "50%");
        card.style.setProperty("--motion-spot-y", "50%");
      }, { passive: true });
    });

    document.querySelectorAll(".top-app-bar .icon-btn").forEach((button) => {
      button.addEventListener("pointermove", (event) => {
        const rect = button.getBoundingClientRect();
        button.style.setProperty("--motion-magnet-x", (((event.clientX - rect.left) / rect.width - 0.5) * 3).toFixed(1) + "px");
        button.style.setProperty("--motion-magnet-y", (((event.clientY - rect.top) / rect.height - 0.5) * 3).toFixed(1) + "px");
      }, { passive: true });
      button.addEventListener("pointerleave", () => {
        button.style.setProperty("--motion-magnet-x", "0px");
        button.style.setProperty("--motion-magnet-y", "0px");
      }, { passive: true });
    });
  }

  // Short same-origin page transitions; preserve normal browser/link behavior.
  document.addEventListener("click", (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (body.classList.contains("motion-leaving")) return;
    const link = event.target.closest("a[href]");
    if (!link || link.hasAttribute("download") || link.target && link.target !== "_self" || link.hasAttribute("data-no-transition")) return;

    let destination;
    try { destination = new URL(link.href, window.location.href); } catch { return; }
    if (destination.origin !== window.location.origin) return;
    if (destination.pathname === window.location.pathname && destination.search === window.location.search) return;
    if (destination.protocol !== "http:" && destination.protocol !== "https:" && destination.protocol !== "file:") return;

    event.preventDefault();
    body.classList.add("motion-leaving");
    window.setTimeout(() => window.location.assign(destination.href), 175);
  });

  // A page restored from the back/forward cache must not remain in its exit state.
  window.addEventListener("pageshow", () => body.classList.remove("motion-leaving"));
})();
