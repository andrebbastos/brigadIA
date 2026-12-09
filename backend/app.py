"""
BrigadIA — API do chatbot da Brigada de Incêndio do SENAI.

Rodar no computador:   uv run python app.py           (abre em http://127.0.0.1:5000)
Rodar em produção:     gunicorn -c gunicorn.conf.py app:app   (usado pelo Render)
"""
import logging
import os
import secrets

from flask import Flask, jsonify, request, send_from_directory
from flask_cors import CORS
from sqlalchemy import event
from werkzeug.exceptions import HTTPException
from werkzeug.security import generate_password_hash

import admin
import auth
import chat
import ia
from config import BASE_DIR, Config
from models import Setting, User, db

logging.basicConfig(level=os.getenv("LOG_LEVEL", "INFO").upper(), format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("brigadia")

FRONTEND = (BASE_DIR.parent / "frontend").resolve()   # o backend também pode servir o site


def _segredo() -> str:
    """SECRET_KEY do .env; se não houver, gera uma e guarda no banco (fica igual entre reinícios)."""
    if Config.SECRET_KEY:
        return Config.SECRET_KEY
    item = db.session.get(Setting, "secret_key")
    if not item:
        item = Setting(chave="secret_key", valor=secrets.token_urlsafe(48))
        db.session.add(item)
        db.session.commit()
    return item.valor


def _criar_admin() -> None:
    """Garante que a conta de administrador padrão exista."""
    if not User.query.filter_by(login=Config.ADMIN_LOGIN).first():
        db.session.add(User(login=Config.ADMIN_LOGIN, senha_hash=generate_password_hash(Config.ADMIN_SENHA_INICIAL), is_admin=True))
        db.session.commit()
        log.info("Conta de administrador '%s' criada.", Config.ADMIN_LOGIN)


def create_app() -> Flask:
    app = Flask(__name__, static_folder=None)
    app.json.ensure_ascii = False   # acentos legíveis no JSON

    # ---------- Banco de dados ----------
    sqlite = Config.DATABASE_URL.startswith("sqlite")
    app.config["SQLALCHEMY_DATABASE_URI"] = Config.DATABASE_URL
    app.config["SQLALCHEMY_ENGINE_OPTIONS"] = {"pool_pre_ping": True, **({"connect_args": {"timeout": 15}} if sqlite else {})}
    db.init_app(app)

    # ---------- CORS: quais sites podem chamar a API ----------
    CORS(app, resources={r"/api/*": {"origins": Config.CORS_ORIGINS}}, allow_headers=["Content-Type", "Authorization"], max_age=600)

    # ---------- Rotas ----------
    app.register_blueprint(auth.bp)
    app.register_blueprint(chat.bp)
    app.register_blueprint(admin.bp)

    with app.app_context():
        if sqlite:   # modo WAL: leituras não travam gravações (vários usuários ao mesmo tempo)
            @event.listens_for(db.engine, "connect")
            def _pragmas(conexao, _registro):
                cursor = conexao.cursor()
                cursor.execute("PRAGMA journal_mode=WAL")
                cursor.execute("PRAGMA foreign_keys=ON")
                cursor.close()
        db.create_all()
        _criar_admin()
        app.config["SECRET_KEY"] = _segredo()
        db.engine.dispose()   # cada processo do gunicorn abre as próprias conexões

    if not ia.SLOTS:
        log.warning("Nenhuma chave de IA configurada: preencha GROQ_API_KEY e/ou GEMINI_API_KEY no .env")
    else:
        log.info("IA pronta: %d chave(s) Groq, %d chave(s) Gemini. Principal: %s",
                 len(Config.GROQ_API_KEYS), len(Config.GEMINI_API_KEYS), Config.AI_PROVIDER)

    @app.get("/api/health")
    def saude():
        """Usado pelo Render e pelo frontend para saber se a API está no ar."""
        return jsonify(status="ok", servico="BrigadIA")

    @app.get("/")
    def inicio():
        if (FRONTEND / "index.html").exists():
            return send_from_directory(FRONTEND, "index.html")
        return jsonify(servico="BrigadIA API", status="ok")

    @app.get("/<path:arquivo>")
    def arquivos_do_site(arquivo):
        if not arquivo.startswith("api/") and (FRONTEND / arquivo).is_file():
            return send_from_directory(FRONTEND, arquivo)
        return jsonify(error="Endereço não encontrado."), 404

    # ---------- Erros sempre em JSON ----------
    @app.errorhandler(HTTPException)
    def erro_http(e):
        return jsonify(error=e.description or e.name), e.code

    @app.errorhandler(Exception)
    def erro_geral(e):
        log.exception("Erro não tratado em %s %s", request.method, request.path)
        return jsonify(error="Erro interno no servidor. Tente novamente."), 500

    return app


app = create_app()

if __name__ == "__main__":
    porta = int(os.getenv("PORT", "5000"))
    print(f"\n  BrigadIA rodando em http://127.0.0.1:{porta}\n")
    app.run(host="127.0.0.1", port=porta, debug=os.getenv("FLASK_DEBUG") == "1")
