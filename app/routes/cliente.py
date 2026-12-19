import secrets
from collections import defaultdict
from datetime import datetime, timedelta

import requests
from flask import (
    Blueprint,
    current_app,
    flash,
    jsonify,
    redirect,
    render_template,
    request,
    session,
    url_for,
)

from app.services.ticket_qr import ticket_qr_data_uri

from app.services.api_client import (
    api_delete,
    api_get,
    api_patch,
    api_post,
    codigo_error_api,
)

cliente_bp = Blueprint("cliente", __name__) 

# Pantallas del proceso de compra que el navegador no debe guardar en su
# historial: al volver atrás, Flask tiene que revalidar la selección.
PANTALLAS_DE_COMPRA = {
    "cliente.seleccionar_butacas",
    "cliente.seleccionar_servicios",
    "cliente.resumen_compra",
    "cliente.pago_pendiente",
    "cliente.confirmacion_compra",
    "cliente.mis_entradas",
}


@cliente_bp.after_request
def evitar_cache_en_compra(respuesta):
    if request.endpoint in PANTALLAS_DE_COMPRA:
        respuesta.headers["Cache-Control"] = "no-store"
    return respuesta


MENSAJES_DE_COMPRA = {
    "BUTACA_NO_DISPONIBLE": "Una de las butacas elegidas ya no está disponible. Elegí otra.",
    "BUTACA_NO_ENCONTRADA": "Una de las butacas elegidas ya no está disponible. Elegí otra.",
    "COMPRA_YA_CANCELADA": "Esta compra ya fue cancelada.",
    "COMPRA_YA_CONFIRMADA": "Esta compra ya fue confirmada.",
    "ENTRADA_YA_UTILIZADA": "No podés cancelar la compra porque ya se usó una de sus entradas.",
    "ESTACIONAMIENTO_AGOTADO": (
        "Ya no hay suficientes lugares de estacionamiento. Revisá la cantidad elegida."
    ),
    "FUNCION_NO_DISPONIBLE": "Esta función ya no admite compras. Elegí otra función.",
    "FUNCION_NO_ENCONTRADA": "No encontramos la función elegida. Elegí otra función.",
    "LIMITE_ESTACIONAMIENTO_EXCEDIDO": "Podés reservar hasta un lugar de estacionamiento por entrada.",
    "PAGO_EN_PROCESO": "Volvé al pago pendiente para cancelar la compra.",
    "PAGO_FINALIZADO": "Este pago ya finalizó.",
    "PAGO_NO_INICIADO": "Volvé al resumen para iniciar el pago.",
    "PAGO_YA_INICIADO": "Ya tenés un pago pendiente para esta reserva.",
    "PLAZO_CANCELACION_VENCIDO": "Podés cancelar la compra hasta una hora antes de la función.",
    "RESERVA_VENCIDA": "Tu reserva venció. Elegí tus butacas nuevamente.",
    "SERVICIO_INACTIVO": (
        "Uno de los productos elegidos ya no está disponible. Revisá tu selección."
    ),
    "SERVICIO_NO_ENCONTRADO": (
        "Uno de los productos elegidos ya no está disponible. Revisá tu selección."
    ),
}


def _mensaje_error_compra(respuesta, mensaje_predeterminado):
    return MENSAJES_DE_COMPRA.get(codigo_error_api(respuesta), mensaje_predeterminado)


def _cargar_contexto_funcion(funcion_id):
    """Consulta función y película para no repetir datos temporales en vistas."""
    respuesta_funcion = api_get(f"/funciones/{funcion_id}")
    respuesta_funcion.raise_for_status()
    funcion_api = respuesta_funcion.json()

    respuesta_pelicula = api_get(
        f"/peliculas/{funcion_api['pelicula_id']}"
    )
    respuesta_pelicula.raise_for_status()
    pelicula = respuesta_pelicula.json()

    fecha_hora = datetime.fromisoformat(funcion_api["fecha_hora"])
    funcion_publicada = next(
        (
            item
            for item in pelicula.get("funciones_disponibles", [])
            if item["id"] == funcion_id
        ),
        {},
    )

    return {
        "id": funcion_id,
        "pelicula_id": funcion_api["pelicula_id"],
        "pelicula": pelicula["titulo"],
        "clasificacion": pelicula.get("clasificacion", ""),
        "poster_url": pelicula.get("poster_url"),
        "fecha": fecha_hora.strftime("%d/%m/%Y"),
        "hora": fecha_hora.strftime("%H:%M"),
        "hora_fin_estacionamiento": (
            fecha_hora + timedelta(hours=3)
        ).strftime("%H:%M"),
        "sucursal": funcion_publicada.get("local_nombre", "NOIR Cinema"),
        "sala": funcion_publicada.get(
            "sala_nombre", f"Sala {funcion_api['sala_id']}"
        ),
        "precio": int(funcion_api["precio"]),
    }


def _contexto_compra(compra, cache=None):
    """Prefer authenticated purchase metadata; tolerate older API versions."""
    datos = compra.get("funcion")
    if isinstance(datos, dict) and datos.get("pelicula"):
        try:
            fecha_hora = datetime.fromisoformat(datos["fecha_hora"])
            return {
                **datos,
                "fecha": fecha_hora.strftime("%d/%m/%Y"),
                "hora": fecha_hora.strftime("%H:%M"),
            }
        except (KeyError, TypeError, ValueError):
            current_app.logger.info("Fecha de función no disponible para compra %s", compra.get("id"))
    funcion_id = compra.get("funcion_id")
    if cache is not None and funcion_id in cache:
        return cache[funcion_id]
    contexto = None
    try:
        if funcion_id:
            contexto = _cargar_contexto_funcion(funcion_id)
    except (requests.exceptions.RequestException, KeyError, TypeError, ValueError):
        current_app.logger.info("Función histórica %s fuera de cartelera", funcion_id)
    if cache is not None:
        cache[funcion_id] = contexto
    return contexto


def _agrupar_butacas_por_fila(butacas):
    """Ordena la respuesta plana de la API para renderizar una fila por vez."""
    filas = defaultdict(list)

    for butaca in butacas:
        estado = butaca["estado"]
        filas[butaca["fila"]].append(
            {
                "id": butaca["id"],
                "fila": butaca["fila"],
                "numero": butaca["numero"],
                "estado": estado,
                "disponible": estado == "disponible",
            }
        )

    return [
        sorted(filas[fila], key=lambda butaca: butaca["numero"])
        for fila in sorted(filas)
    ]


def _consultar_reserva(reserva_id):
    token = session.get("access_token")
    if not token:
        return None
    return api_get(
        f"/reservas/{reserva_id}",
        headers={"Authorization": f"Bearer {token}"},
    )


def _recordar_reserva_activa(reserva, etapa, continuar_url):
    recordada = {
        "id": reserva["id"],
        "etapa": etapa,
        "continuar_url": continuar_url,
    }
    if reserva.get("funcion_id") is not None:
        recordada["funcion_id"] = reserva["funcion_id"]
    session["reserva_activa"] = recordada


def _cargar_compra_pendiente():
    token = session.get("access_token")
    if not token:
        return None

    try:
        respuesta = api_get(
            "/reservas/activa",
            headers={"Authorization": f"Bearer {token}"},
        )
    except requests.exceptions.RequestException:
        current_app.logger.exception("No fue posible consultar la reserva activa")
        return None

    if respuesta.status_code == 401:
        session.clear()
        return None
    if not respuesta.ok:
        return None

    reserva = respuesta.json().get("reserva")
    if not reserva:
        session.pop("reserva_activa", None)
        session.pop("ultimo_pago", None)
        return None

    if reserva["estado"] == "pago_en_proceso":
        continuar_url = url_for(
            "cliente.pago_pendiente",
            reserva_id=reserva["id"],
        )
        etapa = "pago"
    else:
        recordada = session.get("reserva_activa") or {}
        continuar_url = recordada.get("continuar_url")
        if (
            recordada.get("id") != reserva["id"]
            or not isinstance(continuar_url, str)
            or not continuar_url.startswith("/")
        ):
            continuar_url = url_for(
                "cliente.seleccionar_servicios",
                reserva_id=reserva["id"],
            )
        etapa = recordada.get("etapa", "servicios")

    _recordar_reserva_activa(reserva, etapa, continuar_url)
    return {**reserva, "continuar_url": continuar_url}


# Conserva los filtros seleccionados al navegar entre las pantallas.
def obtener_filtros():
    filtros = {
        nombre: request.args.get(nombre, "").strip()
        for nombre in ("local_id", "fecha", "genero")
    }

    for campo in ("formato", "idioma", "categoria"):
        filtros[campo] = [
            valor.strip()
            for valor in request.args.getlist(campo)
            if valor.strip()
        ]

    return filtros

def obtener_headers():
    token = session.get("access_token", "")
    return {
        "Authorization": f"Bearer {token}",
        "Content-Type": "application/json"
    }


@cliente_bp.app_context_processor
def contexto_filtros():
    def url_con_filtros(endpoint, **cambios):
        filtros = obtener_filtros()
        filtros.update(cambios)
        parametros = {
            clave: valor
            for clave, valor in filtros.items()
            if valor
        }
        return url_for(endpoint, **parametros)

    return {"url_con_filtros": url_con_filtros}


@cliente_bp.get("/")
def cartelera():
    return renderizar_cartelera("cliente/cartelera.html")


def renderizar_cartelera(template):
    peliculas = []
    error = None

    local_id = request.args.get("local_id", "").strip()

    locales = [
        {"id": 1, "nombre": "NOIR Cinema Centro"},
        {"id": 2, "nombre": "NOIR Cinema Norte"},
        {"id": 3, "nombre": "NOIR Cinema Puerto"}
    ]

    parametros = {}

    if local_id:
        parametros["local_id"] = local_id

    filtros = obtener_filtros()
    for campo in ("formato", "idioma", "categoria"):
        if filtros[campo]:
            parametros[campo] = filtros[campo]

    try:
        respuesta = api_get("/cartelera", params=parametros)
        respuesta.raise_for_status()

        datos = respuesta.json()
        peliculas = datos.get("peliculas", [])

    except requests.exceptions.RequestException:
        current_app.logger.exception(
            "Error al consultar la cartelera"
        )
        error = "No se pudo cargar la cartelera."

    generos = []

    for pelicula in peliculas:
        for genero in pelicula.get("generos", []):
            if genero not in generos:
                generos.append(genero)

    compra_pendiente = _cargar_compra_pendiente()

    return render_template(
        template,
        peliculas=peliculas,
        estrenos=[],
        generos=generos,
        error=error,
        local_id=local_id,
        locales=locales,
        compra_pendiente=compra_pendiente,
    )


@cliente_bp.get("/peliculas/<int:pelicula_id>")
def detalle_pelicula(pelicula_id):
    pelicula = None
    funciones = []
    fechas_disponibles = []
    error = None
    filtros = obtener_filtros()
    locales = []

    local_id = request.args.get("local_id", "").strip()
    fecha_seleccionada = request.args.get("fecha", "").strip()

    try:
        respuesta = api_get(f"/cartelera/{pelicula_id}")
        respuesta.raise_for_status()

        pelicula = respuesta.json()
        funciones_disponibles = pelicula.get("funciones_disponibles", [])

        locales_por_id = {}
        for funcion in funciones_disponibles:
            funcion_local_id = funcion["local_id"]
            locales_por_id[funcion_local_id] = {
                "id": funcion_local_id,
                "nombre": funcion["local_nombre"],
            }

        locales = sorted(locales_por_id.values(), key=lambda local: local["nombre"])

        for funcion in funciones_disponibles:
            if (
                filtros["local_id"]
                and str(funcion["local_id"]) != filtros["local_id"]
            ):
                continue

            if (
                filtros["formato"]
                and funcion.get("formato") not in filtros["formato"]
            ):
                continue

            if (
                filtros["idioma"]
                and funcion.get("idioma") not in filtros["idioma"]
            ):
                continue

            funciones.append(funcion)
        
        hoy = datetime.now().date()
        limite = hoy + timedelta(days=7)

        funciones_filtradas = []

        for funcion in funciones:
            fecha_hora = datetime.fromisoformat(
                funcion["fecha_hora"]
            )

            fecha_funcion = fecha_hora.date()

            if hoy <= fecha_funcion <= limite:
                funcion["fecha"] = fecha_hora.strftime("%d/%m/%Y")
                funcion["hora"] = fecha_hora.strftime("%H:%M")

                funciones_filtradas.append(funcion)

                fecha_iso = fecha_funcion.isoformat()

                if fecha_iso not in fechas_disponibles:
                    fechas_disponibles.append(fecha_iso)

        funciones = funciones_filtradas

        fechas_disponibles.sort()

        if not fecha_seleccionada:
            fecha_seleccionada = hoy.isoformat()

        if fecha_seleccionada not in fechas_disponibles:
            if fechas_disponibles:
                fecha_seleccionada = fechas_disponibles[0]
            else:
                fecha_seleccionada = ""

        if fecha_seleccionada:
            funciones = [
                funcion for funcion in funciones
                if funcion["fecha_hora"][:10] == fecha_seleccionada
            ]
            
    except requests.exceptions.HTTPError as error_api:
        current_app.logger.exception(
            "Error al consultar el detalle de la película"
        )

        if error_api.response.status_code == 404:
            error = "No se encontró la película solicitada."
        else:
            error = "No se pudo cargar el detalle de la película."

    except requests.exceptions.RequestException:
        current_app.logger.exception(
            "Error al conectar con la API"
        )
        error = "No se pudo cargar el detalle de la película. Intentá nuevamente."

    return render_template(
        "cliente/detalle_pelicula.html",
        pelicula=pelicula,
        funciones=funciones,
        fechas_disponibles=fechas_disponibles,
        fecha_seleccionada=fecha_seleccionada,
        local_id=local_id,
        error=error,
        filtros=filtros,
        locales=locales,
    )


@cliente_bp.get("/funciones/<int:funcion_id>/butacas")
def seleccionar_butacas(funcion_id):
    # Flask obtiene la función, la película y la disponibilidad desde la API.
    # El navegador solo recibe el HTML ya renderizado; no utiliza fetch.
    funcion = {"id": funcion_id, "pelicula_id": 1}
    butacas = []
    total_butacas = 0
    butacas_libres = 0
    error = None

    ultima = session.get("ultima_compra")

    if ultima and ultima.get("funcion_id") == funcion_id:
        if request.args.get("nueva_compra") == "1":
            session.pop("ultima_compra", None)
        else:
            return redirect(
                url_for(
                    "cliente.confirmacion_compra",
                    compra_id=ultima["compra_id"]
                )
            )


    try:
        funcion = _cargar_contexto_funcion(funcion_id)
        respuesta = api_get(f"/funciones/{funcion_id}/butacas")

        if respuesta.status_code == 404:
            error = "No se encontró la función seleccionada."
        else:
            respuesta.raise_for_status()
            datos = respuesta.json()
            butacas_api = datos.get("butacas", [])
            butacas = _agrupar_butacas_por_fila(butacas_api)
            total_butacas = datos.get("total_butacas", len(butacas_api))
            butacas_libres = datos.get(
                "butacas_libres",
                sum(
                    butaca["estado"] == "disponible"
                    for butaca in butacas_api
                ),
            )
    except requests.exceptions.HTTPError as error_http:
        if error_http.response is not None and error_http.response.status_code == 404:
            error = "No se encontró la función seleccionada."
        else:
            error = "No se pudo cargar la información de la función."
    except requests.exceptions.RequestException:
        current_app.logger.exception(
            "No fue posible consultar las butacas de la función %s",
            funcion_id,
        )
        error = "No pudimos cargar las butacas. Intentá nuevamente."
    except (KeyError, StopIteration, TypeError, ValueError):
        current_app.logger.exception(
            "La API devolvió datos de butacas con un formato inválido"
        )
        error = "No pudimos cargar las butacas. Intentá nuevamente."

    return render_template(
        "cliente/seleccionar_butacas.html",
        funcion=funcion,
        butacas=butacas,
        total_butacas=total_butacas,
        butacas_libres=butacas_libres,
        error=error,
    )


@cliente_bp.post("/funciones/<int:funcion_id>/reservas")
def retener_butacas(funcion_id):
    butaca_ids = request.form.getlist("butaca_ids", type=int)
    if not butaca_ids:
        flash("Seleccioná al menos una butaca para continuar.", "error")
        return redirect(
            url_for("cliente.seleccionar_butacas", funcion_id=funcion_id)
        )

    token = session.get("access_token")
    if not token:
        flash("Iniciá sesión para retener tus butacas durante cinco minutos.", "error")
        return redirect(
            url_for(
                "auth.login",
                next=url_for("cliente.seleccionar_butacas", funcion_id=funcion_id),
            )
        )

    try:
        respuesta = api_post(
            f"/funciones/{funcion_id}/reservas",
            json={"butaca_ids": butaca_ids},
            headers={"Authorization": f"Bearer {token}"},
        )
    except requests.exceptions.RequestException:
        flash("No pudimos reservar tus butacas. Intentá nuevamente.", "error")
        return redirect(
            url_for("cliente.seleccionar_butacas", funcion_id=funcion_id)
        )

    if respuesta.status_code in {200, 201}:
        reserva = respuesta.json()
        continuar_url = url_for(
            "cliente.seleccionar_servicios",
            reserva_id=reserva["id"],
        )
        _recordar_reserva_activa(reserva, "servicios", continuar_url)
        return redirect(continuar_url)
    if respuesta.status_code == 401:
        session.clear()
        return redirect(
            url_for(
                "auth.login",
                next=url_for("cliente.seleccionar_butacas", funcion_id=funcion_id),
            )
        )

    flash(
        _mensaje_error_compra(
            respuesta,
            "No pudimos reservar tus butacas. Intentá nuevamente.",
        ),
        "error",
    )
    return redirect(url_for("cliente.seleccionar_butacas", funcion_id=funcion_id))


@cliente_bp.get("/funciones/<int:funcion_id>/butacas/disponibilidad")
def disponibilidad_butacas(funcion_id):
    try:
        respuesta = api_get(f"/funciones/{funcion_id}/butacas")
        return jsonify(respuesta.json()), respuesta.status_code
    except (requests.exceptions.RequestException, ValueError):
        return jsonify({"mensaje": "No se pudo actualizar la disponibilidad."}), 503


@cliente_bp.get("/compras/servicios")
def seleccionar_servicios():
    vista_catalogo = request.args.get("vista") == "catalogo"
    reserva_id = (
        ""
        if vista_catalogo
        else request.args.get("reserva_id", "").strip()
    )
    servicio_ids = request.args.getlist("servicio_ids", type=int)
    cantidades = {
        servicio_id: max(
            1,
            request.args.get(f"cantidad_{servicio_id}", 1, type=int),
        )
        for servicio_id in servicio_ids
    }
    productos = []
    estacionamiento = None
    error = None
    reserva = None
    estilos = (
        "candy-combo",
        "candy-duo",
        "candy-popcorn",
        "candy-drink",
        "candy-nachos",
        "candy-chocolate",
        "candy-coffee",
        "candy-icecream",
    )

    # El navegador no consulta el backend. Flask frontend usa requests en
    # api_get(), recibe el JSON y recién entonces renderiza el HTML con Jinja.
    if not vista_catalogo and not reserva_id:
        reserva_recordada = session.get("reserva_activa") or {}
        reserva_id = reserva_recordada.get("id", "").strip()
    if not vista_catalogo and not reserva_id:
        pendiente = _cargar_compra_pendiente()
        if pendiente:
            reserva_id = pendiente.get("id", "").strip()

    try:
        if reserva_id:
            respuesta_reserva = _consultar_reserva(reserva_id)
            if respuesta_reserva is None:
                return redirect(url_for("auth.login", next=request.full_path))
            if respuesta_reserva.status_code == 410:
                session.pop("reserva_activa", None)
                flash("Tu reserva venció. Elegí las butacas nuevamente.", "error")
                return redirect(url_for("cliente.cartelera"))
            if respuesta_reserva.status_code == 404:
                session.pop("reserva_activa", None)
                reserva_id = ""
            else:
                respuesta_reserva.raise_for_status()
                reserva = respuesta_reserva.json()
                _recordar_reserva_activa(
                    reserva,
                    "servicios",
                    request.full_path.rstrip("?"),
                )
        respuesta = api_get("/servicios")
        respuesta.raise_for_status()
        servicios = respuesta.json().get("servicios", [])
        servicios_candy = []
        for servicio in servicios:
            if (
                servicio.get("activo", True)
                and servicio["nombre"].strip().lower() == "estacionamiento"
            ):
                estacionamiento = {
                    **servicio,
                    "id": int(servicio["id"]),
                    "precio": int(servicio["precio"]),
                    "disponibles": int(servicio.get("disponibles", 20)),
                    "capacidad_maxima": int(servicio.get("capacidad_maxima", 20)),
                }
            elif servicio.get("activo", True):
                servicios_candy.append(servicio)

        productos = [
            {
                **servicio,
                "categoria": "Candy",
                "marca": "".join(
                    palabra[0] for palabra in servicio["nombre"].split()
                )[:4].upper(),
                "estilo": estilos[indice % len(estilos)],
            }
            for indice, servicio in enumerate(servicios_candy)
        ]
    except requests.exceptions.RequestException:
        current_app.logger.exception("No fue posible cargar el catálogo de Candy")
        error = "No pudimos cargar los productos de Candy. Intentá nuevamente."
    except (AttributeError, KeyError, TypeError, ValueError):
        current_app.logger.exception("La API devolvió servicios inválidos")
        error = "No pudimos cargar los productos de Candy. Intentá nuevamente."

    resumen_url = url_for(
        "cliente.resumen_compra",
        reserva_id=reserva_id,
    )

    return render_template(
        "cliente/seleccionar_servicios.html",
        categorias=["Todos los productos"],
        productos=productos,
        estacionamiento=estacionamiento,
        resumen_url=resumen_url,
        reserva_id=reserva_id,
        reserva=reserva,
        servicio_ids=servicio_ids,
        cantidades=cantidades,
        error=error,
        en_compra=reserva is not None,
    )


@cliente_bp.get("/compras/resumen")
def resumen_compra():
    reserva_id = request.args.get("reserva_id", "").strip()
    servicio_ids = request.args.getlist("servicio_ids", type=int)
    funcion_id = None

    if not reserva_id:
        reserva_recordada = session.get("reserva_activa") or {}
        reserva_id = reserva_recordada.get("id", "").strip()
    if not reserva_id:
        pendiente = _cargar_compra_pendiente()
        if pendiente:
            reserva_id = pendiente.get("id", "").strip()

    if not reserva_id:
        flash("Seleccioná una función y retené tus butacas para continuar al resumen.", "error")
        return redirect(url_for("cliente.cartelera"))

    try:
        respuesta_reserva = _consultar_reserva(reserva_id)
        if respuesta_reserva is None:
            return redirect(url_for("auth.login", next=request.full_path))
        if respuesta_reserva.status_code == 410:
            flash("Tu reserva venció. Elegí las butacas nuevamente.", "error")
            return redirect(url_for("cliente.cartelera"))
        respuesta_reserva.raise_for_status()
        reserva = respuesta_reserva.json()
        if reserva["estado"] == "vendida" and reserva.get("compra_id"):
            return redirect(
                url_for(
                    "cliente.confirmacion_compra",
                    compra_id=reserva["compra_id"],
                )
            )
        funcion_id = int(reserva["funcion_id"])
        funcion = _cargar_contexto_funcion(funcion_id)
        respuesta_servicios = api_get(
            "/servicios",
            params={"funcion_id": funcion_id},
        )
        respuesta_servicios.raise_for_status()
        servicios_api = respuesta_servicios.json().get("servicios", [])
    except requests.exceptions.RequestException:
        flash("No pudimos cargar el resumen de tu compra. Intentá nuevamente.", "error")
        return redirect(
            url_for("cliente.seleccionar_butacas", funcion_id=funcion_id)
            if funcion_id is not None
            else url_for("cliente.cartelera")
        )
    except (KeyError, TypeError, ValueError):
        flash("No pudimos cargar el resumen de tu compra. Intentá nuevamente.", "error")
        return redirect(
            url_for("cliente.seleccionar_butacas", funcion_id=funcion_id)
            if funcion_id is not None
            else url_for("cliente.cartelera")
        )

    butacas_seleccionadas = [
        {
            "id": int(butaca["id"]),
            "codigo": f"{butaca['fila']}{butaca['numero']}",
            "precio": funcion["precio"],
        }
        for butaca in reserva["butacas"]
    ]
    servicios_disponibles = {
        int(servicio["id"]): servicio for servicio in servicios_api
    }
    if any(servicio_id not in servicios_disponibles for servicio_id in servicio_ids):
        flash("Uno de los productos elegidos ya no está disponible.", "error")
        return redirect(
            url_for(
                "cliente.seleccionar_servicios",
                reserva_id=reserva_id,
            )
        )

    cantidad_entradas = len(butacas_seleccionadas)
    servicios_seleccionados = []
    for servicio_id in servicio_ids:
        cantidad = request.args.get(f"cantidad_{servicio_id}", 1, type=int)
        if cantidad is None or cantidad < 1:
            flash("La cantidad de cada producto debe ser mayor a cero.", "error")
            return redirect(
                url_for(
                    "cliente.seleccionar_servicios",
                    reserva_id=reserva_id,
                )
            )
        servicio = servicios_disponibles[servicio_id]
        es_estacionamiento = (
            servicio["nombre"].strip().lower() == "estacionamiento"
        )
        if es_estacionamiento and cantidad > cantidad_entradas:
            etiqueta = "lugar" if cantidad_entradas == 1 else "lugares"
            flash(
                f"Solo podés reservar hasta {cantidad_entradas} {etiqueta} de "
                "estacionamiento (1 por cada entrada comprada).",
                "error",
            )
            otros_ids = [
                sid
                for sid in servicio_ids
                if sid != servicio_id
            ]
            return redirect(
                url_for(
                    "cliente.resumen_compra",
                    reserva_id=reserva_id,
                    servicio_ids=otros_ids,
                    **{
                        f"cantidad_{sid}": request.args.get(
                            f"cantidad_{sid}", 1, type=int
                        )
                        or 1
                        for sid in otros_ids
                    },
                )
            )
        if (
            "disponibles" in servicio
            and cantidad > int(servicio["disponibles"])
        ):
            flash(
                f"Solo quedan {int(servicio['disponibles'])} lugares de "
                "estacionamiento disponibles en este momento.",
                "error",
            )
            return redirect(
                url_for(
                    "cliente.seleccionar_servicios",
                    reserva_id=reserva_id,
                )
            )
        servicios_seleccionados.append(
            {
                "servicio_id": servicio_id,
                "nombre": servicio["nombre"],
                "cantidad": cantidad,
                "precio_unitario": int(servicio["precio"]),
            }
        )

    estacionamiento_catalogo = None
    for servicio in servicios_api:
        if (
            estacionamiento_catalogo is None
            and servicio.get("activo", True)
            and servicio["nombre"].strip().lower() == "estacionamiento"
        ):
            disponibles_estacionamiento = int(servicio.get("disponibles", 20))
            estacionamiento_catalogo = {
                "id": int(servicio["id"]),
                "nombre": servicio["nombre"],
                "descripcion": servicio.get("descripcion", ""),
                "precio": int(servicio["precio"]),
                "disponibles": disponibles_estacionamiento,
                "capacidad_maxima": int(servicio.get("capacidad_maxima", 20)),
                "max_reservable": min(
                    disponibles_estacionamiento,
                    cantidad_entradas,
                ),
            }

    estacionamiento_id = (
        estacionamiento_catalogo["id"]
        if estacionamiento_catalogo is not None
        else None
    )

    productos_candy = []
    estacionamiento_seleccionado = None
    for servicio in servicios_seleccionados:
        if estacionamiento_id is not None and servicio["servicio_id"] == estacionamiento_id:
            estacionamiento_seleccionado = servicio
        else:
            productos_candy.append(servicio)

    compra = {
        "pelicula": funcion["pelicula"],
        "clasificacion": funcion["clasificacion"],
        "poster_url": funcion["poster_url"],
        "funcion": funcion,
        "butacas": butacas_seleccionadas,
        "servicios": servicios_seleccionados,
        "productos_candy": productos_candy,
        "estacionamiento": estacionamiento_seleccionado,
    }

    candy_url = url_for(
        "cliente.seleccionar_servicios",
        reserva_id=reserva_id,
        servicio_ids=servicio_ids,
        **{
            f"cantidad_{servicio['servicio_id']}": servicio["cantidad"]
            for servicio in servicios_seleccionados
        },
    )
    quitar_estacionamiento_url = url_for(
        "cliente.resumen_compra",
        reserva_id=reserva_id,
        servicio_ids=[
            servicio["servicio_id"] for servicio in productos_candy
        ],
        **{
            f"cantidad_{servicio['servicio_id']}": servicio["cantidad"]
            for servicio in productos_candy
        },
    )

    total_entradas = sum(
        butaca["precio"] for butaca in compra["butacas"]
    )
    total_servicios = sum(
        servicio["cantidad"] * servicio["precio_unitario"]
        for servicio in compra["productos_candy"]
    )
    total_estacionamiento = (
        compra["estacionamiento"]["cantidad"]
        * compra["estacionamiento"]["precio_unitario"]
        if compra["estacionamiento"]
        else 0
    )

    pago_iniciado = reserva["estado"] == "pago_en_proceso"
    if pago_iniciado:
        # Volver desde la pantalla de pago no debe iniciar otro intento. La
        # reserva ya contiene la compra pendiente y se puede reabrir por id.
        session.pop("checkout_id", None)
        _recordar_reserva_activa(
            reserva,
            "pago",
            url_for(
                "cliente.pago_pendiente",
                reserva_id=reserva_id,
            ),
        )
        checkout_id = None
    else:
        # Cada resumen habilita una sola confirmación. Un formulario viejo
        # (doble clic, o "atrás" después de comprar) no puede crear otra compra.
        checkout_id = secrets.token_urlsafe(16)
        session["checkout_id"] = checkout_id
        _recordar_reserva_activa(
            reserva,
            "resumen",
            request.full_path.rstrip("?"),
        )

    return render_template(
        "cliente/resumen_compra.html",
        compra=compra,
        estacionamiento_catalogo=estacionamiento_catalogo,
        quitar_estacionamiento_url=quitar_estacionamiento_url,
        total_entradas=total_entradas,
        total_servicios=total_servicios,
        total_estacionamiento=total_estacionamiento,
        total=total_entradas + total_servicios + total_estacionamiento,
        candy_url=candy_url,
        checkout_id=checkout_id,
        reserva=reserva,
        reserva_id=reserva_id,
    )


@cliente_bp.post("/compras/confirmar")
def confirmar_compra():
    """Inicia el intento que luego resuelve la pasarela simulada."""
    reserva_id = request.form.get("reserva_id", "").strip()
    servicio_ids = request.form.getlist("servicio_ids", type=int)
    servicios = [
        {
            "servicio_id": servicio_id,
            "cantidad": request.form.get(
                f"cantidad_{servicio_id}", 1, type=int
            ),
        }
        for servicio_id in servicio_ids
    ]
    resumen_url = url_for(
        "cliente.resumen_compra",
        reserva_id=reserva_id,
        servicio_ids=servicio_ids,
        **{
            f"cantidad_{servicio['servicio_id']}": servicio["cantidad"]
            for servicio in servicios
        },
    )

    token = session.get("access_token")
    if not token:
        return redirect(url_for("auth.login", next=resumen_url))

    checkout_id = request.form.get("checkout_id", "")
    ultimo_pago = session.get("ultimo_pago") or {}
    if checkout_id and checkout_id == ultimo_pago.get("checkout_id"):
        return redirect(
            url_for("cliente.pago_pendiente", reserva_id=reserva_id)
        )
    if not checkout_id or checkout_id != session.get("checkout_id"):
        flash("Revisá tu compra y confirmala nuevamente.", "error")
        return redirect(resumen_url)

    try:
        respuesta = api_post(
            f"/reservas/{reserva_id}/pagos",
            json={
                "servicios": servicios,
                "medio_pago": request.form.get("medio_pago", "tarjeta"),
            },
            headers={
                "Authorization": f"Bearer {token}",
                "Idempotency-Key": checkout_id,
            },
        )
    except requests.exceptions.RequestException:
        flash("No pudimos iniciar el pago. Intentá nuevamente.", "error")
        return redirect(resumen_url)

    if respuesta.status_code in {200, 202}:
        reserva = respuesta.json()
        session.pop("checkout_id", None)
        if reserva.get("estado") == "vendida" and reserva.get("compra_id"):
            return redirect(
                url_for(
                    "cliente.confirmacion_compra",
                    compra_id=reserva["compra_id"],
                )
            )
        session["ultimo_pago"] = {
            "checkout_id": checkout_id,
            "reserva_id": reserva_id,
        }
        continuar_url = url_for(
            "cliente.pago_pendiente",
            reserva_id=reserva_id,
        )
        _recordar_reserva_activa(reserva, "pago", continuar_url)
        return redirect(continuar_url)

    # Defensa para una pestaña restaurada desde caché o abierta antes de que
    # otra pestaña iniciara el pago. El intento existente sigue siendo el que
    # corresponde abrir; no hay que volver a generar un checkout.
    if respuesta.status_code == 409 and codigo_error_api(respuesta) == "PAGO_YA_INICIADO":
        session.pop("checkout_id", None)
        continuar_url = url_for(
            "cliente.pago_pendiente",
            reserva_id=reserva_id,
        )
        session["reserva_activa"] = {
            "id": reserva_id,
            "etapa": "pago",
            "continuar_url": continuar_url,
        }
        return redirect(continuar_url)

    if respuesta.status_code == 401:
        session.clear()
        flash("Tu sesión venció. Iniciá sesión nuevamente.", "error")
        return redirect(url_for("auth.login", next=resumen_url))

    flash(
        _mensaje_error_compra(
            respuesta,
            "No pudimos iniciar el pago. Intentá nuevamente.",
        ),
        "error",
    )
    return redirect(resumen_url)


@cliente_bp.get("/reservas/<string:reserva_id>/pago-pendiente")
def pago_pendiente(reserva_id):
    respuesta = _consultar_reserva(reserva_id)
    if respuesta is None:
        return redirect(url_for("auth.login", next=request.path))
    if respuesta.status_code == 410:
        flash("El tiempo de pago venció y no se emitieron entradas.", "error")
        return redirect(url_for("cliente.cartelera"))
    if respuesta.status_code == 401:
        session.clear()
        return redirect(url_for("auth.login", next=request.path))
    if not respuesta.ok:
        flash("No se pudo consultar el estado del pago.", "error")
        return redirect(url_for("cliente.cartelera"))
    reserva = respuesta.json()
    if reserva["estado"] == "vendida" and reserva.get("compra_id"):
        session["ultima_compra"] = {
            "compra_id": reserva["compra_id"],
            "funcion_id": reserva["funcion_id"],
            "butaca_ids": sorted(item["id"] for item in reserva["butacas"]),
        }
        return redirect(
            url_for(
                "cliente.confirmacion_compra",
                compra_id=reserva["compra_id"],
            )
        )
    if reserva["estado"] != "pago_en_proceso":
        session.pop("reserva_activa", None)
        session.pop("ultimo_pago", None)
        flash("El intento de pago ya no está activo.", "error")
        return redirect(url_for("cliente.cartelera"))
    _recordar_reserva_activa(
        reserva,
        "pago",
        url_for("cliente.pago_pendiente", reserva_id=reserva_id),
    )
    return render_template("cliente/pago_pendiente.html", reserva=reserva)


@cliente_bp.post("/reservas/<string:reserva_id>/pago-simulado")
def resolver_pago_simulado(reserva_id):
    token = session.get("access_token")
    if not token:
        return redirect(url_for("auth.login", next=request.referrer or "/"))

    resultado = request.form.get("resultado", "").strip()
    if resultado not in {"aprobado", "cancelado"}:
        flash("Elegí una acción de pago válida.", "error")
        return redirect(
            url_for("cliente.pago_pendiente", reserva_id=reserva_id)
        )

    try:
        respuesta = api_post(
            f"/reservas/{reserva_id}/pagos/simular",
            json={"resultado": resultado},
            headers={"Authorization": f"Bearer {token}"},
        )
    except requests.exceptions.RequestException:
        flash("No pudimos completar la operación. Intentá nuevamente.", "error")
        return redirect(
            url_for("cliente.pago_pendiente", reserva_id=reserva_id)
        )

    if respuesta.status_code == 401:
        session.clear()
        return redirect(url_for("auth.login", next=request.path))

    if respuesta.ok:
        session.pop("checkout_id", None)
        session.pop("ultimo_pago", None)
        session.pop("reserva_activa", None)
        if resultado == "cancelado":
            flash(
                "Cancelaste la compra. Las butacas volvieron a estar disponibles.",
                "success",
            )
            return redirect(url_for("cliente.cartelera"))

        compra = respuesta.json()
        session["ultima_compra"] = {
            "compra_id": compra["id"],
            "funcion_id": compra["funcion_id"],
            "butaca_ids": sorted(
                entrada.get("butaca", {}).get("id")
                for entrada in compra.get("entradas", [])
                if entrada.get("butaca", {}).get("id") is not None
            ),
        }
        return redirect(
            url_for(
                "cliente.confirmacion_compra",
                compra_id=compra["id"],
            )
        )

    flash(
        _mensaje_error_compra(
            respuesta, "No pudimos completar la operación. Intentá nuevamente."
        ),
        "error",
    )
    if respuesta.status_code == 410:
        session.pop("reserva_activa", None)
        session.pop("ultimo_pago", None)
        return redirect(url_for("cliente.cartelera"))
    return redirect(
        url_for("cliente.pago_pendiente", reserva_id=reserva_id)
    )


@cliente_bp.get("/reservas/<string:reserva_id>/estado")
def estado_reserva(reserva_id):
    respuesta = _consultar_reserva(reserva_id)
    if respuesta is None:
        return jsonify({"estado": "sin_sesion"}), 401
    try:
        return jsonify(respuesta.json()), respuesta.status_code
    except ValueError:
        return jsonify({"mensaje": "No pudimos consultar el estado de la reserva."}), 502


@cliente_bp.post("/reservas/<string:reserva_id>/cancelar")
def cancelar_reserva(reserva_id):
    token = session.get("access_token")
    if not token:
        return redirect(url_for("auth.login", next=url_for("cliente.cartelera")))
    try:
        respuesta = api_delete(
            f"/reservas/{reserva_id}",
            headers={"Authorization": f"Bearer {token}"},
        )
    except requests.exceptions.RequestException:
        flash("No se pudo cancelar la reserva.", "error")
        return redirect(url_for("cliente.cartelera"))
    if respuesta.ok:
        session.pop("reserva_activa", None)
        session.pop("ultimo_pago", None)
        flash("La reserva fue cancelada y las butacas quedaron disponibles.", "success")
    else:
        flash(_mensaje_error_compra(respuesta, "No se pudo cancelar la reserva."), "error")
    return redirect(url_for("cliente.cartelera"))


@cliente_bp.get("/compras/<int:compra_id>/confirmacion")
def confirmacion_compra(compra_id):
    """Recupera del backend la compra persistida y muestra sus entradas."""
    token = session.get("access_token")
    if not token:
        return redirect(
            url_for("auth.login", next=request.path)
        )

    try:
        respuesta = api_get(
            f"/compras/{compra_id}",
            headers={"Authorization": f"Bearer {token}"},
        )
        if respuesta.status_code == 401:
            session.clear()
            return redirect(url_for("auth.login", next=request.path))
        respuesta.raise_for_status()
        compra = respuesta.json()
    except requests.exceptions.RequestException:
        flash("No se pudo recuperar la compra confirmada.", "error")
        return redirect(url_for("cliente.cartelera"))

    session.pop("reserva_activa", None)
    session.pop("ultimo_pago", None)

    servicios_compra = compra.get("servicios", [])
    total_estacionamiento = 0
    for s in servicios_compra:
        if str(s.get("nombre", "")).strip().lower() == "estacionamiento":
            subtotal = int(
                s.get(
                    "subtotal",
                    int(s.get("cantidad", 0)) * int(s.get("precio_unitario", 0)),
                )
            )
            total_estacionamiento += subtotal
    total_productos = max(
        0,
        int(compra.get("total_servicios", 0)) - total_estacionamiento,
    )

    funcion = _contexto_compra(compra)

    qr_entradas = {}
    if compra.get("estado") == "confirmada":
        for entrada in compra.get("entradas", []):
            if entrada.get("estado") == "emitida" and entrada.get("codigo_qr"):
                qr_entradas[entrada["id"]] = ticket_qr_data_uri(entrada["codigo_qr"])

    return render_template(
        "cliente/confirmacion_compra.html",
        compra=compra,
        funcion=funcion,
        qr_entradas=qr_entradas,
        total_productos=total_productos,
        total_estacionamiento=total_estacionamiento,
    )


@cliente_bp.get("/mis-entradas")
def mis_entradas():
    if not session.get("access_token"):
        return redirect(url_for("auth.login", next=request.path))

    entradas_data = []
    error = None
    try:
        response = api_get("/compras", headers=obtener_headers())
        if response.status_code == 401:
            session.clear()
            return redirect(url_for("auth.login", next=request.path))
        response.raise_for_status()
        compras = response.json().get("compras", [])
        if not isinstance(compras, list):
            raise ValueError("Historial inválido")
    except (requests.exceptions.RequestException, AttributeError, TypeError, ValueError):
        current_app.logger.exception("No fue posible cargar el historial")
        compras = []
        error = "No pudimos cargar tus entradas. Intentá nuevamente."

    cache = {}
    for compra in compras:
        try:
            funcion = _contexto_compra(compra, cache) or {}
            fecha_compra = datetime.fromisoformat(compra["fecha_hora"])
            entradas = compra.get("entradas") or []
            entradas_data.append({
                "id": compra["id"],
                "funcion_id": compra["funcion_id"],
                "pelicula": funcion.get("pelicula") or f"Función #{compra['funcion_id']}",
                "poster_url": funcion.get("poster_url"),
                "fecha": funcion.get("fecha"),
                "hora": funcion.get("hora"),
                "sucursal": funcion.get("sucursal"),
                "sala": funcion.get("sala"),
                "fecha_compra": fecha_compra.strftime("%d/%m/%Y"),
                "monto": f"{int(compra['total']):,}".replace(",", "."),
                "estado": compra["estado"],
                "cantidad": len(entradas),
                "butacas": [f"{e['butaca']['fila']}{e['butaca']['numero']}" for e in entradas
                            if e.get("butaca")],
            })
        except (AttributeError, KeyError, TypeError, ValueError):
            current_app.logger.exception("Una compra tiene datos incompletos")
            error = "Algunas compras no pudieron mostrar todos sus datos."

    return render_template("cliente/mis_entradas.html", compras=entradas_data, error=error)


@cliente_bp.get("/entradas/<int:entrada_id>")
def detalle_entrada(entrada_id):
    headers = obtener_headers()

    if not session.get("access_token"):
        return redirect(url_for("auth.login", next=request.path))

    try:
        response = api_get(f"/entradas/{entrada_id}", headers=headers)

        if response.status_code == 401:
            session.clear()
            return redirect(url_for("auth.login", next=request.path))

        if response.status_code == 200:
            entrada = response.json()
            return redirect(
                url_for(
                    "cliente.confirmacion_compra",
                    compra_id=entrada["compra_id"],
                )
            )
        flash("No se encontró la entrada solicitada.", "error")
    except (requests.exceptions.RequestException, KeyError, TypeError, ValueError):
        current_app.logger.exception("No fue posible consultar la entrada")
        flash("No pudimos cargar la entrada. Intentá nuevamente.", "error")

    return redirect(url_for("cliente.mis_entradas"))

@cliente_bp.post("/compras/<int:compra_id>/cancelar")
def cancelar_compra(compra_id):
    headers = obtener_headers()

    if not session.get("access_token"):
        return redirect(url_for("auth.login", next=url_for("cliente.mis_entradas")))

    payload = {
        "estado": "cancelada",
        "motivo": "Cancelación solicitada por el usuario desde el panel web"
    }

    try:
        response = api_patch(
            f"/compras/{compra_id}",
            json=payload,
            headers=headers
        )

        if response.status_code == 200:
            flash(f"La compra #{compra_id} fue cancelada.", "success")
        else:
            flash(
                _mensaje_error_compra(response, "No se pudo cancelar la compra."),
                "error",
            )
    except requests.exceptions.RequestException:
        current_app.logger.exception("No fue posible cancelar la compra")
        flash("No pudimos cancelar la compra. Intentá nuevamente.", "error")

    return redirect(url_for("cliente.mis_entradas"))


@cliente_bp.get("/sucursales")
def sucursales():
    # Datos temporales utilizados para maquetar la vista de sucursales.
    # El contrato actual no define un endpoint público de sucursales; antes de
    # integrar esta pantalla, el equipo deberá confirmar su origen sin inventar
    # una ruta que no exista en Swagger.
    lista_sucursales = [
        {"nombre": "NOIR Cinema Centro", "direccion": "Av. Corrientes 1234, CABA", "descripcion": "Sucursal de demostración"},
        {"nombre": "NOIR Cinema Norte", "direccion": "Av. Cabildo 2345, CABA", "descripcion": "Sucursal de demostración"},
        {"nombre": "NOIR Cinema Puerto", "direccion": "Av. Alicia Moreau de Justo 850, CABA", "descripcion": "Sucursal de demostración"},
    ]
    return render_template("cliente/sucursales.html", sucursales=lista_sucursales)


@cliente_bp.get("/preguntas-frecuentes")
def preguntas_frecuentes():
    return render_template("cliente/preguntas_frecuentes.html")


@cliente_bp.get("/terminos-y-condiciones")
def terminos_condiciones():
    return render_template("cliente/terminos_condiciones.html")


@cliente_bp.get("/peliculas-vistas")
def peliculas_vistas():
    return render_template("cliente/peliculas_vistas.html")


@cliente_bp.get("/configuracion/idioma")
def configurar_idioma():
    return renderizar_cartelera("cliente/idioma.html")


@cliente_bp.get("/configuracion/formato")
def configurar_formato():
    return renderizar_cartelera("cliente/formato.html")


@cliente_bp.get("/configuracion/categoria")
def configurar_categoria():
    return renderizar_cartelera("cliente/categoria.html")
