from flask import Flask, url_for

from app import config
from app.routes.admin import admin_bp
from app.routes.auth import auth_bp
from app.routes.cliente import cliente_bp


def create_app():
    app = Flask(__name__)
    app.config.from_object(config)

    app.register_blueprint(auth_bp)
    app.register_blueprint(cliente_bp)
    app.register_blueprint(admin_bp)

    @app.template_filter("noir_poster")
    def noir_poster(url):
        """Local art for the four fictional seed films; leave imported posters untouched."""
        posters = {
            "https://placehold.co/500x750/0b1630/ffffff?text=Horizonte+final": "horizonte-final",
            "https://placehold.co/500x750/742746/ffffff?text=La+ultima+funcion": "ultima-funcion",
            "https://placehold.co/500x750/103b4a/ffffff?text=Codigo+nocturno": "codigo-nocturno",
            "https://placehold.co/500x750/e99648/ffffff?text=Un+verano+contigo": "verano-contigo",
        }
        if url in posters:
            return url_for("static", filename=f"Imagenes/poster-{posters[url]}.webp")
        return url

    return app

