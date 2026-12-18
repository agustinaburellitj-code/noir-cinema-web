/* UI-only totals and live availability via Flask. Prices and reservation are still validated by the API. */
(() => {
  const form = document.querySelector('[data-seat-selector]');
  if (!form) return;
  const inputs = [...form.querySelectorAll('[data-seat-id]')];
  const selected = document.getElementById('selected-seats');
  const total = document.getElementById('selected-total');
  const status = document.getElementById('seat-status');
  const button = form.querySelector('button[type="submit"]');
  const money = new Intl.NumberFormat('es-AR', {style: 'currency', currency: 'ARS', maximumFractionDigits: 0});
  const price = Number(form.dataset.seatPrice);
  const states = ['disponible', 'retenida', 'pago_en_proceso', 'vendida'];
  const stateText = {disponible:'disponible',retenida:'retenida',pago_en_proceso:'pago en proceso',vendida:'vendida'};
  function render() {
    const seats = inputs.filter(input => input.checked && !input.disabled);
    selected.textContent = seats.map(input => input.dataset.seatCode).join(', ') || 'Ninguna seleccionada';
    total.textContent = money.format(seats.length * price);
    button.disabled = seats.length === 0;
  }
  let polling = false;
  let submitting = false;
  async function refresh() {
    if (polling || submitting || document.hidden) return;
    polling = true;
    try {
      const response = await fetch(form.dataset.availabilityUrl, {cache:'no-store', headers:{Accept:'application/json'}});
      if (!response.ok) throw new Error('availability');
      const data = await response.json();
      if (!Array.isArray(data.butacas) || submitting) return;
      const latest = new Map(data.butacas.map(seat => [String(seat.id), seat.estado]));
      let lost = false;
      for (const input of inputs) {
        const state = latest.get(input.dataset.seatId);
        if (!states.includes(state)) continue;
        const available = state === 'disponible';
        if (!available && input.checked) {input.checked = false; lost = true;}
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
      if (counter) counter.textContent = `${availableCount} de ${inputs.length}`;
      if (lost) status.textContent = 'Una butaca seleccionada dejó de estar disponible. Elegí otra.';
      else if (!status.textContent.includes('dejó de estar disponible')) status.textContent = 'Disponibilidad actualizada.';
      render();
    } catch (_) {
      status.textContent = 'No se pudo actualizar la disponibilidad. Se volverá a intentar.';
    } finally {polling = false;}
  }
  form.addEventListener('change', render);
  form.addEventListener('submit', () => {submitting = true;});
  window.addEventListener('pageshow', () => {submitting = false; render(); refresh();});
  render();
  window.setInterval(refresh, 8000);
})();
