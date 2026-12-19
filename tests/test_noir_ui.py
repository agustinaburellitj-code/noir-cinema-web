from unittest.mock import patch
from tests.preview_noir import app, api_get, movies


def test_noir_home_uses_original_posters_without_watermark():
    with patch('app.routes.cliente.api_get', side_effect=api_get):
        response = app.test_client().get('/')
    text = response.get_data(as_text=True)
    assert response.status_code == 200
    assert 'NOIR Cinema' in text
    assert 'studio.css' in text
    assert 'noir.css' not in text
    assert 'styles.css' not in text
    assert 'poster-horizonte-final.webp' in text
    assert 'poster-mark' not in text
    assert '/peliculas/1' in text


def test_noir_seats_keep_backend_reservation_contract():
    with patch('app.routes.cliente.api_get', side_effect=api_get):
        response = app.test_client().get('/funciones/11/butacas')
    text = response.get_data(as_text=True)
    assert response.status_code == 200
    assert 'action="/funciones/11/reservas"' in text
    assert 'name="butaca_ids"' in text
    assert 'data-seat-code="A1"' in text
    assert 'data-seat-price="6500"' in text
    assert 'id="selected-total"' in text
    assert 'data-availability-url="/funciones/11/butacas/disponibilidad"' in text
    assert 'Cache-Control' in response.headers
    assert 'no-store' in response.headers['Cache-Control']


def test_noir_poster_preserves_imported_urls():
    with app.test_request_context('/'):
        resolve = app.jinja_env.filters['noir_poster']
        assert resolve('https://example.test/movie.jpg') == 'https://example.test/movie.jpg'
        assert resolve('https://placehold.co/500x750/0b1630/ffffff?text=Horizonte+final') == '/static/Imagenes/poster-horizonte-final.webp'


def test_catalog_filters_are_inline_and_keep_existing_query():
    with patch('app.routes.cliente.api_get', side_effect=api_get):
        response = app.test_client().get('/configuracion/idioma?formato=2D&idioma=Subtitulada&local_id=1')
    text = response.get_data(as_text=True)
    assert response.status_code == 200
    assert 'data-catalog-filters' in text
    assert 'config-sidebar' not in text
    assert 'config-dismiss' not in text
    assert text.count('data-filter-dropdown') == 3
    assert 'name="idioma" value="Subtitulada" checked' in text
    assert 'name="formato" value="2D" checked' in text
    assert 'data-film-slide' in text
    assert 'hero-horizonte.webp' in text
    assert 'hero-codigo.webp' in text
    assert 'catalog_experience.js' in text


def test_empty_catalog_does_not_advertise_unavailable_films():
    from tests.preview_noir import res
    with patch('app.routes.cliente.api_get', return_value=res({'peliculas': []})):
        response = app.test_client().get('/')
    text = response.get_data(as_text=True)
    assert response.status_code == 200
    assert text.count('data-film-slide') == 3
    assert 'Comprar entradas' not in text
    assert 'No hay películas disponibles' in text
    assert 'data-film-navigation' in text


def test_seat_availability_is_quiet_until_actionable_problem():
    with patch('app.routes.cliente.api_get', side_effect=api_get):
        response = app.test_client().get('/funciones/11/butacas')
    text = response.get_data(as_text=True)
    assert 'id="seat-status" role="status" aria-live="polite"></p>' in text
    assert 'data-seat-retry hidden' in text
    assert 'La disponibilidad se actualiza automáticamente.' not in text
    assert 'Actualizar disponibilidad' not in text
    # The API still receives the real seat IDs and the original reservation endpoint.
    assert 'action="/funciones/11/reservas"' in text


def test_detail_groups_real_showtimes_by_venue_and_keeps_booking_link():
    with patch('app.routes.cliente.api_get', side_effect=api_get):
        response = app.test_client().get('/peliculas/1')
    html = response.get_data(as_text=True)
    assert response.status_code == 200
    assert 'studio.css' in html
    assert 'NOIR Cinema Centro' in html
    assert 'class="date-strip"' in html
    assert 'class="showtime"' in html
    assert '/funciones/11/butacas?nueva_compra=1' in html


def test_studio_public_assets_served_locally():
    client = app.test_client()
    for path in ('css/studio.css', 'fonts/noir-display.woff',
                 'fonts/noir-body.woff', 'Imagenes/hero-ultima.webp',
                 'Imagenes/hero-verano.webp', 'Imagenes/candy-editorial.webp'):
        assert client.get('/static/' + path).status_code == 200


def test_catalog_integrates_screen_transport_and_programme():
    with patch('app.routes.cliente.api_get', side_effect=api_get):
        response = app.test_client().get('/')
    html = response.get_data(as_text=True)
    assert response.status_code == 200
    assert 'class="premiere" data-film-carousel' in html
    assert 'data-film-progress' in html
    assert html.count('data-catalog-search') == 1
    assert 'class="catalog-heading"' in html
    assert 'class="program-action"' in html
    assert 'studio.css?v=6' in html
    assert 'catalog_experience.js?v=4' in html


def test_room_keeps_native_seats_and_adds_perspective_controls():
    with patch('app.routes.cliente.api_get', side_effect=api_get):
        html = app.test_client().get('/funciones/11/butacas').get_data(as_text=True)
    assert 'data-room-canvas' in html
    assert 'data-room-plan' in html
    assert 'data-room-mode="3d"' in html
    assert 'data-room-mode="pov"' in html
    assert 'data-room-preview aria-pressed="false" disabled' in html
    assert 'data-seat-row="A"' in html
    assert 'auditorium.js?v=2' in html
    assert 'data-room-video hidden muted loop playsinline' in html
    assert 'preview-horizonte.webm' in html
    assert 'data-room-plan aria-labelledby' in html
    assert html.count('name="butaca_ids"') == 48


def test_candy_photography_asset_is_local():
    assert app.test_client().get('/static/Imagenes/candy-menu.webp').status_code == 200
