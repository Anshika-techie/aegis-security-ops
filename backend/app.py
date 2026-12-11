import certifi
from pathlib import Path

from dotenv import load_dotenv
from flask import Flask, jsonify
from flask_cors import CORS
from flask_jwt_extended import JWTManager
from pymongo import MongoClient
from pymongo.errors import PyMongoError
from werkzeug.exceptions import HTTPException

load_dotenv(Path(__file__).with_name(".env"))

from backend.config import Config
from backend.routes.admin_routes import admin_bp
from backend.routes.admin_management_routes import admin_management_bp
from backend.routes.auth_routes import auth_bp
from backend.routes.security_routes import security_bp
from backend.routes.intelligence_routes import intelligence_bp
from backend.routes.report_routes import report_bp
from backend.security.detection_rules import seed_detection_rules
from backend.security.security_middleware import install_security_middleware
from backend.utils.logger import configure_logging, log_mongodb_failure


def create_indexes(db, retention_days):
    db.users.create_index("email", unique=True)
    role_migration = db.users.update_many(
        {"role": {"$exists": False}},
        {"$set": {"role": "analyst"}},
    )

    db.login_attempts.create_index(
        "expires_at",
        expireAfterSeconds=0
    )

    db.login_attempts.create_index(
        [("ip_address", 1), ("timestamp", -1)]
    )

    db.login_attempts.create_index(
        [("account_hash", 1), ("timestamp", -1)]
    )

    db.request_metrics.create_index(
        "date",
        expireAfterSeconds=retention_days * 24 * 60 * 60,
    )

    db.blocked_ips.create_index("ip_address", unique=True)

    db.blocked_ips.create_index(
        "expires_at",
        expireAfterSeconds=0
    )

    db.security_events.create_index(
        [("timestamp", -1)],
        expireAfterSeconds=retention_days * 24 * 60 * 60,
    )

    db.security_events.create_index(
        [("attack_type", 1), ("timestamp", -1)]
    )

    db.security_audit_logs.create_index([("timestamp", -1)])
    db.security_audit_logs.create_index([("target_user_id", 1), ("timestamp", -1)])
    return role_migration.modified_count
    db.threat_intelligence.create_index([("active", 1), ("updated_at", -1)])
    db.reports.create_index([("created_by", 1), ("created_at", -1)])
    db.request_rate_windows.create_index("expires_at", expireAfterSeconds=0)


def create_app(test_config=None):

    app = Flask(__name__)

    app.config.from_object(Config)

    configure_logging(app)

    if test_config:
        app.config.update(test_config)

    if not app.config.get("TESTING"):

        secrets = (
            app.config.get("SECRET_KEY"),
            app.config.get("JWT_SECRET_KEY")
        )

        if any(not secret or len(secret) < 32 for secret in secrets):
            raise RuntimeError(
                "SECRET_KEY and JWT_SECRET_KEY must each be configured with at least 32 characters."
            )

    mongo_uri = app.config.get("MONGO_URI")

    client = app.config.get("MONGO_CLIENT")
    created_client = client is None

    # MongoDB Connection
    if client is None:

        if not mongo_uri:
            raise RuntimeError(
                "MONGODB_URI is missing; configure it in backend/.env or the process environment."
            )

        try:
            client = MongoClient(
                mongo_uri,
                tls=True,
                tlsCAFile=certifi.where(),
                serverSelectionTimeoutMS=15000,
                connectTimeoutMS=20000,
                socketTimeoutMS=20000,
            )

        except PyMongoError as error:

            log_mongodb_failure(
                app.logger,
                "client initialization",
                error,
                mongo_uri
            )

            raise RuntimeError(
                f"MongoDB client initialization failed ({type(error).__name__})."
            ) from error

    db = client[app.config["MONGO_DB_NAME"]]

    app.extensions["mongo_client"] = client
    app.extensions["mongo_db"] = db

    # MongoDB Connection Verification
    if not app.config.get("TESTING"):

        try:

            client.admin.command("ping")

            app.logger.info("MongoDB connection established successfully.")

        except PyMongoError as error:

            log_mongodb_failure(
                app.logger,
                "ping",
                error,
                mongo_uri
            )

            if created_client:
                client.close()

            raise RuntimeError(
                f"MongoDB ping failed ({type(error).__name__})."
            ) from error

    # Database Index Initialization
    try:

        migrated_role_count = create_indexes(
            db,
            app.config["SECURITY_EVENT_RETENTION_DAYS"]
        )
        if migrated_role_count:
            app.logger.info(
                "Assigned the analyst role to %s existing user(s) without a role.",
                migrated_role_count,
            )
        seed_detection_rules(
            db.detection_rules,
            app.config["LOGIN_MAX_FAILED_ATTEMPTS"],
        )

        app.logger.info("MongoDB indexes initialized successfully.")

    except PyMongoError as error:

        log_mongodb_failure(
            app.logger,
            "collection/index initialization",
            error,
            mongo_uri
        )

        if created_client:
            client.close()

        raise RuntimeError(
            f"MongoDB collection/index initialization failed ({type(error).__name__})."
        ) from error

    # CORS Configuration
    CORS(
        app,
        resources={
            r"/api/*": {
                "origins": app.config["CORS_ORIGINS"]
            }
        },
        allow_headers=["Content-Type", "Authorization"],
        methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    )

    # JWT Configuration
    jwt = JWTManager(app)

    @jwt.unauthorized_loader
    def missing_token(_reason):
        return jsonify(error="Authentication is required."), 401

    @jwt.invalid_token_loader
    def invalid_token(_reason):
        return jsonify(error="Authentication token is invalid."), 401

    @jwt.expired_token_loader
    def expired_token(_jwt_header, _jwt_payload):
        return jsonify(error="Authentication token has expired."), 401

    # Health Check Endpoint
    @app.get("/api/health")
    def health():

        try:

            client.admin.command("ping")

            return jsonify(
                status="ok",
                database="connected"
            ), 200

        except PyMongoError as error:

            log_mongodb_failure(
                app.logger,
                "health-check ping",
                error,
                app.config.get("MONGO_URI")
            )

            return jsonify(
                error="Database unavailable."
            ), 503

    # Error Handlers
    @app.errorhandler(400)
    def bad_request(_error):
        return jsonify(error="Invalid request."), 400

    @app.errorhandler(404)
    def not_found(_error):
        return jsonify(error="Resource not found."), 404

    @app.errorhandler(405)
    def method_not_allowed(_error):
        return jsonify(error="Method not allowed."), 405

    @app.errorhandler(413)
    def request_too_large(_error):
        return jsonify(error="Request body is too large."), 413

    @app.errorhandler(HTTPException)
    def http_error(error):
        return jsonify(error=error.description), error.code

    @app.errorhandler(PyMongoError)
    def database_error(error):
        log_mongodb_failure(
            app.logger,
            "request",
            error,
            app.config.get("MONGO_URI"),
        )
        return jsonify(error="Database unavailable."), 503

    @app.errorhandler(Exception)
    def unexpected_error(error):

        app.logger.exception("Unhandled API error")

        return jsonify(
            error="An unexpected server error occurred."
        ), 500

    # Register API Blueprints
    app.register_blueprint(auth_bp)
    app.register_blueprint(security_bp)
    app.register_blueprint(admin_bp)
    app.register_blueprint(admin_management_bp)
    app.register_blueprint(intelligence_bp)
    app.register_blueprint(report_bp)

    # Install Security Middleware
    install_security_middleware(app)

    return app


if __name__ == "__main__":

    application = create_app()

    application.run(
        host="127.0.0.1",
        port=5001,
        debug=False
    )