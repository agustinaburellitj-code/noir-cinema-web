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
    assert 'studio.css?v=8' in html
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
    assert 'auditorium.js?v=3' in html
    assert 'data-room-video hidden muted loop playsinline' in html
    assert 'preview-horizonte.webm' in html
    assert 'data-room-plan aria-labelledby' in html
    assert html.count('name="butaca_ids"') == 48


def test_candy_photography_asset_is_local():
    assert app.test_client().get('/static/Imagenes/candy-menu.webp').status_code == 200


def test_catalog_links_replace_old_photo_banner():
    with patch('app.routes.cliente.api_get', side_effect=api_get):
        html = app.test_client().get('/').get_data(as_text=True)
    assert 'class="visit-link-grid"' in html
    assert 'candy-editorial.webp' not in html
    assert 'Mis entradas</strong>' in html


def test_real_candy_photos_are_served_locally_and_used():
    from tests.preview_noir import res
    photos = {'Combo NOIR': 'noir', 'Combo Dúo': 'duo', 'Pochoclos clásicos': 'popcorn',
              'Gaseosa mediana': 'cola', 'Nachos con cheddar': 'nachos', 'Chocolate': 'chocolate',
              'Café con leche': 'coffee', 'Helado individual': 'icecream'}
    products = [dict(id=i+1, nombre=name, descripcion=name, precio=1000) for i, name in enumerate(photos)]
    with patch('app.routes.cliente.api_get', return_value=res({'servicios': products})):
        response = app.test_client().get('/compras/servicios?vista=catalogo')
    assert response.status_code == 200
    html = response.get_data(as_text=True)
    for photo in photos.values():
        path = f'/static/Imagenes/candy-{photo}-photo.webp'
        assert path in html
        assert app.test_client().get(path).status_code == 200
    assert 'Fotografías ilustrativas' in html
    assert 'candy-menu.webp' not in html


def test_confirmed_purchase_has_individual_qrs_and_correct_amounts():
    from tests.preview_noir import res
    purchase = dict(id=270, estado='confirmada', funcion_id=11, total=18000,
                    total_entradas=13000, total_servicios=5000,
                    servicios=[dict(nombre='Estacionamiento', subtotal=5000)],
                    entradas=[
                        dict(id=1, butaca=dict(fila='H',numero=5), codigo_qr='QRCINE-test-entry-one', estado='emitida'),
                        dict(id=2, butaca=dict(fila='I',numero=9), codigo_qr='QRCINE-test-entry-used', estado='utilizada')])
    def mock_api(path, **kwargs):
        if path == '/compras/270':
            assert kwargs['headers']['Authorization'] == 'Bearer test-token'
            return res(purchase)
        return api_get(path, **kwargs)
    with patch('app.routes.cliente.api_get', side_effect=mock_api), app.test_client() as client:
        with client.session_transaction() as session:
            session['access_token'] = 'test-token'
        response = client.get('/compras/270/confirmacion')
    html = response.get_data(as_text=True)
    assert response.status_code == 200
    assert response.headers['Cache-Control'] == 'no-store'
    assert html.count('data:image/svg+xml;base64,') == 1
    assert 'QRCINE-test-entry-one' not in html
    assert 'QRCINE-test-entry-used' not in html
    assert 'QR de ingreso para butaca H5' in html
    assert 'No disponible para ingreso' in html
    assert 'Horizonte final' in html
    assert '$18.000' in html and '$5.000' in html
    assert 'data-print-tickets' in html

    purchase['estado'] = 'cancelada'
    with patch('app.routes.cliente.api_get', side_effect=mock_api), app.test_client() as client:
        with client.session_transaction() as session:
            session['access_token'] = 'test-token'
        cancelled = client.get('/compras/270/confirmacion').get_data(as_text=True)
    assert 'Compra cancelada' in cancelled and 'data:image/svg+xml;base64,' not in cancelled


def test_history_uses_persisted_showtime_without_public_catalog_lookup():
    from tests.preview_noir import res
    from unittest.mock import Mock
    purchase = dict(id=90, estado='confirmada', funcion_id=100, total=13000,
                    fecha_hora='2026-12-01T10:00:00-03:00',
                    funcion=dict(pelicula='Película histórica', fecha_hora='2026-12-01T19:00:00-03:00',
                                 sala='Sala 1', sucursal='NOIR Cinema Centro',
                                 poster_url='/static/Imagenes/poster-horizonte-final.webp'),
                    entradas=[dict(butaca=dict(fila='A', numero=3))])
    mock = Mock(return_value=res({'compras':[purchase]}))
    with patch('app.routes.cliente.api_get', mock), app.test_client() as client:
        with client.session_transaction() as session:
            session['access_token'] = 'test-token'
        response = client.get('/mis-entradas')
    assert response.status_code == 200 and response.headers['Cache-Control'] == 'no-store'
    text = response.get_data(as_text=True)
    assert 'Película histórica' in text and '19:00 h' in text and 'A3' in text
    assert 'No pudimos cargar tus entradas' not in text
    mock.assert_called_once_with('/compras', headers={'Authorization':'Bearer test-token','Content-Type':'application/json'})


def test_old_api_missing_public_showtime_does_not_hide_other_purchases():
    import requests
    from tests.preview_noir import res
    purchases = [dict(id=i, estado='confirmada', funcion_id=f, total=6500, fecha_hora='2026-12-01T10:00:00-03:00', entradas=[]) for i,f in [(3,99),(4,11)]]
    def mock(path, **kwargs):
        if path == '/compras':
            return res({'compras':purchases})
        if path == '/funciones/99':
            raise requests.HTTPError('Not on sale')
        return api_get(path, **kwargs)
    with patch('app.routes.cliente.api_get', side_effect=mock), app.test_client() as client:
        with client.session_transaction() as session:
            session['access_token'] = 'test-token'
        text = client.get('/mis-entradas').get_data(as_text=True)
    assert 'Función #99' in text and 'Horizonte final' in text
    assert '/compras/3/confirmacion' in text and '/compras/4/confirmacion' in text


def test_admin_shell_has_own_design_and_retains_permissions():
    from tests.preview_noir import res
    mock = lambda path, **kwargs: res({'peliculas':[], 'categorias':[], 'funciones':[], 'salas':[], 'servicios':[]})
    urls = ['/admin/peliculas','/admin/funciones','/admin/salas','/admin/servicios','/admin/estadisticas','/admin/entradas/validar']
    with patch('app.routes.admin.api_get', side_effect=mock), app.test_client() as client:
        assert client.get(urls[0]).status_code == 302
        with client.session_transaction() as session:
            session['access_token'] = 'test-token'
            session['usuario'] = {'nombre':'Demo','rol':'cliente'}
        assert client.get(urls[0]).status_code == 302
        with client.session_transaction() as session:
            session['usuario']['rol'] = 'administrador'
            session.modified = True
        for url in urls:
            response=client.get(url)
            assert response.status_code == 200, url
            text=response.get_data(as_text=True)
            assert 'admin_studio.css' in text and 'aria-current="page"' in text
            assert 'admin-sidebar' in text and 'noir.css' not in text


def test_room_inventory_names_real_branches_and_edits_only_name():
    from unittest.mock import Mock
    from tests.preview_noir import res
    rooms = dict(
        salas=[dict(id=4, local_id=1, nombre="Sala 1", filas=6, butacas_por_fila=8, capacidad=48),
               dict(id=5, local_id=9, nombre="Sala 1", filas=8, butacas_por_fila=10, capacidad=80)],
        locales=[dict(id=1, nombre="NOIR Cinema Centro", activa=True),
                 dict(id=9, nombre="NOIR Cinema Sur", activa=True),
                 dict(id=10, nombre="NOIR Cinema Oeste", activa=True)],
    )
    def response(path, **kwargs):
        if path == "/salas":
            return res(rooms)
        return res({"funciones": [], "peliculas": []})
    patch_mock = Mock(return_value=res({}))
    with patch("app.routes.admin.api_get",side_effect=response), \
         patch("app.routes.admin.api_patch",patch_mock), app.test_client() as client:
        with client.session_transaction() as session:
            session["access_token"] = "test-token"
            session["usuario"] = {"rol":"administrador"}
        page = client.get("/admin/salas").get_data(as_text=True)
        assert "NOIR Cinema Centro" in page and "NOIR Cinema Sur" in page
        assert "NOIR Cinema Oeste" in page and "Todavía no hay salas" in page
        functions = client.get("/admin/funciones").get_data(as_text=True)
        assert "NOIR Cinema Centro · Sala 1" in functions and "NOIR Cinema Sur · Sala 1" in functions
        response = client.post("/admin/salas",data={"accion":"renombrar","sala_id":4,"nombre":"Sala 2"})
        assert response.status_code == 302
    patch_mock.assert_called_once_with("/salas/4",json={"nombre":"Sala 2"},headers={"Authorization":"Bearer test-token"})


def test_missing_external_catalog_configuration_is_actionable():
    from app.routes.admin import obtener_errores_api
    from tests.preview_noir import res
    response = res({"codigo":"CATALOGO_NO_CONFIGURADO"})
    response.status_code = 503
    message = obtener_errores_api(response)[0]
    assert "MOVIES_API_KEY" in message and ".env" in message
