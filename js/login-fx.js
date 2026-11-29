/* Login screen behaviour: submit, show/hide password, subtle pointer parallax on the hero. */
document.addEventListener('DOMContentLoaded', () => {
  const form = document.getElementById('loginForm');
  if (form) form.addEventListener('submit', login);
  const tg = document.getElementById('togglePassword');
  if (tg) tg.addEventListener('click', () => {
    const p = document.getElementById('password'), show = p.type === 'password';
    p.type = show ? 'text' : 'password';
    tg.innerHTML = `<i class="fa-regular ${show ? 'fa-eye-slash' : 'fa-eye'}"></i>`;
  });
  const hero = document.getElementById('loginHero');
  if (hero && window.matchMedia && matchMedia('(pointer:fine)').matches && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    hero.addEventListener('pointermove', (e) => {
      const r = hero.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
      hero.querySelectorAll('.orb').forEach((o, i) => { o.style.translate = `${x * (26 + i * 16)}px ${y * (26 + i * 16)}px`; });
    });
  }
});
