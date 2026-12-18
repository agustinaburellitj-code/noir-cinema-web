/* Run with: node --test tests/test_seat_selection.js (no dependencies) */
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {resolve} = require('node:path');
const {runInNewContext} = require('node:vm');

const source = readFileSync(resolve(__dirname, '../app/static/js/seat_selection.js'), 'utf8');

function fixture() {
  const status = {textContent: ''}, selected = {textContent: ''}, total = {textContent: ''}, count = {textContent: ''};
  const submit = {disabled: false}, retry = {hidden: true, addEventListener() {}};
  const input = (id, code) => ({
    dataset: {seatId: String(id), seatCode: code},
    checked: false, disabled: false,
    nextElementSibling: {classList: {remove(){}, add(){}, toggle(){}}, querySelector(){return null;}},
  });
  const a = input(1, 'A1'), b = input(2, 'A2');
  const formEvents = {}, windowEvents = {};
  const form = {
    dataset: {seatPrice: '6500', availabilityUrl: '/availability'},
    querySelectorAll(){return [a,b];},
    querySelector(q){return q.includes('retry') ? retry : submit;},
    addEventListener(event, cb){formEvents[event] = cb;}
  };
  let current = [{id:1,estado:'disponible'},{id:2,estado:'disponible'}], failing = false, tick;
  const document = {
    hidden: false,
    getElementById(id){return {'selected-seats':selected,'selected-total':total,'seat-status':status}[id];},
    querySelector(q){return q.includes('selector') ? form : count;}
  };
  const window = {
    addEventListener(event, cb){windowEvents[event] = cb;},
    setInterval(cb){tick = cb;}
  };
  runInNewContext(source, {
    document, window, Intl, Number, String, Map, Array, Error,
    fetch: async () => {if (failing) throw new Error('connection'); return {ok:true, json:async () => ({butacas:current})};}
  });
  return {
    status, selected, total, submit, retry, a, b,
    select(seat){seat.checked = true; formEvents.change();},
    refresh(){return tick();},
    setAvailability(value){current = value;},
    setFail(value){failing = value;}
  };
}

test('healthy automatic updates stay silent and preserve a selected seat', async () => {
  const f = fixture();
  f.select(f.a);
  await f.refresh();
  assert.equal(f.status.textContent, '');
  assert.equal(f.selected.textContent, 'A1');
  assert.equal(f.submit.disabled, false);
  assert.equal(f.a.checked, true);
});

test('a seat conflict is actionable, persists until replacement, and removes the lost seat', async () => {
  const f = fixture();
  f.select(f.a);
  f.setAvailability([{id:1,estado:'vendida'},{id:2,estado:'disponible'}]);
  await f.refresh();
  assert.match(f.status.textContent, /A1 ya no está disponible/);
  assert.equal(f.a.checked, false);
  assert.equal(f.a.disabled, true);
  assert.equal(f.submit.disabled, true);
  await f.refresh();
  assert.match(f.status.textContent, /A1 ya no está disponible/);
  f.select(f.b);
  assert.equal(f.status.textContent, '');
  assert.equal(f.selected.textContent, 'A2');
});

test('a temporary network interruption stays quiet; persistent failure provides a retry', async () => {
  const f = fixture();
  f.setFail(true);
  await f.refresh();
  assert.equal(f.status.textContent, '');
  await f.refresh();
  assert.match(f.status.textContent, /No pudimos comprobar/);
  assert.equal(f.retry.hidden, false);
  f.setFail(false);
  await f.refresh();
  assert.equal(f.status.textContent, '');
  assert.equal(f.retry.hidden, true);
});
