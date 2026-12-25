from __future__ import annotations

from dataclasses import dataclass
from typing import Optional

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jwt import PyJWKClient

from app.config import settings

bearer_scheme = HTTPBearer(auto_error=False)
_jwk_client: Optional[PyJWKClient] = None


def _get_jwk_client() -> Optional[PyJWKClient]:
    global _jwk_client
    if _jwk_client is None and settings.supabase_url:
        jwks_url = f"{settings.supabase_url.rstrip('/')}/auth/v1/.well-known/jwks.json"
        _jwk_client = PyJWKClient(jwks_url, cache_keys=True)
    return _jwk_client


@dataclass
class AuthenticatedUser:
    user_id: str
    email: Optional[str] = None


def decode_supabase_jwt(token: str) -> AuthenticatedUser:
    # 1. Tenta validação simétrica HS256 (padrão Supabase Legacy JWT Secret)
    if settings.supabase_jwt_secret:
        try:
            payload = jwt.decode(
                token,
                settings.supabase_jwt_secret,
                algorithms=["HS256"],
                audience="authenticated",
            )
            return AuthenticatedUser(user_id=payload["sub"], email=payload.get("email"))
        except jwt.PyJWTError:
            pass

    # 2. Tenta validação assimétrica via JWKS do Supabase
    jwk_client = _get_jwk_client()
    if jwk_client is not None:
        try:
            signing_key = jwk_client.get_signing_key_from_jwt(token)
            payload = jwt.decode(
                token,
                signing_key.key,
                algorithms=["RS256", "ES256"],
                audience="authenticated",
            )
            return AuthenticatedUser(user_id=payload["sub"], email=payload.get("email"))
        except Exception as exc:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail=f"Token inválido: {exc}",
            ) from exc

    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Configuração de autenticação Supabase ausente ou token inválido",
    )


async def get_current_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(bearer_scheme),
) -> AuthenticatedUser:
    if credentials is None or not credentials.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Header Authorization Bearer obrigatório",
        )
    return decode_supabase_jwt(credentials.credentials)
