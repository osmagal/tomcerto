import io
import math
import struct
import wave

import pytest

from app.core.acapella_matcher import (
    extract_pitch_contour_from_wav,
    match_acapella_shift,
    validate_audio_magic_bytes,
)
from app.core.music_theory import midi_to_hz
from app.core.youtube import extract_youtube_video_id, normalize_title, validate_cifraclub_url


def test_extract_youtube_video_id_formats():
    assert extract_youtube_video_id("https://www.youtube.com/watch?v=dQw4w9WgXcQ") == "dQw4w9WgXcQ"
    assert extract_youtube_video_id("https://youtu.be/dQw4w9WgXcQ?t=12") == "dQw4w9WgXcQ"
    assert extract_youtube_video_id("https://music.youtube.com/watch?v=dQw4w9WgXcQ") == "dQw4w9WgXcQ"
    assert extract_youtube_video_id("https://www.youtube.com/shorts/dQw4w9WgXcQ") == "dQw4w9WgXcQ"

    with pytest.raises(ValueError):
        extract_youtube_video_id("https://evil.com/watch?v=dQw4w9WgXcQ")


def test_normalize_title():
    artist, title = normalize_title("Fernandinho - Faz Chover (Ao Vivo) [4K]")
    assert artist == "Fernandinho"
    assert title == "Faz Chover"


def test_validate_cifraclub_url():
    assert validate_cifraclub_url("https://www.cifraclub.com.br/fernandinho/faz-chover/").startswith(
        "https://www.cifraclub.com.br/"
    )
    with pytest.raises(ValueError):
        validate_cifraclub_url("http://www.cifraclub.com.br/x")


def _make_sine_wav(midi_notes: list[int], sec_per_note: float = 0.5, sr: int = 16000) -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        samples = []
        for m in midi_notes:
            freq = midi_to_hz(m)
            n = int(sr * sec_per_note)
            for i in range(n):
                val = int(12000 * math.sin(2 * math.pi * freq * i / sr))
                samples.append(struct.pack("<h", val))
        wf.writeframes(b"".join(samples))
    return buf.getvalue()


def test_acapella_wav_pitch_and_dtw_alignment():
    # Música original em C4, D4, E4, F4, G4, A4, G4, F4
    orig_midi = [60, 62, 64, 65, 67, 69, 67, 65]
    song_contour = [[i * 0.5, float(m)] for i, m in enumerate(orig_midi)]

    # Cantor canta 3 semitons abaixo: A3(57), B3(59), C#4(61), D4(62), E4(64), F#4(66), E4(64), D4(62)
    singer_wav = _make_sine_wav([m - 3 for m in orig_midi], sec_per_note=0.5)
    assert validate_audio_magic_bytes(singer_wav) == "wav"

    extracted = extract_pitch_contour_from_wav(singer_wav)
    assert len(extracted) >= 8

    shift, conf = match_acapella_shift(extracted, song_contour)
    assert shift == -3
    assert conf > 0.5
