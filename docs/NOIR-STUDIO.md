# NOIR / Studio

Public interface redesign for the academic cinema booking project. The Flask routes,
API, reservation contract and MySQL schema are unchanged.

## Frontend architecture
- `app/templates/studio/base.html`: independent public layout.
- `app/templates/studio/components.html`: shared actions, purchase steps and native disclosure filters.
- `app/static/css/studio.css`: design tokens, public components, responsive layouts
  and reduced-motion rules. The admin keeps its existing styles.
- `catalog_experience.js`: progressive enhancement for the carousel, search and
  inline filters. Server rendering works without JavaScript; the first film is visible.
  The featured films advance every six seconds, and manual navigation resets the
  interval without disabling playback. The progress indicator uses the same
  interval; explicit pause, reduced motion, focused slide links, and hidden tabs
  are respected.
- `seat_selection.js`: availability through Flask; updates are silent unless the
  selection conflicts or the connection fails persistently.
- Local WebP artwork and local font subsets (Bodoni Moda and Manrope under SIL OFL;
  license notices in `app/static/fonts`). No CDN dependencies.

## Preview with fixtures
From the frontend repo with its Python dependencies installed:
```sh
python -m tests.preview_noir
```
Open http://localhost:5006/ and /funciones/11/butacas. These preview data are
mocked; live checkout requires running the API and the database.

## Tests
```sh
python -m pytest tests/test_noir_ui.py tests/test_servicios.py tests/test_pago_simulado.py
node --test tests/test_seat_selection.js tests/test_catalog_experience.js
```

## Sala de proyección interactiva

La compra utiliza Three.js r170 (licencia MIT, incluida en `app/static/js/vendor/THREE-LICENSE.txt`) con WebGL2. La geometría deriva de las filas y los IDs de butacas que Flask renderiza. Los asientos tienen tapizado, apoyabrazos y portavasos modelados por partes; `InstancedMesh` reutiliza geometrías y reduce llamadas de dibujo. Luces, sombras, materiales PBR y una textura de vídeo local recrean una sala en perspectiva.

El plano nativo de butacas permanece siempre visible, permite navegación por teclado y es la única fuente de selección. Marcar un asiento mueve la cámara a una posición orientativa a la altura de los ojos; el total y la disponibilidad siguen controlados por `seat_selection.js` y la API. No se añaden endpoints ni se sustituye la retención de cinco minutos. Si WebGL no está disponible, sigue funcionando el formulario de compra.

Los cinco clips WebM son bucles ilustrativos y silenciosos generados a partir de los fondos originales de NOIR, no trailers comerciales. La reproducción puede pausarse y respeta la preferencia de movimiento reducido.

Pruebas: `node --test tests/test_auditorium.js tests/test_seat_selection.js` comprueba geometría, raycasting, encuadre, actualización de estados y contrato de selección.

Captura del frontend en Chromium con datos de demostración y una butaca elegida mediante la propia vista 3D:

![Vista virtual desde la butaca E4, plano integrado y total de entradas](noir-sala-3d.png)

## Revisión de experiencia (entradas, Candy y navegación)

- La vista desde una butaca admite giro lateral y vertical (arrastre, flechas del teclado, controles laterales y recentrado). El punto de observación permanece en la butaca seleccionada.
- La confirmación presenta una entrada digital por asiento, con QR SVG generado localmente mediante qrcode a partir del token persistido de la API; no se emiten nuevos tokens, ni se muestran QR de entradas utilizadas o canceladas. La vista tiene formato de impresión / guardar PDF.
- El catálogo de Candy utiliza fotografías de stock reales optimizadas a WebP, con fines ilustrativos (no prometen la presentación o cantidad exactas). Se retiró el banner inferior de la cartelera y se reemplazó por accesos útiles.

### Créditos de fotografías

Fotografías utilizadas bajo la [licencia Pexels](https://www.pexels.com/license/), recortadas para el catálogo NOIR:

- Combo NOIR: [Pavel Danilyuk](https://www.pexels.com/photo/a-paper-tumbler-beside-a-red-disposable-cup-with-straw-7234380/).
- Combo Dúo: [Pavel Danilyuk](https://www.pexels.com/photo/a-couple-holding-a-beverage-and-a-popcorn-while-sitting-on-the-black-seats-7234323/).
- Pochoclos: [Pexels, foto 10233958](https://www.pexels.com/photo/popcorn-in-a-clear-glass-bowl-10233958/).
- Gaseosa: [Ron Lach](https://www.pexels.com/photo/close-up-shot-of-a-soft-drink-with-ice-cubes-8879621/).
- Nachos: [Valeria Boltneva](https://www.pexels.com/photo/tray-of-chips-with-cream-1200354/).
- Chocolate: [Eva Bronzini](https://www.pexels.com/photo/close-up-shot-of-black-chocolate-6261691/).
- Café: [Kamila Bairam](https://www.pexels.com/photo/black-cup-of-cappuccino-on-table-18075768/).
- Helado: [Sarah Films](https://www.pexels.com/photo/scoop-of-ice-cream-in-metal-cup-13914948/).

Capturas de Chromium con datos de demostración (los QR de ejemplo no son entradas reales):
- [Entradas digitales](noir-entradas-digitales.png).
- [Carta Candy](noir-candy-fotografias.png).
- [Giro lateral desde una butaca](noir-vista-lateral.png).

## Panel administrativo e historial de compras

- El área de administración tiene navegación independiente, responsiva, con seis módulos: estadísticas, películas, funciones, salas, Candy y servicios, y validación de entradas. Los formularios, permisos y operaciones de la API se conservan.
- Cada entrada presenta un pase individual con película, sala, fecha, horario, butaca, identificador y QR original. El diseño de impresión evita cortar el pase.
- El historial usa los datos de la función incluidos en la compra autenticada, incluso si ya no está en la cartelera. Es compatible con la respuesta anterior del backend y muestra los datos disponibles aunque una función no pueda consultarse.
- Las capturas anteriores reflejan iteraciones previas; los cambios actuales se pueden revisar levantando el frontend y la API actualizados.
- Pruebas específicas: `pytest tests/test_noir_ui.py` en frontend y `pytest tests/test_compras_historial.py` en API.

### Gestión de salas por sucursal

La administración agrupa las salas por nombre de sucursal e informa capacidad y distribución. Permite crear una sala y modificar solamente su nombre (sin afectar butacas ni IDs existentes). El selector de funciones muestra la sucursal junto a la sala; las altas de salas no publican automáticamente películas ni funciones. También se distingue el error de configuración del catálogo externo TMDB.
