/* Run with node --test tests/test_catalog_experience.js. */
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {resolve} = require('node:path');
const {runInNewContext} = require('node:vm');

const source = readFileSync(resolve(__dirname, '../app/static/js/catalog_experience.js'), 'utf8');

function element() {
  const classes = new Set(), attributes = new Map(), events = new Map();
  return {
    classes, attributes, hidden: false, textContent: '',
    classList: {toggle(name, yes) { yes ? classes.add(name) : classes.delete(name); }},
    setAttribute(name, value) { attributes.set(name, value); },
    addEventListener(name, handler) { events.set(name, handler); },
    emit(name, event = {}) { events.get(name)?.(event); }
  };
}

function fixture({reducedMotion = false, films = 4} = {}) {
  const carousel = element(), nav = element(), current = element();
  const prev = element(), next = element(), pause = element(), progress = element();
  let animations = 0, cancellations = 0;
  progress.animate = (_, options) => {
    assert.equal(options.duration, 6000);
    animations++;
    return {cancel() { cancellations++; }};
  };
  const slides = Array.from({length: films}, () => {
    const slide = element(), link = element();
    slide.link = link;
    slide.contains = node => node === slide || node === link;
    slide.querySelectorAll = () => [link];
    return slide;
  });
  const dots = slides.map(() => element());
  nav.hidden = true;
  nav.querySelectorAll = () => dots;
  nav.querySelector = query => ({
    '[data-film-current]': current, '[data-film-prev]': prev, '[data-film-next]': next,
    '[data-film-pause]': pause, '[data-film-progress]': progress,
  })[query];
  carousel.querySelectorAll = () => slides;
  carousel.querySelector = () => nav;
  const document = element(), reduced = element();
  reduced.matches = reducedMotion;
  document.querySelector = selector => selector === '[data-film-carousel]' ? carousel : null;
  const timers = new Map();
  let counter = 0;
  runInNewContext(source, {
    document, window: {matchMedia: () => reduced},
    setTimeout(callback, duration) {
      assert.equal(duration, 6000);
      const id = ++counter;
      timers.set(id, callback);
      return id;
    },
    clearTimeout(id) { timers.delete(id); }
  });
  return {
    carousel, nav, current, prev, next, pause, dots, slides, timers, reduced, document,
    get index() { return slides.findIndex(slide => slide.classes.has('is-active')); },
    get animations() { return animations; },
    get cancellations() { return cancellations; },
    tick() {
      const entry = timers.entries().next().value;
      assert.ok(entry, 'expected the carousel to have a scheduled transition');
      timers.delete(entry[0]);
      entry[1]();
    }
  };
}

test('automatic playback starts without interaction and loops all films every six seconds', () => {
  const f = fixture();
  assert.equal(f.nav.hidden, false);
  assert.equal(f.index, 0);
  assert.equal(f.timers.size, 1);
  f.carousel.emit('pointerenter', {pointerType: 'mouse'});
  for (const i of [1, 2, 3, 0]) {
    f.tick();
    assert.equal(f.index, i);
    assert.equal(f.slides[i].attributes.get('aria-hidden'), 'false');
    assert.equal(f.slides.filter(s => !s.inert).length, 1);
    assert.equal(f.timers.size, 1);
  }
  assert.equal(f.animations, 5);
});

test('manual arrows and film thumbnails reset the timer but keep auto playback running', () => {
  const f = fixture();
  f.next.emit('click');
  assert.equal(f.index, 1);
  f.dots[3].emit('click');
  assert.equal(f.index, 3);
  assert.equal(f.timers.size, 1);
  f.tick();
  assert.equal(f.index, 0);
  f.prev.emit('click');
  assert.equal(f.index, 3);
  f.tick();
  assert.equal(f.index, 0);
});

test('explicit pause stays paused during navigation, and play resumes', () => {
  const f = fixture();
  f.pause.emit('click');
  assert.equal(f.timers.size, 0);
  assert.equal(f.pause.attributes.get('aria-label'), 'Reproducir automáticamente');
  f.next.emit('click');
  assert.equal(f.index, 1);
  assert.equal(f.timers.size, 0);
  f.pause.emit('click');
  f.tick();
  assert.equal(f.index, 2);
  assert.equal(f.pause.attributes.get('aria-label'), 'Pausar reproducción automática');
});

test('slide link hover and focus suspend playback, but the persistent controls do not', () => {
  const f = fixture();
  f.slides[0].link.emit('pointerenter', {pointerType: 'mouse'});
  assert.equal(f.timers.size, 0);
  f.slides[0].link.emit('pointerleave');
  assert.equal(f.timers.size, 1);
  f.carousel.emit('focusin', {target: f.slides[0].link});
  assert.equal(f.timers.size, 0);
  f.carousel.emit('focusout', {relatedTarget: f.next});
  f.carousel.emit('focusin', {target: f.next});
  assert.equal(f.timers.size, 1);
});

test('background tabs stop timers and return with a fresh interval', () => {
  const f = fixture();
  f.document.hidden = true;
  f.document.emit('visibilitychange');
  assert.equal(f.timers.size, 0);
  f.document.hidden = false;
  f.document.emit('visibilitychange');
  f.tick();
  assert.equal(f.index, 1);
});

test('reduced motion starts paused and a single featured film needs no controls', () => {
  const f = fixture({reducedMotion: true});
  assert.equal(f.timers.size, 0);
  f.pause.emit('click');
  f.tick();
  assert.equal(f.index, 1);
  assert.equal(f.animations, 0);
  const one = fixture({films: 1});
  assert.equal(one.nav.hidden, true);
  assert.equal(one.timers.size, 0);
});
