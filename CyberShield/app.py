"""Cyber Shield — Local Security Toolkit Web Application.

Serves the single-page shell for Cyber Shield and provides a clean structure
for registering API blueprints/endpoints for upcoming tabs (File Integrity
Checker and Spam Mail Filter).

Note: Tab 1 (Password Tools) operates 100% client-side in the browser. Passwords
are never transmitted to or logged by this server.
"""

from __future__ import annotations

import os
from pathlib import Path
from typing import Final

from flask import Blueprint, Flask, Response, jsonify, render_template, request
from werkzeug.exceptions import RequestEntityTooLarge

from file_integrity import MAX_UPLOAD_BYTES, file_integrity_bp
from spam_filter import load_spam_model, spam_filter_bp

BASE_DIR: Final[Path] = Path(__file__).resolve().parent

# Shared API blueprint for diagnostics.
api_bp = Blueprint("api", __name__, url_prefix="/api")


@api_bp.get("/health")
def health_check() -> Response:
    """Lightweight readiness endpoint for local diagnostics."""
    return jsonify({"status": "ok", "service": "cyber-shield"})


def create_app() -> Flask:
    """Application factory for Cyber Shield."""
    app = Flask(
        __name__,
        template_folder=str(BASE_DIR / "templates"),
        static_folder=str(BASE_DIR / "static"),
    )
    app.config["MAX_CONTENT_LENGTH"] = MAX_UPLOAD_BYTES

    # Load Tab 3 ML model once at startup
    load_spam_model()

    # Register modular blueprints (Tab 2 File Integrity + Tab 3 Spam Mail Filter)
    app.register_blueprint(api_bp)
    app.register_blueprint(file_integrity_bp)
    app.register_blueprint(spam_filter_bp)

    @app.errorhandler(RequestEntityTooLarge)
    def handle_upload_too_large(_err: RequestEntityTooLarge) -> tuple[Response, int]:
        """Return a friendly JSON error when uploads exceed the 100 MB limit."""
        if request.path.startswith("/api/"):
            return (
                jsonify({"error": "Your file is too large. Please keep uploads under 100 MB."}),
                413,
            )
        return jsonify({"error": "Your file is too large. Please keep uploads under 100 MB."}), 413

    @app.after_request
    def apply_security_headers(response: Response) -> Response:
        """Attach strict browser security headers to every HTTP response."""
        csp = (
            "default-src 'self'; "
            "script-src 'self'; "
            "style-src 'self'; "
            "img-src 'self' data:; "
            "font-src 'self'; "
            "connect-src 'self'; "
            "object-src 'none'; "
            "base-uri 'self'; "
            "form-action 'self'; "
            "frame-ancestors 'none'"
        )
        response.headers["Content-Security-Policy"] = csp
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "no-referrer"
        return response

    @app.get("/")
    def index() -> str:
        """Serve the Cyber Shield single-page application shell."""
        return render_template("index.html")

    return app


app = create_app()

if __name__ == "__main__":
    host = os.environ.get("CYBER_SHIELD_HOST", "127.0.0.1")
    port = int(os.environ.get("CYBER_SHIELD_PORT", os.environ.get("PORT", "5000")))
    debug = os.environ.get("FLASK_DEBUG", "0") == "1"
    app.run(host=host, port=port, debug=debug)
