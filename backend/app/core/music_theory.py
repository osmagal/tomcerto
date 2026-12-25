"""
Módulo puro de Teoria Musical do TomCerto.
Inclui conversões Hz <-> MIDI <-> Nota, transposição ótima por percentis,
detecção de zonas de perigo vocal, calculadora ergonômica de capotraste,
CifraClubLinkBuilder desacoplado e gerador de cartão para WhatsApp.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Iterable, Optional
from urllib.parse import urlencode, urlparse, urlunparse, parse_qs

NOTE_NAMES_SHARP = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
NOTE_NAMES_FLAT = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"]

# Mapeamento canônico de tonalidades (usando grafias mais comuns no Brasil/Cifra Club)
CANONICAL_MAJOR_KEYS = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"]
CANONICAL_MINOR_KEYS = ["Cm", "C#m", "Dm", "Ebm", "Em", "Fm", "F#m", "Gm", "G#m", "Am", "Bbm", "Bm"]

NOTE_TO_SEMITONE = {
    "C": 0, "B#": 0,
    "C#": 1, "Db": 1,
    "D": 2,
    "D#": 3, "Eb": 3,
    "E": 4, "Fb": 4,
    "F": 5, "E#": 5,
    "F#": 6, "Gb": 6,
    "G": 7,
    "G#": 8, "Ab": 8,
    "A": 9,
    "A#": 10, "Bb": 10,
    "B": 11, "Cb": 11,
}

# Tonalidades desconfortáveis no violão sem capotraste (muitas pestanas)
UNCOMFORTABLE_GUITAR_ROOTS = {1, 3, 6, 8, 10}  # C#/Db, D#/Eb, F#/Gb, G#/Ab, A#/Bb

# Formatos abertos preferidos no violão (em ordem de ergonomia)
OPEN_MAJOR_SHAPES = [("G", 7), ("C", 0), ("D", 2), ("A", 9), ("E", 4)]
OPEN_MINOR_SHAPES = [("Em", 4), ("Am", 9), ("Dm", 2)]


def hz_to_midi(hz: float) -> float:
    if hz <= 0:
        raise ValueError("Frequência deve ser positiva")
    return 69.0 + 12.0 * math.log2(hz / 440.0)


def midi_to_hz(midi: float) -> float:
    return 440.0 * (2.0 ** ((midi - 69.0) / 12.0))


def midi_to_note_name(midi: int | float, prefer_flats: bool = False) -> str:
    m = int(round(midi))
    octave = (m // 12) - 1
    pc = m % 12
    names = NOTE_NAMES_FLAT if prefer_flats else NOTE_NAMES_SHARP
    return f"{names[pc]}{octave}"


def note_name_to_midi(note: str) -> int:
    s = note.strip()
    if len(s) < 2:
        raise ValueError(f"Nota inválida: {note}")
    if s[1] in ("#", "b"):
        pitch_part = s[:2]
        octave_part = s[2:]
    else:
        pitch_part = s[:1]
        octave_part = s[1:]
    if pitch_part not in NOTE_TO_SEMITONE:
        raise ValueError(f"Nota inválida: {note}")
    octave = int(octave_part)
    return (octave + 1) * 12 + NOTE_TO_SEMITONE[pitch_part]


def parse_key(key_str: str) -> tuple[int, bool]:
    """Retorna (pitch_class 0..11, is_minor)."""
    s = key_str.strip()
    if not s:
        raise ValueError("Tonalidade vazia")
    is_minor = s.endswith("m") and not s.endswith("dim")
    root = s[:-1] if is_minor else s
    if root not in NOTE_TO_SEMITONE:
        raise ValueError(f"Tonalidade desconhecida: {key_str}")
    return NOTE_TO_SEMITONE[root], is_minor


def transpose_key(key_str: str, semitones: int) -> str:
    pc, is_minor = parse_key(key_str)
    new_pc = (pc + semitones) % 12
    return CANONICAL_MINOR_KEYS[new_pc] if is_minor else CANONICAL_MAJOR_KEYS[new_pc]


def compute_semitone_shift(from_key: str, to_key: str) -> int:
    pc_from, _ = parse_key(from_key)
    pc_to, _ = parse_key(to_key)
    diff = (pc_to - pc_from) % 12
    if diff > 6:
        diff -= 12
    return diff


@dataclass
class TranspositionResult:
    recommended_key: str
    semitone_shift: int
    comfort_score: int


def calculate_optimal_transposition(
    song_p10: int,
    song_p90: int,
    song_min: int,
    song_max: int,
    comfort_min: int,
    comfort_max: int,
    abs_min: int,
    abs_max: int,
    original_key: str,
) -> TranspositionResult:
    """
    Calcula o deslocamento ótimo em semitons (-6 a +6) alinhando a faixa p10-p90 da música
    com a faixa de conforto do vocalista, penalizando notas fora da extensão absoluta.
    """
    best_shift = 0
    best_cost = float("inf")

    comfort_center = (comfort_min + comfort_max) / 2.0
    song_center = (song_p10 + song_p90) / 2.0

    for shift in range(-6, 7):
        s_p10 = song_p10 + shift
        s_p90 = song_p90 + shift
        s_min = song_min + shift
        s_max = song_max + shift

        # Penalidade pesada por ultrapassar a extensão absoluta do cantor
        abs_over = max(0, abs_min - s_min) + max(0, s_max - abs_max)
        # Penalidade moderada por sair da zona confortável (p10-p90)
        comfort_over = max(0, comfort_min - s_p10) + max(0, s_p90 - comfort_max)
        # Penalidade leve de distância do centro de conforto e de mudança brusca de tom
        center_dist = abs((song_center + shift) - comfort_center)
        shift_penalty = abs(shift) * 0.15

        cost = (abs_over * 12.0) + (comfort_over * 4.0) + (center_dist * 0.6) + shift_penalty
        if cost < best_cost:
            best_cost = cost
            best_shift = shift

    # Converte custo em score de conforto (0 a 100)
    s_p10 = song_p10 + best_shift
    s_p90 = song_p90 + best_shift
    s_min = song_min + best_shift
    s_max = song_max + best_shift

    penalty_points = (
        (max(0, abs_min - s_min) + max(0, s_max - abs_max)) * 12
        + (max(0, comfort_min - s_p10) + max(0, s_p90 - comfort_max)) * 5
    )
    comfort_score = max(0, min(100, int(round(100 - penalty_points))))

    return TranspositionResult(
        recommended_key=transpose_key(original_key, best_shift),
        semitone_shift=best_shift,
        comfort_score=comfort_score,
    )


def find_danger_zones(
    melody_contour: Iterable[list[float]],
    semitone_shift: int,
    abs_min: int,
    abs_max: int,
    comfort_min: int,
    comfort_max: int,
) -> list[dict]:
    """
    Identifica trechos contínuos (start_sec..end_sec) onde a melodia transposta
    se aproxima ou ultrapassa os limites extremos do cantor.
    """
    zones: list[dict] = []
    current: Optional[dict] = None

    for point in melody_contour:
        if len(point) < 2:
            continue
        ts, raw_midi = float(point[0]), float(point[1])
        shifted = raw_midi + semitone_shift

        zone_type: Optional[str] = None
        if shifted > abs_max:
            zone_type = "high"
        elif shifted >= comfort_max:
            zone_type = "high_edge"
        elif shifted < abs_min:
            zone_type = "low"
        elif shifted <= comfort_min:
            zone_type = "low_edge"

        if zone_type is not None:
            if current and current["type"] == zone_type and (ts - current["end_sec"]) <= 1.2:
                current["end_sec"] = round(ts, 1)
                if ("high" in zone_type and shifted > current["_peak"]) or (
                    "low" in zone_type and shifted < current["_peak"]
                ):
                    current["_peak"] = shifted
            else:
                if current:
                    zones.append(_finalize_zone(current))
                current = {
                    "start_sec": round(ts, 1),
                    "end_sec": round(ts, 1),
                    "_peak": shifted,
                    "type": zone_type,
                }
        else:
            if current:
                zones.append(_finalize_zone(current))
                current = None

    if current:
        zones.append(_finalize_zone(current))

    # Filtra micro-picos isolados (< 0.5s) para evitar ruído visual
    return [z for z in zones if (z["end_sec"] - z["start_sec"]) >= 0.5][:15]


def _finalize_zone(z: dict) -> dict:
    peak_midi = int(round(z["_peak"]))
    return {
        "start_sec": z["start_sec"],
        "end_sec": z["end_sec"],
        "peak_midi": peak_midi,
        "peak_note": midi_to_note_name(peak_midi),
        "type": z["type"],
    }


def suggest_capo(target_key: str, instrument: str = "guitar") -> Optional[dict]:
    """
    Sugere posição ergonômica de capotraste (casas 1..7) quando o tom-alvo absoluto
    gera acordes desconfortáveis no violão.
    """
    if instrument not in ("guitar", "ukulele"):
        return None

    target_pc, is_minor = parse_key(target_key)
    shapes = OPEN_MINOR_SHAPES if is_minor else OPEN_MAJOR_SHAPES

    # Se já é um tom aberto confortável, não precisa de capo
    if target_pc not in UNCOMFORTABLE_GUITAR_ROOTS:
        return None

    best_option: Optional[dict] = None
    best_score = float("inf")

    for shape_name, shape_pc in shapes:
        fret = (target_pc - shape_pc) % 12
        if 1 <= fret <= 7:
            # Prefere casas mais baixas (1..5) e formatos mais naturais
            score = fret + (0.3 * shapes.index((shape_name, shape_pc)))
            if score < best_score:
                best_score = score
                best_option = {
                    "fret": fret,
                    "chord_shape": shape_name,
                    "reason": f"Mantém acordes abertos no formato de {shape_name} (casa {fret})",
                }

    return best_option


class CifraClubLinkBuilder:
    """
    Módulo isolado e versionável para construção de deep links do Cifra Club (RNF03).
    """

    VERSION = "v1"
    ALLOWED_HOST = "www.cifraclub.com.br"

    @classmethod
    def build_url(
        cls,
        canonical_url: Optional[str],
        target_key: str,
        instrument: Optional[str] = None,
    ) -> Optional[str]:
        if not canonical_url:
            return None

        parsed = urlparse(canonical_url.strip())
        if parsed.scheme not in ("http", "https") or parsed.netloc.lower() != cls.ALLOWED_HOST:
            return None

        query = parse_qs(parsed.query)
        query["key"] = [target_key]
        if instrument in ("guitar", "ukulele", "keyboard", "bass"):
            instrument_map = {
                "guitar": "violao",
                "ukulele": "ukulele",
                "keyboard": "teclado",
                "bass": "baixo",
            }
            query["instrument"] = [instrument_map[instrument]]

        new_query = urlencode(query, doseq=True)
        path = parsed.path if parsed.path.endswith("/") else f"{parsed.path}/"
        return urlunparse(("https", cls.ALLOWED_HOST, path, "", new_query, ""))


def build_whatsapp_share_text(
    title: str,
    artist: str,
    original_key: str,
    recommended_key: str,
    semitone_shift: int,
    capo_suggestion: Optional[dict],
    cifraclub_url: Optional[str],
) -> str:
    shift_label = f"{semitone_shift:+d} semitons" if semitone_shift != 0 else "tom original"
    lines = [
        f"🎵 {title} ({artist})",
        f"Tom original: {original_key} → Tom definido: {recommended_key} ({shift_label})",
    ]
    if capo_suggestion and capo_suggestion.get("fret", 0) > 0:
        lines.append(
            f"🎸 Violão: {recommended_key} (ou formato de {capo_suggestion['chord_shape']} com capo na {capo_suggestion['fret']}ª casa)"
        )
    else:
        lines.append(f"🎸 Violão/Teclado: {recommended_key}")

    if cifraclub_url:
        lines.append(f"🔗 {cifraclub_url}")

    return "\n".join(lines)
