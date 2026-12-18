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
