// Native print dialog supports paper or Save as PDF without a third-party service.
const printTickets = document.querySelector('[data-print-tickets]');
if (printTickets) {
  printTickets.hidden = false;
  printTickets.addEventListener('click', () => window.print());
}
