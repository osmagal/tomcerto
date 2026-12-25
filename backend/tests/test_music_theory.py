from app.core.music_theory import (
    CifraClubLinkBuilder,
    build_whatsapp_share_text,
    calculate_optimal_transposition,
    compute_semitone_shift,
    find_danger_zones,
    hz_to_midi,
    midi_to_hz,
    midi_to_note_name,
    note_name_to_midi,
    suggest_capo,
    transpose_key,
)


def test_hz_midi_note_roundtrip():
    assert round(hz_to_midi(440.0), 4) == 69.0
    assert round(midi_to_hz(69.0), 4) == 440.0
    assert midi_to_note_name(69) == "A4"
    assert midi_to_note_name(60) == "C4"
    assert note_name_to_midi("B2") == 47
    assert note_name_to_midi("E4") == 64


def test_transpose_and_semitone_shift():
    assert transpose_key("G", -3) == "E"
    assert transpose_key("Em", 2) == "F#m"
    assert transpose_key("C", -2) == "Bb"
    assert compute_semitone_shift("G", "E") == -3
    assert compute_semitone_shift("E", "G") == 3


def test_optimal_transposition_baritone():
    # Barítono: conforto B2(47) .. E4(64), extensão G2(43) .. A4(69)
    # Música original em G com p10=55 (G3), p90=72 (C5) -> precisa descer
    res = calculate_optimal_transposition(
        song_p10=55,
        song_p90=72,
        song_min=52,
        song_max=74,
        comfort_min=47,
        comfort_max=64,
        abs_min=43,
        abs_max=69,
        original_key="G",
    )
    assert res.semitone_shift < 0
    assert 0 <= res.comfort_score <= 100
    assert res.recommended_key == transpose_key("G", res.semitone_shift)


def test_find_danger_zones():
    contour = [
        [10.0, 60.0],
        [10.5, 68.0],
        [11.0, 69.0],
        [11.5, 70.0],  # com shift -2 -> 68 (> comfort 64, <= abs 69 -> high_edge)
        [12.0, 72.0],  # com shift -2 -> 70 (> abs 69 -> high)
        [12.5, 73.0],
    ]
    zones = find_danger_zones(
        contour,
        semitone_shift=-2,
        abs_min=43,
        abs_max=69,
        comfort_min=47,
        comfort_max=64,
    )
    assert len(zones) >= 1
    assert any(z["type"] in ("high", "high_edge") for z in zones)


def test_suggest_capo():
    capo_e = suggest_capo("E", "guitar")
    assert capo_e is None  # E já é aberto

    capo_bb = suggest_capo("Bb", "guitar")
    assert capo_bb is not None
    assert 1 <= capo_bb["fret"] <= 7
    assert capo_bb["chord_shape"] in ("G", "C", "D", "A", "E")


def test_cifraclub_link_builder_and_whatsapp():
    url = CifraClubLinkBuilder.build_url(
        "https://www.cifraclub.com.br/artista/musica",
        target_key="E",
        instrument="guitar",
    )
    assert url == "https://www.cifraclub.com.br/artista/musica/?key=E&instrument=violao"

    # Domínio inválido deve ser rejeitado
    assert CifraClubLinkBuilder.build_url("https://evil.com/x", "E") is None

    text = build_whatsapp_share_text(
        title="Música Exemplo",
        artist="Artista Exemplo",
        original_key="G",
        recommended_key="E",
        semitone_shift=-3,
        capo_suggestion={"fret": 2, "chord_shape": "D"},
        cifraclub_url=url,
    )
    assert "Tom original: G → Tom definido: E" in text
    assert "capo na 2ª casa" in text
