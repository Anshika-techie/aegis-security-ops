from datetime import datetime, timezone


def record_audit_log(
    collection,
    *,
    actor_id,
    action,
    target_user_id=None,
    changes=None,
):
    document = {
        "actor_id": str(actor_id),
        "action": action,
        "target_user_id": str(target_user_id) if target_user_id is not None else None,
        "changes": changes or {},
        "timestamp": datetime.now(timezone.utc),
    }
    result = collection.insert_one(document)
    document["_id"] = result.inserted_id
    return document


def serialize_audit_log(document):
    timestamp = document["timestamp"]
    if timestamp.tzinfo is None:
        timestamp = timestamp.replace(tzinfo=timezone.utc)
    return {
        "id": str(document["_id"]),
        "actorId": document["actor_id"],
        "action": document["action"],
        "targetUserId": document.get("target_user_id"),
        "changes": document.get("changes", {}),
        "timestamp": timestamp.isoformat(),
    }
