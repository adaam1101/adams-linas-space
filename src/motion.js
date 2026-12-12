// Living Celestial Canvas (twinkling depth stars + subtle shooting stars + cursor parallax)
// & Tactile 3D tilt / spotlight hover interactions

export function initLivingCanvas(canvasId = 'starfield-canvas') {
  const canvas = document.getElementById(canvasId);
  if (!canvas) return () => {};
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => {};

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let width = 0;
  let height = 0;
  let dpr = Math.min(window.devicePixelRatio || 1, 2);
  let rafId = null;

  // Pointer parallax target & smoothed state
  let targetMouseX = 0;
  let targetMouseY = 0;
  let mouseX = 0;
  let mouseY = 0;

  const STAR_COUNT = 85;
  const stars = [];
  const shootingStars = [];

  function resize() {
    width = window.innerWidth;
    height = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function seedStars() {
    stars.length = 0;
    const tints = [
      [245, 243, 255], // crisp white
      [196, 181, 253], // soft violet
      [249, 168, 212], // soft rose
      [186, 230, 253]  // soft sky
    ];
    for (let i = 0; i < STAR_COUNT; i++) {
      const depth = 0.25 + Math.random() * 0.85;
      stars.push({
        x: Math.random() * width,
        y: Math.random() * height,
        r: (0.55 + Math.random() * 1.15) * depth,
        depth,
        baseAlpha: 0.16 + Math.random() * 0.45,
        twinkleSpeed: 0.0007 + Math.random() * 0.0018,
        phase: Math.random() * Math.PI * 2,
        vx: (Math.random() - 0.5) * 0.04 * depth,
        vy: -(0.03 + Math.random() * 0.06) * depth,
        tint: tints[Math.floor(Math.random() * tints.length)]
      });
    }
  }

  function spawnShootingStar() {
    if (shootingStars.length >= 2) return;
    const startX = width * (0.15 + Math.random() * 0.7);
    const startY = height * (0.04 + Math.random() * 0.35);
    const angle = (Math.PI / 5) + (Math.random() * 0.28);
    const speed = 7 + Math.random() * 5;
    shootingStars.push({
      x: startX,
      y: startY,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      len: 70 + Math.random() * 70,
      life: 0,
      maxLife: 45 + Math.random() * 25
    });
  }

  let nextMeteorAt = performance.now() + 3500 + Math.random() * 5000;

  function render(now) {
    ctx.clearRect(0, 0, width, height);

    // Smooth parallax easing
    mouseX += (targetMouseX - mouseX) * 0.05;
    mouseY += (targetMouseY - mouseY) * 0.05;

    for (let i = 0; i < stars.length; i++) {
      const s = stars[i];
      if (!reducedMotion) {
        s.x += s.vx;
        s.y += s.vy;
        if (s.y < -10) { s.y = height + 10; s.x = Math.random() * width; }
        if (s.x < -10) s.x = width + 10;
        if (s.x > width + 10) s.x = -10;
      }

      const twinkle = 0.55 + 0.45 * Math.sin(now * s.twinkleSpeed + s.phase);
      const alpha = s.baseAlpha * twinkle;
      const px = s.x + mouseX * 14 * s.depth;
      const py = s.y + mouseY * 14 * s.depth;

      const [r, g, b] = s.tint;
      ctx.beginPath();
      ctx.arc(px, py, s.r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
      ctx.fill();

      // Subtle soft halo on brightest stars
      if (s.r > 1.35 && alpha > 0.4) {
        ctx.beginPath();
        ctx.arc(px, py, s.r * 2.8, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${(alpha * 0.14).toFixed(3)})`;
        ctx.fill();
      }
    }

    // Occasional delicate shooting star
    if (!reducedMotion) {
      if (now > nextMeteorAt) {
        spawnShootingStar();
        nextMeteorAt = now + 6500 + Math.random() * 9000;
      }

      for (let i = shootingStars.length - 1; i >= 0; i--) {
        const m = shootingStars[i];
        m.x += m.vx;
        m.y += m.vy;
        m.life += 1;

        const progress = m.life / m.maxLife;
        const opacity = progress < 0.2
          ? (progress / 0.2)
          : Math.max(0, 1 - (progress - 0.2) / 0.8);

        const tailX = m.x - (m.vx / Math.hypot(m.vx, m.vy)) * m.len;
        const tailY = m.y - (m.vy / Math.hypot(m.vx, m.vy)) * m.len;

        const grad = ctx.createLinearGradient(m.x, m.y, tailX, tailY);
        grad.addColorStop(0, `rgba(245, 243, 255, ${(opacity * 0.85).toFixed(3)})`);
        grad.addColorStop(0.35, `rgba(196, 181, 253, ${(opacity * 0.4).toFixed(3)})`);
        grad.addColorStop(1, 'rgba(196, 181, 253, 0)');

        ctx.strokeStyle = grad;
        ctx.lineWidth = 1.4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(m.x, m.y);
        ctx.lineTo(tailX, tailY);
        ctx.stroke();

        if (m.life >= m.maxLife) {
          shootingStars.splice(i, 1);
        }
      }
    }

    rafId = requestAnimationFrame(render);
  }

  const onMouseMove = (e) => {
    targetMouseX = (e.clientX / (width || 1) - 0.5) * 2;
    targetMouseY = (e.clientY / (height || 1) - 0.5) * 2;
  };

  resize();
  seedStars();
  window.addEventListener('resize', () => { resize(); seedStars(); });
  window.addEventListener('mousemove', onMouseMove, { passive: true });
  rafId = requestAnimationFrame(render);

  return () => {
    if (rafId) cancelAnimationFrame(rafId);
    window.removeEventListener('mousemove', onMouseMove);
  };
}

// Smooth 3D tilt + cursor spotlight glow on interactive cards (desktop pointer only)
export function bindTiltCards(selector = '.profile-card') {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const isTouch = window.matchMedia('(hover: none), (pointer: coarse)').matches;
  if (reducedMotion || isTouch) return;

  document.querySelectorAll(selector).forEach(card => {
    card.addEventListener('mousemove', (e) => {
      const rect = card.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const rx = ((y / rect.height) - 0.5) * -9;
      const ry = ((x / rect.width) - 0.5) * 9;

      card.style.setProperty('--mx', `${x}px`);
      card.style.setProperty('--my', `${y}px`);
      card.style.transform = `perspective(800px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg) translateY(-5px)`;
    });

    card.addEventListener('mouseleave', () => {
      card.style.transform = '';
    });
  });
}
