/* Native disclosure filters + accessible cinematic carousel. No dependencies. */
(() => {
  const filters = document.querySelector('[data-catalog-filters]');
  if (filters) {
    const menus = Array.from(filters.querySelectorAll('[data-filter-dropdown]'));
    const count = menu => {
      const n = menu.querySelectorAll('input:checked').length;
      const badge = menu.querySelector('[data-filter-count]');
      badge.textContent = n;
      badge.hidden = !n;
      menu.querySelector('summary').classList.toggle('has-selection', n > 0);
    };
    menus.forEach(menu => {
      menu.addEventListener('toggle', () => {
        if (menu.open) menus.filter(other => other !== menu).forEach(other => { other.open = false; });
      });
      menu.addEventListener('change', () => count(menu));
      menu.querySelector('[data-filter-clear]').addEventListener('click', () => {
        menu.querySelectorAll('input[type=checkbox]').forEach(input => {input.checked = false;});
        count(menu);
      });
    });
    document.addEventListener('pointerdown', event => {
      menus.filter(menu => menu.open && !menu.contains(event.target)).forEach(menu => { menu.open = false; });
    });
    filters.addEventListener('keydown', event => {
      if (event.key !== 'Escape') return;
      const current = menus.find(menu => menu.open && menu.contains(event.target));
      if (current) { current.open = false; current.querySelector('summary').focus(); event.preventDefault(); }
    });
  }
  // Search the server-rendered result set; filters still go through Flask.
  const search = document.querySelector('[data-catalog-search]');
  if (search) {
    const films = Array.from(document.querySelectorAll('[data-catalog-film]'));
    const count = document.querySelector('[data-catalog-count]');
    const empty = document.querySelector('[data-catalog-empty]');
    const normalize = text => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('es');
    search.addEventListener('input', () => {
      const query = normalize(search.value.trim());
      let visible = 0;
      films.forEach(film => {
        film.hidden = !normalize(film.dataset.title).includes(query);
        if (!film.hidden) visible++;
      });
      count.textContent = visible + (visible === 1 ? ' película' : ' películas');
      empty.hidden = visible !== 0;
    });
  }
  const carousel = document.querySelector('[data-film-carousel]');
  if (!carousel) return;
  const slides = Array.from(carousel.querySelectorAll('[data-film-slide]'));
  const nav = carousel.querySelector('[data-film-navigation]');
  if (slides.length < 2 || !nav) return;
  nav.hidden = false;
  const dots = Array.from(nav.querySelectorAll('[data-film-index]'));
  const pause = nav.querySelector('[data-film-pause]');
  const current = nav.querySelector('[data-film-current]');
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  let index = 0, playing = !reduced.matches, timer, hovering = false, focused = false;
  function show(i) {
    index = (i + slides.length) % slides.length;
    slides.forEach((slide, j) => {
      const active = j === index;
      slide.classList.toggle('is-active', active);
      slide.setAttribute('aria-hidden', String(!active));
      slide.inert = !active;
    });
    dots.forEach((dot, j) => dot.setAttribute('aria-pressed', String(j === index)));
    if (current) current.textContent = String(index + 1).padStart(2, '0');
  }
  function schedule() {
    clearTimeout(timer);
    if (playing && !hovering && !focused && !document.hidden) timer = setTimeout(() => {
      show(index + 1); schedule();
    }, 8000);
  }
  function updatePlayback() {
    pause.textContent = playing ? 'Ⅱ' : '▶';
    pause.setAttribute('aria-label', playing ? 'Pausar reproducción automática' : 'Reproducir automáticamente');
    carousel.classList.toggle('is-playing', playing);
    schedule();
  }
  function manual(i) { playing = false; show(i); updatePlayback(); }
  dots.forEach((dot, j) => dot.addEventListener('click', () => manual(j)));
  nav.querySelector('[data-film-prev]').addEventListener('click', () => manual(index - 1));
  nav.querySelector('[data-film-next]').addEventListener('click', () => manual(index + 1));
  pause.addEventListener('click', () => { playing = !playing; updatePlayback(); });
  carousel.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') { hovering = true; schedule(); } });
  carousel.addEventListener('pointerleave', () => { hovering = false; schedule(); });
  carousel.addEventListener('focusin', () => { focused = true; schedule(); });
  carousel.addEventListener('focusout', e => { if (!carousel.contains(e.relatedTarget)) { focused = false; schedule(); } });
  document.addEventListener('visibilitychange', schedule);
  reduced.addEventListener('change', () => { if (reduced.matches) { playing = false; updatePlayback(); } });
  show(0); updatePlayback();
})();
