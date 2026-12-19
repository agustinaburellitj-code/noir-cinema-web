/* Static demo: only visual navigation; no credentials, backend, writes or charges. */
// The script runs after parsing the page and before deferred production scripts.
document.querySelectorAll('[data-hold-expiry]').forEach(el=>el.dataset.holdExpiry=new Date(Date.now()+300000).toISOString());
document.querySelectorAll('[data-payment-expiry]').forEach(el=>el.dataset.paymentExpiry=new Date(Date.now()+300000).toISOString());
window.addEventListener('DOMContentLoaded', () => {
    const toast = (message) => {
        document.querySelector('.preview-message')?.remove();
        const alert = document.createElement('div');
        alert.className = 'preview-message';alert.setAttribute('role','status');
        alert.textContent = message;document.body.append(alert);
        setTimeout(()=>alert.remove(),5000);
    };
    const sampleNotice = document.createElement('p');
    sampleNotice.className='preview-note';
    if (document.querySelector('[data-seat-selector]')) {
        sampleNotice.textContent='Probá el mapa y la vista 3D. Los pasos siguientes muestran una compra de ejemplo, sin reserva real.';
    } else if (location.pathname.includes('/demo/') || location.pathname.includes('/confirmacion/')) {
        sampleNotice.textContent='Compra ilustrativa con butacas y productos de ejemplo. Los QR no son entradas válidas.';
    } else if (location.pathname.includes('/admin/')) {
        sampleNotice.textContent='Panel ilustrativo. Podés abrir formularios y explorar las pantallas; los cambios no se guardan.';
    } else if (location.pathname.includes('/login/') || location.pathname.includes('/registro/')) {
        sampleNotice.textContent='Acceso ilustrativo. No ingreses datos personales: usá los enlaces de la demo para explorar.';
    }
    if (sampleNotice.textContent) {
        const main = document.querySelector('main');
        main?.prepend(sampleNotice);
    }
    const filter = document.querySelector('[data-catalog-filters]');
    const catalog = JSON.parse(document.getElementById('preview-catalog')?.textContent || '{}');
    const search = document.querySelector('[data-catalog-search]');
    const normalize = text => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('es');
    function filterCatalog(){
        if (!filter) return;
        const data = new FormData(filter);
        const desired = (key, value) => !data.getAll(key).length || data.getAll(key).some(x=>!x || normalize(value) === normalize(x));
        let total=0;
        document.querySelectorAll('[data-catalog-film]').forEach(film=>{
            const movie=catalog[film.dataset.title];
            const genre=movie?.generos.some(g=>desired('categoria',g === 'Suspenso' ? 'Suspenso / Thriller' : g));
            const show=movie?.funciones.some(s=>desired('local_id',String(s.local_id)) && desired('formato',s.formato) && desired('idioma',s.idioma));
            film.hidden=!(genre && show && normalize(film.dataset.title).includes(normalize(search?.value || '')));
            if (!film.hidden) total++;
        });
        document.querySelector('[data-catalog-count]').textContent = total+' película'+(total===1?'':'s');
        document.querySelector('[data-catalog-empty]').hidden=total!==0;
        filter.querySelectorAll('details').forEach(d=>d.open=false);
    }
    search?.addEventListener('input', filterCatalog);
    // Capture submissions before the original production handlers. No network POSTs.
    document.addEventListener('submit', (event)=>{
        const form=event.target;
        event.preventDefault();event.stopImmediatePropagation();
        if (form===filter) {filterCatalog(); return;}
        if (form.matches('[data-seat-selector]')) {
            if (form.querySelector('input[name="butaca_ids"]:checked')) location.href=form.action;
            return;
        }
        if (form.id==='candy-selection-form' || form.matches('.payment-actions form') ||
            (location.pathname.includes('/demo/') && form.action.includes('/pago/'))) {
            if (form.querySelector('input[name="resultado"][value="cancelado"]')) {
                location.href=document.querySelector('.preview-ribbon nav a').href;
            } else location.href=form.action;
            return;
        }
        if (form.action.endsWith('/resumen/')) { location.href=form.action; return; }
        if (location.pathname.includes('/demo/') && form.action===document.querySelector('.preview-ribbon nav a').href) {location.href=form.action;return;}
        if (location.pathname.includes('/admin/') && form.querySelector('input[name="codigo_qr"]')) {toast('Código de muestra: la validación real requiere la API.');return;}
        if (form.action.endsWith('/')) {
            toast('Vista ilustrativa: esta acción requiere la API y no guarda cambios.');
        }
    }, true);
});
