"""
Validação estrita de URLs do YouTube e Cifra Club + normalização de títulos (RF04, Segurança).
"""

from __future__ import annotations

import re
from urllib.parse import parse_qs, urlparse

YOUTUBE_ID_PATTERN = re.compile(r"^[a-zA-Z0-9_-]{11}$")
ALLOWED_YOUTUBE_HOSTS = {
    "youtube.com",
    "www.youtube.com",
    "m.youtube.com",
    "music.youtube.com",
    "youtu.be",
}

NOISE_PATTERNS = [
    r"\((?:ao vivo|live|clipe oficial|official video|official music video|lyric video|letra|áudio oficial|official audio|4k|hd|acústico|acoustic)[^)]*\)",
    r"\[(?:ao vivo|live|clipe oficial|official video|official music video|lyric video|letra|4k|hd|acústico|acoustic)[^\]]*\]",
    r"\b(?:ao vivo|clipe oficial|official video|lyric video|4k remaster|remastered)\b",
    r"\b(?:feat\.?|ft\.?)\s+[^-\(\[]+",
]


def extract_youtube_video_id(url: str) -> str:
    """
    Extrai e valida estritamente o video_id de 11 caracteres.
    Nunca repassa URL crua para subprocessos shell.
    """
    parsed = urlparse(url.strip())
    if parsed.scheme not in ("http", "https"):
        raise ValueError("URL do YouTube deve usar http ou https")

    host = parsed.netloc.lower()
    if host not in ALLOWED_YOUTUBE_HOSTS:
        raise ValueError(f"Domínio não suportado: {host}")

    video_id: str | None = None
    if host == "youtu.be":
        path_parts = [p for p in parsed.path.split("/") if p]
        if path_parts:
            video_id = path_parts[0]
    else:
        path = parsed.path
        if path == "/watch":
            qs = parse_qs(parsed.query)
            video_id = qs.get("v", [None])[0]
        elif path.startswith("/shorts/") or path.startswith("/embed/") or path.startswith("/live/"):
            parts = [p for p in path.split("/") if p]
            if len(parts) >= 2:
                video_id = parts[1]

    if not video_id or not YOUTUBE_ID_PATTERN.match(video_id):
        raise ValueError("Não foi possível extrair um video_id válido do YouTube")

    return video_id


def normalize_title(raw_title: str, channel_name: str | None = None) -> tuple[str, str]:
    """
    Remove ruídos textuais do título do YouTube e separa (artista, música).
    """
    cleaned = raw_title.strip()
    for pat in NOISE_PATTERNS:
        cleaned = re.sub(pat, "", cleaned, flags=re.IGNORECASE)

    cleaned = re.sub(r"\s{2,}", " ", cleaned).strip(" -|•")

    if " - " in cleaned:
        artist, title = cleaned.split(" - ", 1)
        return artist.strip(), title.strip()

    if " – " in cleaned:
        artist, title = cleaned.split(" – ", 1)
        return artist.strip(), title.strip()

    fallback_artist = (channel_name or "Artista Desconhecido").replace(" - Topic", "").strip()
    return fallback_artist, cleaned or raw_title.strip()


def validate_cifraclub_url(url: str) -> str:
    """Whitelist estrita para URLs manuais do Cifra Club."""
    parsed = urlparse(url.strip())
    if parsed.scheme != "https" or parsed.netloc.lower() != "www.cifraclub.com.br":
        raise ValueError("URL do Cifra Club deve começar com https://www.cifraclub.com.br/")
    if not parsed.path or parsed.path == "/":
        raise ValueError("URL do Cifra Club incompleta")
    return url.strip()
