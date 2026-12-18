/* UI-only totals and live availability via Flask. Prices and reservation are still validated by the API. */
(() => {
  const form = document.querySelector('[data-seat-selector]');
  if (!form) return;
  const inputs = [...form.querySelectorAll('[data-seat-id]')];
  const selected = document.getElementById('selected-seats');
  const total = document.getElementById('selected-total');
  const status = document.getElementById('seat-status');
  const button = form.querySelector('button[type="submit"]');
  const retry = form.querySelector('[data-seat-retry]');
  const money = new Intl.NumberFormat('es-AR', {style: 'currency', currency: 'ARS', maximumFractionDigits: 0});
  const price = Number(form.dataset.seatPrice);
  const states = ['disponible', 'retenida', 'pago_en_proceso', 'vendida'];
  const stateText = {disponible:'disponible',retenida:'retenida',pago_en_proceso:'pago en proceso',vendida:'vendida'};
  function render() {
    const seats = inputs.filter(input => input.checked && !input.disabled);
    const codes = seats.map(input => input.dataset.seatCode).join(', ') || 'Ninguna seleccionada';
    const formattedTotal = money.format(seats.length * price);
    if (selected.textContent !== codes) selected.textContent = codes;
    if (total.textContent !== formattedTotal) total.textContent = formattedTotal;
    button.disabled = seats.length === 0;
  }
  let polling = false;
  let submitting = false;
  let failures = 0;
  let conflict = false;
  function announce(message) { if (status.textContent !== message) status.textContent = message; }
  async function refresh() {
    if (polling || submitting || document.hidden) return;
    polling = true;
    try {
      const response = await fetch(form.dataset.availabilityUrl, {cache:'no-store', headers:{Accept:'application/json'}});
      if (!response.ok) throw new Error('availability');
      const data = await response.json();
      if (!Array.isArray(data.butacas) || submitting) return;
      const latest = new Map(data.butacas.map(seat => [String(seat.id), seat.estado]));
      const lost = [];
      for (const input of inputs) {
        const state = latest.get(input.dataset.seatId);
        if (!states.includes(state)) continue;
        const available = state === 'disponible';
        if (!available && input.checked) {input.checked = false; lost.push(input.dataset.seatCode);}
        input.disabled = !available;
        const label = input.nextElementSibling;
        for (const old of states) label.classList.remove(`state-${old}`);
        label.classList.add(`state-${state}`);
        label.classList.toggle('occupied', !available);
        label.title = `Butaca ${input.dataset.seatCode}: ${stateText[state]}`;
        const accessible = label.querySelector('.visually-hidden');
        if (accessible) accessible.textContent = `Butaca ${input.dataset.seatCode}, ${stateText[state]}`;
      }
      const availableCount = inputs.filter(input => !input.disabled).length;
      const counter = document.querySelector('[data-seat-availability]');
      if (counter && counter.textContent !== `${availableCount} de ${inputs.length}`) counter.textContent = `${availableCount} de ${inputs.length}`;
      failures = 0;
      if (retry) retry.hidden = true;
      if (lost.length) {
        conflict = true;
        announce(lost.length === 1 ? `La butaca ${lost[0]} ya no está disponible. Elegí otra.` : `Las butacas ${lost.join(', ')} ya no están disponibles. Elegí otras.`);
      } else if (!conflict) announce('');
      render();
    } catch (_) {
      failures += 1;
      if (failures >= 2) {
        if (!conflict) announce('No pudimos comprobar las butacas en este momento. Reintentando…');
        if (retry) retry.hidden = false;
      }
    } finally {polling = false;}
  }
  form.addEventListener('change', () => {
    if (conflict) { conflict = false; if (failures < 2) announce(''); }
    render();
  });
  if (retry) retry.addEventListener('click', refresh);
  form.addEventListener('submit', () => {submitting = true;});
  window.addEventListener('pageshow', () => {submitting = false; render(); refresh();});
  render();
  window.setInterval(refresh, 8000);
})();
