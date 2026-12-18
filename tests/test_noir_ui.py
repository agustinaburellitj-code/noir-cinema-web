from unittest.mock import patch
from tests.preview_noir import app, api_get, movies


def test_noir_home_uses_original_posters_without_watermark():
    with patch('app.routes.cliente.api_get', side_effect=api_get):
        response = app.test_client().get('/')
    text = response.get_data(as_text=True)
    assert response.status_code == 200
    assert 'NOIR Cinema' in text
    assert 'noir.css' in text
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
