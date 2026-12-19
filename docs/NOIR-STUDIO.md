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
