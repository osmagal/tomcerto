from __future__ import annotations

from functools import lru_cache
from supabase import Client, create_client

from app.config import settings


@lru_cache(maxsize=1)
def get_supabase_admin() -> Client:
    if not settings.supabase_url or not settings.supabase_service_role_key:
        raise RuntimeError(
            "SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY devem estar configurados no ambiente."
        )
    return create_client(settings.supabase_url, settings.supabase_service_role_key)
