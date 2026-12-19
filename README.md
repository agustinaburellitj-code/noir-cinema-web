# NOIR Cinema | Web

Rediseño personal de un proyecto integrador grupal de la Facultad de Ingeniería (UBA). Se conserva la arquitectura original, el historial y sus aportes. Repositorio de origen: [Kuperph7/cine-paradiso-web](https://github.com/Kuperph7/cine-paradiso-web).

Esta versión es una demostración académica: no procesa pagos reales.

Repositorio complementario: [NOIR Cinema API](https://github.com/agustinaburellitj-code/noir-cinema-api).

Frontend del sistema NOIR Cinema, desarrollado con Flask y templates Jinja.
La comunicación con el backend se realiza desde Python mediante `requests`.

## Preparación local

1. Crear y activar un entorno virtual de Python.
2. Instalar las dependencias con `pip install -r requirements.txt`.
3. Copiar `.env.example` como `.env` y completar la configuración local.
4. Iniciar primero la API backend.
5. Ejecutar el frontend con `python run.py`.

Por defecto, el frontend se abre en `http://127.0.0.1:5001` y espera encontrar
la API en `http://127.0.0.1:5000`.

## Organización

- `app/routes`: navegación y renderizado de páginas.
- `app/services/api_client.py`: comunicación con el backend usando `requests`.
- `app/templates/auth`: registro, inicio de sesión y perfil.
- `app/templates/cliente`: cartelera, compras y entradas.
- `app/templates/administrador`: backoffice del administrador.
- `app/static`: estilos e imágenes.
- `tests`: pruebas automatizadas de las páginas.
- `docs`: mockups y documentación del frontend.

## Flujo de reservas

Al continuar desde el mapa de butacas, el frontend solicita una retención de
cinco minutos y conserva únicamente su identificador. Candy y el resumen
consultan siempre esa reserva en la API, muestran el vencimiento calculado por
el backend y redirigen si recibe `410 Gone`.

La pantalla final inicia un pago pendiente y lo resuelve mediante una pasarela
ficticia: pagar confirma la compra y emite las entradas; cancelar libera las
butacas. Si el usuario vuelve a la cartelera antes de decidir, la API informa
la reserva activa y el inicio muestra “Continuar con la compra”. El mapa
actualiza la disponibilidad cada ocho segundos y maneja los conflictos `409`
sin asumir que el estado visual sea la fuente de verdad.

## Primera etapa del rediseño

- Identidad NOIR, tema carbón y champagne en `app/static/css/noir.css`.
- Cartelera, detalle de película, selección de butacas, Candy y resumen/pago.
- Pósteres ilustrativos originales, generados para las cuatro películas ficticias del catálogo local. Los pósteres importados de APIs externas se conservan.
- `seat_selection.js` actualiza los lugares y el total estimado; la API sigue siendo la fuente de verdad y retiene/valida las butacas.
- No se modificó el contrato HTTP de la API ni se sustituyeron las reservas, JWT, QR o pago ficticio.

Vista previa local con datos simulados: `python -m tests.preview_noir` (puerto 5006). No permite compras reales.

## Segunda iteración del diseño

La cartelera tiene una cabecera de ancho completo que destacará las películas disponibles con transiciones controlables, y filtros desplegables en la misma barra de navegación del catálogo. El mapa de butacas sigue consultando al backend, pero no anuncia actualizaciones rutinarias: solo informa conflictos de selección o fallos persistentes de conexión.

Imágenes panorámicas originales generadas para las películas de demostración Horizonte final y Código nocturno. El usuario puede pausar el carrusel; la reproducción automática se deshabilita cuando el sistema solicita reducir movimiento.

Pruebas de lógica JavaScript sin dependencias (Node.js):

```bash
node --test tests/test_seat_selection.js
```

## Demo online (GitHub Pages)

[Ver NOIR Cinema](https://agustinaburellitj-code.github.io/noir-cinema-web/)

GitHub Actions renderiza los templates originales de Flask automáticamente al actualizar `main`. Esta vista estática usa datos ficticios y permite explorar cartelera, películas, sala 3D, Candy, un recorrido de compra ilustrativo, entradas digitales y panel de administración. No utiliza la API, MySQL, TMDB, datos personales ni pagos; los cambios no se guardan.

Para generar la misma demo localmente: `python -m tests.build_pages --output _site --base /` y `python -m http.server 8000 --directory _site`. Para usar todas las funcionalidades reales en desarrollo sigue siendo necesario levantar los dos repositorios con Docker.
