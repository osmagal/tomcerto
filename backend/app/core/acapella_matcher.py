"""
Alinhamento melódico ao vivo (Modo À Capella) via DTW (RF09).
Valida magic bytes de áudio (WAV/WEBM/OGG), extrai curva f0 e alinha contra
o contorno melódico da música original para descobrir o tom exato cantado.
"""

from __future__ import annotations

import io
import wave
from typing import Sequence

import numpy as np

from app.core.music_theory import hz_to_midi


def validate_audio_magic_bytes(data: bytes) -> str:
    if len(data) < 12:
        raise ValueError("Arquivo de áudio vazio ou corrompido")
    if data[:4] == b"RIFF" and data[8:12] == b"WAVE":
        return "wav"
    if data[:4] == b"\x1a\x45\xdf\xa3":
        return "webm"
    if data[:4] == b"OggS":
        return "ogg"
    raise ValueError("Formato de áudio não suportado (use WAV, WebM ou OGG)")


def extract_pitch_contour_from_wav(data: bytes, hop_sec: float = 0.25) -> list[float]:
    """
    Extrai série de notas MIDI de um WAV PCM 16-bit mono/estéreo usando autocorrelação YIN simplificada.
    """
    with wave.open(io.BytesIO(data), "rb") as wf:
        sr = wf.getframerate()
        n_channels = wf.getnchannels()
        sampwidth = wf.getsampwidth()
        frames = wf.readframes(wf.getnframes())

    if sampwidth != 2:
        raise ValueError("Apenas WAV PCM 16-bit é suportado diretamente")

    audio = np.frombuffer(frames, dtype=np.int16).astype(np.float32) / 32768.0
    if n_channels > 1:
        audio = audio.reshape(-1, n_channels).mean(axis=1)

    duration = len(audio) / sr
    if duration < 3.0 or duration > 25.0:
        raise ValueError("Áudio à capella deve ter entre 3 e 25 segundos")

    win_size = int(sr * 0.08)
    hop_size = int(sr * hop_sec)
    min_lag = int(sr / 1000.0)
    max_lag = int(sr / 80.0)

    midi_series: list[float] = []
    for start in range(0, len(audio) - win_size, hop_size):
        frame = audio[start : start + win_size]
        rms = float(np.sqrt(np.mean(frame**2)))
        if rms < 0.015:
            continue

        frame = frame - np.mean(frame)
        corr = np.correlate(frame, frame, mode="full")[len(frame) - 1 :]
        if corr[0] <= 0:
            continue
        corr_norm = corr / corr[0]
        segment = corr_norm[min_lag:max_lag]
        if len(segment) == 0:
            continue
        peak_idx = int(np.argmax(segment))
        if segment[peak_idx] < 0.45:
            continue
        lag = min_lag + peak_idx
        f0 = sr / lag
        midi_series.append(round(hz_to_midi(f0), 2))

    return midi_series


def _subsequence_dtw_distance(query: np.ndarray, ref: np.ndarray) -> float:
    """DTW de subsequência: encontra o melhor alinhamento de `query` dentro de `ref`."""
    n, m = len(query), len(ref)
    if n == 0 or m == 0:
        return float("inf")

    dp = np.full((n + 1, m + 1), np.inf, dtype=np.float64)
    dp[0, :] = 0.0  # permite iniciar em qualquer ponto da música de referência

    for i in range(1, n + 1):
        for j in range(1, m + 1):
            cost = abs(query[i - 1] - ref[j - 1])
            dp[i, j] = cost + min(dp[i - 1, j], dp[i, j - 1], dp[i - 1, j - 1])

    return float(np.min(dp[n, 1:])) / n


def match_acapella_shift(
    singer_midi: Sequence[float],
    song_contour: Sequence[list[float]],
) -> tuple[int, float]:
    """
    Compara a curva cantada contra o contorno da música testando deslocamentos de -6 a +6 semitons.
    Retorna (semitone_shift_from_original, confidence 0..1).
    """
    if len(singer_midi) < 4 or len(song_contour) < 4:
        raise ValueError("Trecho vocal insuficiente para alinhamento melódico")

    query = np.array(singer_midi, dtype=np.float64)
    ref = np.array([pt[1] for pt in song_contour if len(pt) >= 2], dtype=np.float64)

    best_shift = 0
    best_dist = float("inf")
    second_best = float("inf")

    for shift in range(-6, 7):
        dist = _subsequence_dtw_distance(query, ref + shift)
        if dist < best_dist:
            second_best = best_dist
            best_dist = dist
            best_shift = shift
        elif dist < second_best:
            second_best = dist

    # Confiança baseada na distância média em semitons e margem para o 2º melhor
    margin = max(0.0, second_best - best_dist)
    confidence = max(0.0, min(1.0, (1.0 / (1.0 + best_dist * 0.5)) * (0.7 + min(0.3, margin * 0.2))))
    return best_shift, round(confidence, 2)
