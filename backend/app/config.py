from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=("../.env", ".env"), env_file_encoding="utf-8", extra="ignore")

    supabase_url: str = ""
    supabase_anon_key: str = ""
    supabase_service_role_key: str = ""
    supabase_jwt_secret: str = ""

    redis_url: str = "redis://localhost:6379/0"
    api_cors_origins: str = "http://localhost:5173"

    max_video_duration_sec: int = 600
    rate_limit_cache_miss_per_hour: int = 5
    max_acapella_upload_bytes: int = 2 * 1024 * 1024

    cifraclub_link_builder_version: str = "v1"


settings = Settings()
