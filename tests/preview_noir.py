from datetime import datetime,timedelta
from unittest.mock import Mock,patch
from app import create_app
app=create_app(); app.config.update(SECRET_KEY='noir-preview-only',DEBUG=False)
day=(datetime.now()+timedelta(days=1)).strftime('%Y-%m-%d')
posters=['horizonte-final','ultima-funcion','codigo-nocturno','verano-contigo']
movies=[dict(id=i+1,titulo=t,generos=[g],duracion_minutos=mins,clasificacion=rate,poster_url=f'/static/Imagenes/poster-{posters[i]}.webp',sinopsis=s) for i,(t,g,mins,rate,s) in enumerate([('Horizonte final','Ciencia ficción',128,'+13','Una tripulación emprende el último viaje hacia una estación perdida.'),('La última función','Drama',112,'ATP','El cierre de un antiguo cine reúne a sus trabajadores y espectadores.'),('Código nocturno','Suspenso',106,'+16','Una analista descubre un mensaje oculto que conecta varias desapariciones.'),('Un verano contigo','Romance',99,'ATP','Dos amigos regresan al pueblo donde crecieron y recuperan viejas promesas.')])]
for m in movies:
 m['funciones_disponibles']=[dict(id=m['id']*10+i,local_id=1,local_nombre='NOIR Cinema Centro',sala_nombre='Sala 1',fecha=day,hora=hour,fecha_hora=f'{day}T{hour}:00-03:00',formato='2D',idioma='Subtitulada',precio=6500) for i,hour in enumerate(['18:30','21:15'],1)]
seats=[]
for i in range(6):
 for j in range(8):
  n=i*8+j+1; state='vendida' if n in [3,4,17,18,19,35] else 'retenida' if n in [5,6,21] else 'pago_en_proceso' if n in [28,29] else 'disponible';seats.append(dict(id=n,fila=chr(65+i),numero=j+1,estado=state))
def res(data):
 r=Mock(status_code=200,ok=True);r.json.return_value=data;return r
def api_get(path,**kwargs):
 if path=='/cartelera':return res({'peliculas':movies})
 if path.startswith(('/cartelera/','/peliculas/')):return res(movies[int(path.rsplit('/',1)[1])-1])
 if path.endswith('/butacas'):return res(dict(butacas=seats,total_butacas=len(seats),butacas_libres=sum(s['estado']=='disponible' for s in seats)))
 if path.startswith('/funciones/'):
  n=int(path.rsplit('/',1)[1]);return res(dict(id=n,pelicula_id=n//10,sala_id=1,fecha_hora=f'{day}T18:30:00-03:00',precio=6500))
 raise RuntimeError(path)
if __name__ == '__main__':
    with patch('app.routes.cliente.api_get', side_effect=api_get):
        app.run(host='127.0.0.1', port=5006, use_reloader=False)
