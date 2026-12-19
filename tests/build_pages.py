"""Render the real Flask/Jinja views into a safe static portfolio preview.

Run: python -m tests.build_pages --output _site --base /noir-cinema-web/
Never contacts the cinema API, TMDB, MySQL or Mailpit.
"""
from __future__ import annotations

import argparse
import copy
import html
import json
import re
import shutil
from datetime import datetime, timedelta, timezone
from pathlib import Path
from html.parser import HTMLParser
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

from tests.preview_noir import app, api_get as base_api, movies, seats, day, res

ROOT = Path(__file__).resolve().parents[1]
BASE = "/noir-cinema-web/"
OUTPUT = ROOT / "_site"
LOCALES = [
    {"id": i, "nombre": f"NOIR Cinema {nombre}", "activa": True}
    for i, nombre in enumerate(("Centro", "Norte", "Puerto"), 1)
]
ROOMS = [
    dict(id=local["id"] * 10 + n, local_id=local["id"], local_nombre=local["nombre"],
         nombre=f"Sala {n}", filas=f, butacas_por_fila=b, capacidad=f*b, activa=True)
    for local, layouts in zip(LOCALES, (((6,8),(8,10),(8,12)),((6,8),(6,8),(7,10)),((6,8),(10,12),(9,12))))
    for n, (f,b) in enumerate(layouts, 1)
]
ROOM_BY_ID = {r["id"]: r for r in ROOMS}
PRODUCTS = [
    ("Combo NOIR", "Pochoclos grandes y dos gaseosas medianas.", 14800),
    ("Combo Dúo", "Pochoclos medianos y dos gaseosas chicas.", 11200),
    ("Pochoclos clásicos", "Pochoclos acaramelados tamaño grande.", 6800),
    ("Gaseosa mediana", "Vaso de 500 ml, sabor a elección.", 4200),
    ("Nachos con cheddar", "Nachos crocantes con salsa de cheddar.", 5900),
    ("Chocolate", "Chocolate para acompañar tu función.", 3500),
    ("Café con leche", "Café recién preparado.", 3800),
    ("Helado individual", "Sabores a elección.", 4700),
    ("Estacionamiento", "Reserva por función.", 5000),
]
SERVICES = [dict(id=i, nombre=n, descripcion=d, precio=p, activo=True, disponibles=20, capacidad_maxima=20)
            for i,(n,d,p) in enumerate(PRODUCTS,1)]
CATEGORIES = [dict(id=i,nombre=m["generos"][0]) for i,m in enumerate(movies,1)]
SHOWS = {}
for movie in movies:
    movie.update(genero=movie["generos"][0], activa=True, categoria_ids=[movie["id"]])
    for i, show in enumerate(movie["funciones_disponibles"]):
        room = ROOMS[(movie["id"] + i*3) % len(ROOMS)]
        # Keep the original plan geometry in this example; bookings use only 48-seat rooms.
        room = next(r for r in ROOMS if r["local_id"] == room["local_id"] and r["capacidad"] == 48)
        show.update(local_id=room["local_id"], local_nombre=room["local_nombre"], sala_nombre=room["nombre"],
                    sala_id=room["id"], pelicula_id=movie["id"], estado="programada")
        SHOWS[show["id"]] = show

DEMO_SEATS = [dict(id=s["id"],fila=s["fila"],numero=s["numero"]) for s in seats if s["estado"] == "disponible"][:2]
EXPIRES = (datetime.now(timezone.utc) + timedelta(minutes=5)).isoformat()
CUSTOMER = dict(id=1, nombre="Visitante demo", email="demo@example.invalid", rol="cliente")
ADMIN = dict(id=2, nombre="Administrador demo", email="admin@example.invalid", rol="administrador")
FIRST_SHOW = next(iter(SHOWS))

def reservation(show_id, state="retenida"):
    return dict(id=f"demo-{show_id}", funcion_id=show_id, estado=state, expira_en=EXPIRES,
                butacas=DEMO_SEATS, compra_id=show_id if state == "pago_en_proceso" else None)

def purchase(show_id):
    show = SHOWS[show_id]
    movie = movies[show["pelicula_id"]-1]
    entries = [dict(id=show_id*100 + i, butaca=s, codigo_qr=f"NOIR-DEMO-NO-VALIDO-{show_id}-{i}", estado="emitida")
               for i,s in enumerate(DEMO_SEATS,1)]
    return dict(id=show_id, estado="confirmada", funcion_id=show_id, total=17200,
                total_entradas=13000, total_servicios=4200, fecha_hora=f"{day}T12:00:00-03:00",
                funcion=dict(pelicula=movie["titulo"],fecha_hora=show["fecha_hora"],sala=show["sala_nombre"],
                             sucursal=show["local_nombre"],poster_url=movie["poster_url"],clasificacion=movie["clasificacion"]),
                entradas=entries,servicios=[dict(nombre="Gaseosa mediana",subtotal=4200)])

def demo_api(path, **kwargs):
    if path == "/reservas/activa":
        return res({"reserva":None})
    if path.startswith("/reservas/demo-"):
        return res(reservation(int(path.split("-")[-1]), "pago_en_proceso" if PAYMENT else "retenida"))
    if path == "/servicios":
        return res({"servicios":SERVICES})
    if path == "/compras":
        return res({"compras":[purchase(FIRST_SHOW),purchase(list(SHOWS)[-1])]})
    if path.startswith("/compras/"):
        return res(purchase(int(path.rsplit("/",1)[-1])))
    if path.startswith("/funciones/") and not path.endswith("/butacas"):
        return res(SHOWS[int(path.rsplit("/",1)[-1])])
    return base_api(path, **kwargs)

def stats():
    occupancy = [dict(funcion_id=s["id"],pelicula_titulo=movies[s["pelicula_id"]-1]["titulo"],
                      sala_nombre=s["sala_nombre"],fecha_hora=s["fecha_hora"],
                      porcentaje=(24+i*2)/48*100,butacas_vendidas=24+i*2,capacidad=48)
                 for i,s in enumerate(SHOWS.values())]
    films = [dict(titulo=m["titulo"],pelicula_id=m["id"],genero=m["genero"],
                  cantidad_funciones=2,butacas_vendidas=sum(x["butacas_vendidas"] for x in occupancy[i*2:i*2+2]),
                  capacidad_total_funciones=96,porcentaje=sum(x["butacas_vendidas"] for x in occupancy[i*2:i*2+2])/96*100)
             for i,m in enumerate(movies)]
    total = sum(x["butacas_vendidas"] for x in occupancy)
    return dict(resumen=dict(entradas_vendidas=total,capacidad_total=48*len(occupancy),
                             ocupacion_promedio=total/(48*len(occupancy))*100,total_funciones=len(occupancy),
                             compras_canceladas=0,funciones_canceladas=0,franja_mas_vendida="Noche"),
                ventas_por_genero=[dict(genero=m["genero"],total_ventas=f["butacas_vendidas"]) for m,f in zip(movies,films)],
                ocupacion_por_pelicula=films,ocupacion_por_funcion=occupancy,
                franjas_horarias=[dict(franja="Tarde",entradas_vendidas=sum(x["butacas_vendidas"] for x in occupancy[::2])),
                                  dict(franja="Noche",entradas_vendidas=sum(x["butacas_vendidas"] for x in occupancy[1::2]))],
                compras_canceladas=[],funciones_canceladas=[])

def admin_api(path, **kwargs):
    data = {"/admin/peliculas":{"peliculas":movies}, "/categorias":{"categorias":CATEGORIES},
            "/funciones":{"funciones":list(SHOWS.values())}, "/salas":{"salas":ROOMS,"locales":LOCALES},
            "/servicios":{"servicios":SERVICES}, "/admin/estadisticas":stats()}
    if path not in data:
        raise AssertionError(f"Unexpected admin API request: {path}")
    return res(copy.deepcopy(data[path]))

PUBLIC = {"/":"", "/sucursales":"sucursales/", "/preguntas-frecuentes":"preguntas-frecuentes/",
          "/terminos-y-condiciones":"terminos-y-condiciones/", "/mis-entradas":"mis-entradas/",
          "/login":"login/", "/registro":"registro/", "/perfil":"mis-entradas/"}
ADMIN_PAGES = {f"/admin/{name}":f"admin/{name}/" for name in
               ("peliculas","funciones","salas","servicios","estadisticas","entradas/validar")}
MAPPED = PUBLIC | ADMIN_PAGES
MAPPED.update({f"/peliculas/{m['id']}":f"peliculas/{m['id']}/" for m in movies})
MAPPED.update({f"/funciones/{s}/butacas":f"funciones/{s}/butacas/" for s in SHOWS})
MAPPED.update({f"/compras/{s}/confirmacion":f"compras/{s}/confirmacion/" for s in SHOWS})

def route_link(value, current_show=None):
    """Resolve each rendered Flask URL to a generated HTML directory or static file."""
    value = html.unescape(value)
    parsed = urlsplit(value)
    path, params = parsed.path, parse_qs(parsed.query)
    if path.startswith("/static/"):
        return BASE + path.lstrip("/") + ("?" + parsed.query if parsed.query else "")
    show_id = current_show or FIRST_SHOW
    reserva = params.get("reserva_id", [""])[0]
    if reserva.startswith("demo-") and reserva[5:].isdigit():
        show_id = int(reserva[5:])
    if path == "/compras/servicios":
        target = f"demo/{show_id}/candy/" if reserva else "candy/"
    elif path == "/compras/resumen":
        target = f"demo/{show_id}/resumen/"
    elif path == "/compras/confirmar":
        target = f"demo/{show_id}/pago/"
    elif re.match(r"/funciones/\d+/reservas$", path):
        target = f"demo/{path.split('/')[2]}/candy/"
    elif re.match(r"/funciones/\d+/butacas/disponibilidad$",path):
        target = f"funciones/{path.split('/')[2]}/butacas/disponibilidad.json"
    elif re.match(r"/reservas/demo-\d+/pago-pendiente$",path):
        target = f"demo/{path.split('/')[2][5:]}/pago/"
    elif re.match(r"/reservas/demo-\d+/pago-simulado$",path):
        target = f"compras/{path.split('/')[2][5:]}/confirmacion/"
    elif path.startswith("/reservas/") or path == "/logout":
        target = ""
    elif path in MAPPED:
        target = MAPPED[path]
    elif path.startswith("/admin/"):
        # Admin forms are examples only, and their submissions are stopped in JS.
        target = "admin/" + path.split("/")[2] + "/"
    elif path.startswith("/configuracion/"):
        target = ""
    else:
        target = "login/" if path == "/recuperar-password" else ""
    return BASE + target + ("#" + parsed.fragment if parsed.fragment else "")

ATTR = re.compile(r'(?P<start>\b(?:href|src|action|poster|data-[\w-]+)=(?P<quote>["\']))(?P<url>/(?!/)[^"\']*)(?P=quote)')
STYLE_URL = re.compile(r"""url\((?P<quote>["']?)(?P<url>/static/[^)'" ]+)(?P=quote)\)""")
PAYMENT = False

def decorate(body, path, show_id=None):
    body = ATTR.sub(lambda m: m["start"]+html.escape(route_link(m["url"],show_id),quote=True)+m["quote"],body)
    body = STYLE_URL.sub(lambda m: "url("+m["quote"]+route_link(m["url"],show_id)+m["quote"]+")",body)
    admin = path.startswith("/admin/")
    order = "panel" if admin else "cine"
    banner = f'''<aside class="preview-ribbon" aria-label="Modo demostración">
        <div><strong>NOIR · DEMO</strong><span>Datos ilustrativos · Sin operaciones reales</span></div>
        <nav aria-label="Navegación de la demo">
            <a href="{BASE}">Cartelera</a><a href="{BASE}funciones/{FIRST_SHOW}/butacas/">Sala 3D</a>
            <a href="{BASE}demo/{FIRST_SHOW}/resumen/">Compra demo</a>
            <a href="{BASE}admin/estadisticas/">Panel demo</a>
        </nav></aside>'''
    extra = f'<link rel="stylesheet" href="{BASE}preview.css">'
    body = body.replace("</head>",extra+"</head>",1)
    body = re.sub(r'(<body\b[^>]*>)',r'\1'+banner,body,count=1)
    if "/demo/" in path or path.startswith("/compras/") or path.startswith("/reservas/"):
        body = body.replace("Tu compra está confirmada.", "Esta entrada es una muestra sin validez.",1)
    if path in {"/login","/registro"}:
        # No personal data in a portfolio demo, even if JS is disabled.
        body = re.sub(r'(<input\b)(?![^>]*\btype="hidden")',r'\1 disabled',body)
    if path == "/":
        filters = {m["titulo"]: {"generos": m["generos"], "funciones": m["funciones_disponibles"]} for m in movies}
        catalog = json.dumps(filters, ensure_ascii=False).replace("<", "\\u003c")
        body = body.replace("</body>", f'<script type="application/json" id="preview-catalog">{catalog}</script></body>',1)
    body = body.replace("</body>", f'<script src="{BASE}preview.js"></script></body>',1)
    return body.replace("<body ",f'<body data-preview="{order}" ',1)

def write_html(client, path, dest, *, role=None, show_id=None, payment=False):
    global PAYMENT
    PAYMENT = payment
    with client.session_transaction() as session:
        session.clear()
        if role:
            session["usuario"] = ADMIN if role == "admin" else CUSTOMER
            session["access_token"] = "preview-mock-only"
    result = client.get(path)
    if result.status_code != 200:
        raise RuntimeError(f"{path}: {result.status_code}, {result.headers.get('Location')}")
    content = decorate(result.get_data(as_text=True),path,show_id)
    file = OUTPUT / dest / "index.html"
    file.parent.mkdir(parents=True,exist_ok=True)
    file.write_text(content,encoding="utf-8")
    print(f"  {path} -> {file.relative_to(OUTPUT)}")

def build():
    if OUTPUT.exists():
        if not (OUTPUT / ".nojekyll").is_file():
            raise RuntimeError("Refusing to replace a directory that is not a Pages build")
        shutil.rmtree(OUTPUT)
    OUTPUT.mkdir(parents=True)
    shutil.copytree(ROOT/"app/static",OUTPUT/"static")
    shutil.copyfile(ROOT/"tests/pages_preview.js",OUTPUT/"preview.js")
    shutil.copyfile(ROOT/"tests/pages_preview.css",OUTPUT/"preview.css")
    (OUTPUT/".nojekyll").touch()
    with patch("app.routes.cliente.api_get",side_effect=demo_api), patch("app.routes.admin.api_get",side_effect=admin_api), app.test_client() as c:
        for path,dest in PUBLIC.items():
            if path == "/perfil":
                continue
            write_html(c,path,dest,role="customer" if path=="/mis-entradas" else None)
        write_html(c,"/compras/servicios?vista=catalogo","candy/")
        for movie in movies:
            write_html(c,f"/peliculas/{movie['id']}",MAPPED[f"/peliculas/{movie['id']}"])
        for show_id in SHOWS:
            write_html(c,f"/funciones/{show_id}/butacas",MAPPED[f"/funciones/{show_id}/butacas"],show_id=show_id)
            availability = OUTPUT/f"funciones/{show_id}/butacas/disponibilidad.json"
            availability.write_text(json.dumps({"butacas":seats,"total_butacas":len(seats),
                                                 "butacas_libres":sum(s["estado"]=="disponible" for s in seats)}),encoding="utf-8")
            write_html(c,f"/compras/servicios?reserva_id=demo-{show_id}",f"demo/{show_id}/candy/",role="customer",show_id=show_id)
            write_html(c,f"/compras/resumen?reserva_id=demo-{show_id}&servicio_ids=4&cantidad_4=1",f"demo/{show_id}/resumen/",role="customer",show_id=show_id)
            write_html(c,f"/reservas/demo-{show_id}/pago-pendiente",f"demo/{show_id}/pago/",role="customer",show_id=show_id,payment=True)
            write_html(c,f"/compras/{show_id}/confirmacion",MAPPED[f"/compras/{show_id}/confirmacion"],role="customer",show_id=show_id)
        for path,dest in ADMIN_PAGES.items():
            write_html(c,path,dest,role="admin")
    verify_links()
    print(f"Built {len(list(OUTPUT.rglob('index.html')))} pages with synthetic data.")

def verify_links():
    """Fail the deployment rather than publish a broken navigation or missing asset."""
    from urllib.parse import unquote
    class Checker(HTMLParser):
        def handle_starttag(self, tag, attrs):
            for key, value in attrs:
                if not value or (key not in ("src", "href", "action", "poster") and not key.startswith("data-")):
                    continue
                if not value.startswith("/") or value.startswith("//"):
                    continue
                url = urlsplit(value).path
                if not url.startswith(BASE):
                    raise RuntimeError(f"URL outside Pages base: {url}")
                target = OUTPUT / unquote(url[len(BASE):])
                if target.is_dir():
                    target /= "index.html"
                if not target.exists():
                    raise RuntimeError(f"Missing Pages resource: {url}")
    for page in OUTPUT.rglob("index.html"):
        Checker().feed(page.read_text(encoding="utf-8"))

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output",type=Path,default=OUTPUT)
    parser.add_argument("--base",default=BASE)
    options = parser.parse_args()
    OUTPUT = options.output.resolve()
    BASE = "/" + options.base.strip("/") + "/" if options.base.strip("/") else "/"
    if OUTPUT == ROOT or OUTPUT == ROOT.parent or ROOT.is_relative_to(OUTPUT):
        parser.error("Output must not contain the source directory")
    build()
