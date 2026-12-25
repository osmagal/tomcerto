"""
Pipeline assíncrono de DSP/ML do TomCerto:
1. Validação de duração (<= 10 min) e download temporário via yt-dlp (sem shell=True)
2. Separação vocal com Demucs (htdemucs --two-stems=vocals)
3. Extração de pitch f0 (librosa.pyin) + detecção de tonalidade (Krumhansl-Schmuckler)
4. Resolução da URL canônica do Cifra Club
5. Limpeza garantida dos arquivos temporários em bloco finally
"""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import unicodedata
from pathlib import Path
from typing import Optional

import httpx
import librosa
import numpy as np
from supabase import Client, create_client

from app.core.music_theory import (
    CifraClubLinkBuilder,
    calculate_optimal_transposition,
    find_danger_zones,
    hz_to_midi,
)
from app.core.youtube import YOUTUBE_ID_PATTERN, normalize_title

# Perfis de Krumhansl-Schmuckler (Major & Minor)
KRUMHANSL_MAJOR = np.array([6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88])
KRUMHANSL_MINOR = np.array([6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17])
MAJOR_KEYS = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"]
MINOR_KEYS = ["Cm", "C#m", "Dm", "Ebm", "Em", "Fm", "F#m", "Gm", "G#m", "Am", "Bbm", "Bm"]

MAX_DURATION_SEC = int(os.getenv("MAX_VIDEO_DURATION_SEC", "600"))


def get_supabase() -> Client:
    return create_client(os.environ["SUPABASE_URL"], os.environ["SUPABASE_SERVICE_ROLE_KEY"])


def _update_job(sb: Client, job_id: str, stage: str, progress: int, error_detail: Optional[str] = None) -> None:
    sb.table("processing_jobs").update(
        {"stage": stage, "progress": progress, "error_detail": error_detail}
    ).eq("id", job_id).execute()


def _slugify(text: str) -> str:
    norm = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode("ascii")
    norm = re.sub(r"[^a-zA-Z0-9\s-]", "", norm).strip().lower()
    return re.sub(r"[\s_-]+", "-", norm)


def resolve_cifraclub_url(artist: str, title: str) -> tuple[Optional[str], bool]:
    artist_slug = _slugify(artist)
    title_slug = _slugify(title)
    if not artist_slug or not title_slug:
        return None, False

    candidate = f"https://www.cifraclub.com.br/{artist_slug}/{title_slug}/"
    try:
        resp = httpx.get(
            candidate,
            timeout=6.0,
            follow_redirects=True,
            headers={"User-Agent": "Mozilla/5.0 (compatible; TomCertoBot/1.0)"},
        )
        if resp.status_code == 200 and "cifraclub.com.br" in str(resp.url):
            return str(resp.url).split("?")[0], True
    except Exception:
        pass
    return candidate, False


def detect_key_krumhansl(midi_notes: np.ndarray) -> tuple[str, float]:
    if len(midi_notes) == 0:
        return "C", 0.0

    pcs = np.mod(np.round(midi_notes).astype(int), 12)
    hist = np.bincount(pcs, minlength=12).astype(np.float64)
    if hist.sum() == 0:
        return "C", 0.0
    hist /= hist.sum()

    best_key = "C"
    best_corr = -1.0

    for shift in range(12):
        maj_corr = float(np.corrcoef(hist, np.roll(KRUMHANSL_MAJOR, shift))[0, 1])
        if maj_corr > best_corr:
            best_corr = maj_corr
            best_key = MAJOR_KEYS[shift]

        min_corr = float(np.corrcoef(hist, np.roll(KRUMHANSL_MINOR, shift))[0, 1])
        if min_corr > best_corr:
            best_corr = min_corr
            best_key = MINOR_KEYS[shift]

    confidence = max(0.0, min(1.0, (best_corr + 1.0) / 2.0))
    return best_key, round(confidence, 3)


def _fetch_metadata_and_download(video_id: str, tmp_dir: Path) -> tuple[str, str, int, Path]:
    if not YOUTUBE_ID_PATTERN.match(video_id):
        raise ValueError("video_id inválido")

    url = f"https://www.youtube.com/watch?v={video_id}"
    meta_proc = subprocess.run(
        ["yt-dlp", "--dump-json", "--no-playlist", url],
        capture_output=True,
        text=True,
        check=True,
        timeout=30,
    )
    meta = json.loads(meta_proc.stdout)
    duration = int(meta.get("duration") or 0)
    if duration > MAX_DURATION_SEC:
        raise ValueError(f"Vídeo excede o limite máximo de {MAX_DURATION_SEC // 60} minutos")

    raw_title = meta.get("title") or "Música"
    channel = meta.get("uploader") or meta.get("channel")

    out_template = str(tmp_dir / "audio.%(ext)s")
    subprocess.run(
        [
            "yt-dlp",
            "--no-playlist",
            "-x",
            "--audio-format",
            "wav",
            "--postprocessor-args",
            "ffmpeg:-ac 1 -ar 22050",
            "-o",
            out_template,
            url,
        ],
        capture_output=True,
        text=True,
        check=True,
        timeout=90,
    )
    wav_path = tmp_dir / "audio.wav"
    if not wav_path.exists():
        raise FileNotFoundError("Falha ao gerar arquivo WAV temporário")
    return raw_title, channel or "", duration, wav_path


def _separate_vocals(wav_path: Path, tmp_dir: Path) -> Path:
    demucs_out = tmp_dir / "demucs"
    try:
        subprocess.run(
            ["demucs", "--two-stems=vocals", "-n", "htdemucs", "-o", str(demucs_out), str(wav_path)],
            capture_output=True,
            text=True,
            check=True,
            timeout=180,
        )
        vocals = demucs_out / "htdemucs" / "audio" / "vocals.wav"
        if vocals.exists():
            return vocals
    except Exception:
        pass
    return wav_path


def _extract_contour_and_stats(vocals_path: Path) -> dict:
    y, sr = librosa.load(str(vocals_path), sr=22050, mono=True)
    f0, voiced_flag, _ = librosa.pyin(
        y,
        fmin=librosa.note_to_hz("C2"),
        fmax=librosa.note_to_hz("C6"),
        sr=sr,
        frame_length=2048,
        hop_length=512,
    )
    times = librosa.times_like(f0, sr=sr, hop_length=512)

    # Downsample para 4Hz mantendo apenas frames com voz ativa
    contour: list[list[float]] = []
    midi_vals: list[float] = []
    last_ts = -1.0

    for ts, freq, voiced in zip(times, f0, voiced_flag):
        if not voiced or np.isnan(freq) or freq <= 0:
            continue
        m = hz_to_midi(float(freq))
        midi_vals.append(m)
        if ts - last_ts >= 0.24:
            contour.append([round(float(ts), 2), round(m, 1)])
            last_ts = float(ts)

    if not midi_vals:
        raise ValueError("Nenhuma linha vocal detectada na faixa")

    arr = np.array(midi_vals, dtype=np.float64)
    key, confidence = detect_key_krumhansl(arr)
    return {
        "detected_key": key,
        "key_confidence": confidence,
        "vocal_min_midi": int(round(np.min(arr))),
        "vocal_max_midi": int(round(np.max(arr))),
        "vocal_p10_midi": int(round(np.percentile(arr, 10))),
        "vocal_median_midi": int(round(np.median(arr))),
        "vocal_p90_midi": int(round(np.percentile(arr, 90))),
        "melody_contour": contour[:1500],  # Limita payload JSONB (~25 KB)
    }


def process_job(payload: dict) -> None:
    job_id = payload["job_id"]
    song_id = payload["song_id"]
    video_id = payload["youtube_video_id"]
    requested_by = payload.get("requested_by")
    instrument = payload.get("preferred_instrument", "guitar")
    allow_capo = payload.get("allow_capo", True)

    sb = get_supabase()
    tmp_dir = Path(f"/tmp/tomcerto_{job_id}")
    tmp_dir.mkdir(parents=True, exist_ok=True)

    try:
        sb.table("songs_cache").update({"status": "processing"}).eq("id", song_id).execute()
        _update_job(sb, job_id, "downloading", 15)
        raw_title, channel, duration, wav_path = _fetch_metadata_and_download(video_id, tmp_dir)
        artist, title = normalize_title(raw_title, channel)

        _update_job(sb, job_id, "separating_vocals", 45)
        vocals_path = _separate_vocals(wav_path, tmp_dir)

        _update_job(sb, job_id, "extracting_pitch", 75)
        stats = _extract_contour_and_stats(vocals_path)

        _update_job(sb, job_id, "resolving_cifra", 90)
        cifra_url, cifra_verified = resolve_cifraclub_url(artist, title)

        song_update = {
            "raw_title": raw_title,
            "normalized_artist": artist,
            "normalized_title": title,
            "duration_sec": duration,
            "cifraclub_url": cifra_url,
            "cifraclub_verified": cifra_verified,
            "status": "completed",
            **stats,
        }
        sb.table("songs_cache").update(song_update).eq("id", song_id).execute()

        # Cria análise personalizada para o solicitante
        if requested_by:
            prof_res = sb.table("vocal_profiles").select("*").eq("user_id", requested_by).maybe_single().execute()
            if prof_res.data:
                p = prof_res.data
                transp = calculate_optimal_transposition(
                    song_p10=stats["vocal_p10_midi"],
                    song_p90=stats["vocal_p90_midi"],
                    song_min=stats["vocal_min_midi"],
                    song_max=stats["vocal_max_midi"],
                    comfort_min=p["comfort_min_midi"],
                    comfort_max=p["comfort_max_midi"],
                    abs_min=p["min_midi"],
                    abs_max=p["max_midi"],
                    original_key=stats["detected_key"],
                )
                from app.core.music_theory import suggest_capo

                capo = suggest_capo(transp.recommended_key, instrument) if allow_capo else None
                dz = find_danger_zones(
                    stats["melody_contour"],
                    transp.semitone_shift,
                    p["min_midi"],
                    p["max_midi"],
                    p["comfort_min_midi"],
                    p["comfort_max_midi"],
                )
                gen_url = CifraClubLinkBuilder.build_url(cifra_url, transp.recommended_key, instrument)
                sb.table("user_song_analyses").insert(
                    {
                        "user_id": requested_by,
                        "song_id": song_id,
                        "analysis_mode": "profile_match",
                        "recommended_key": transp.recommended_key,
                        "semitone_shift": transp.semitone_shift,
                        "capo_fret": capo["fret"] if capo else 0,
                        "capo_chord_shape": capo["chord_shape"] if capo else None,
                        "comfort_score": transp.comfort_score,
                        "danger_zones": dz,
                        "generated_cifraclub_url": gen_url,
                    }
                ).execute()

        _update_job(sb, job_id, "done", 100)

    except Exception as exc:
        err = str(exc)[:400]
        sb.table("songs_cache").update({"status": "failed", "error_message": err}).eq("id", song_id).execute()
        _update_job(sb, job_id, "failed", 100, error_detail=err)
    finally:
        # Zero retenção de fonogramas
        shutil.rmtree(tmp_dir, ignore_errors=True)
