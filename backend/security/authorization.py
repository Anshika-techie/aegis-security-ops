from functools import wraps

from bson import ObjectId
from flask import current_app, g, jsonify
from flask_jwt_extended import get_jwt_identity


def current_user():
    cached = getattr(g, "aegis_user", None)
    if cached is not None:
        return cached
    identity = get_jwt_identity()
    if not ObjectId.is_valid(identity):
        return None
    user = current_app.extensions["mongo_db"].users.find_one(
        {"_id": ObjectId(identity)}
    )
    if user and user.get("is_active", True):
        g.aegis_user = user
        return user
    return None


def authenticated_user_required(view):
    @wraps(view)
    def wrapped(*args, **kwargs):
        if current_user() is None:
            return jsonify(error="Authenticated user was not found."), 401
        return view(*args, **kwargs)

    return wrapped


def admin_required(view):
    @wraps(view)
    def wrapped(*args, **kwargs):
        user = current_user()
        if user is None:
            return jsonify(error="Authenticated user was not found."), 401
        if user.get("role") != "admin":
            return jsonify(error="Administrator access is required."), 403
        return view(*args, **kwargs)

    return wrapped
