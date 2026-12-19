/* Enhancement only: native form controls remain the source of truth for Flask. */
(() => {
  const form = document.getElementById('candy-selection-form');
  if (!form) return;
  const count = form.querySelector('[data-candy-count]');
  const total = form.querySelector('[data-candy-total]');
  if (!count || !total) return;
  const cards = [...form.querySelectorAll('[data-candy-card]')].map(card => ({
    choice: card.querySelector('[data-candy-choice]'),
    quantity: card.querySelector('[data-candy-quantity]'),
    price: Number(card.dataset.candyPrice),
    minus: card.querySelector('[data-candy-minus]'),
    plus: card.querySelector('[data-candy-plus]')
  })).filter(card => card.choice && card.quantity);
  const money = new Intl.NumberFormat('es-AR', {style:'currency', currency:'ARS', maximumFractionDigits:0});
  const quantityOf = card => Math.max(1, Math.floor(Number(card.quantity.value) || 1));
  function render() {
    let units = 0, value = 0;
    for (const card of cards) {
      const quantity = quantityOf(card);
      card.minus.disabled = quantity <= 1;
      if (card.choice.checked) { units += quantity; value += quantity * card.price; }
    }
    count.textContent = units ? `${units} producto${units === 1 ? '' : 's'} seleccionado${units === 1 ? '' : 's'}` : 'Sin productos seleccionados';
    total.textContent = money.format(value);
  }
  for (const card of cards) {
    card.minus.addEventListener('click', () => { card.quantity.value = Math.max(1, quantityOf(card) - 1); render(); });
    card.plus.addEventListener('click', () => { card.quantity.value = quantityOf(card) + 1; card.choice.checked = true; render(); });
    card.quantity.addEventListener('input', render);
    card.quantity.addEventListener('change', () => { card.quantity.value = quantityOf(card); render(); });
    card.choice.addEventListener('change', render);
  }
  window.addEventListener('pageshow', render);
  render();
})();
