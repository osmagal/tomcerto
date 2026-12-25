from __future__ import annotations

import json
import time
from typing import Optional

import redis

from app.config import settings

AUDIO_QUEUE_KEY = "tomcerto:jobs:audio"

_memory_rate_limits: dict[str, list[float]] = {}
_memory_locks: dict[str, float] = {}


def _get_redis() -> Optional[redis.Redis]:
    if not settings.redis_url:
        return None
    try:
        client = redis.from_url(settings.redis_url, decode_responses=True, socket_connect_timeout=1.5)
        client.ping()
        return client
    except Exception:
        return None


def check_rate_limit(key: str, max_requests: int, window_sec: int = 3600) -> bool:
    """Retorna True se permitido, False se excedeu o limite."""
    r = _get_redis()
    if r is not None:
        current = r.incr(key)
        if current == 1:
            r.expire(key, window_sec)
        return current <= max_requests

    now = time.time()
    hits = [t for t in _memory_rate_limits.get(key, []) if now - t < window_sec]
    if len(hits) >= max_requests:
        _memory_rate_limits[key] = hits
        return False
    hits.append(now)
    _memory_rate_limits[key] = hits
    return True


def acquire_video_lock(video_id: str, ttl_sec: int = 120) -> bool:
    """Lock distribuído para evitar processamento simultâneo do mesmo video_id."""
    lock_key = f"lock:video:{video_id}"
    r = _get_redis()
    if r is not None:
        return bool(r.set(lock_key, "1", nx=True, ex=ttl_sec))

    now = time.time()
    if _memory_locks.get(lock_key, 0) > now:
        return False
    _memory_locks[lock_key] = now + ttl_sec
    return True


def enqueue_audio_job(payload: dict) -> None:
    r = _get_redis()
    if r is None:
        raise RuntimeError("Redis indisponível para enfileirar job de áudio")
    r.rpush(AUDIO_QUEUE_KEY, json.dumps(payload))
