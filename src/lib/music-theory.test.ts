import { describe, expect, it } from "vitest";
import {
  buildWhatsappShareText,
  calculateOptimalTransposition,
  CifraClubLinkBuilder,
  computeSemitoneShift,
  findDangerZones,
  hzToMidi,
  midiToHz,
  midiToNoteName,
  suggestCapo,
  transposeKey,
} from "./music-theory";

describe("music-theory", () => {
  it("converts Hz <-> MIDI <-> Note Name", () => {
    expect(Math.round(hzToMidi(440))).toBe(69);
    expect(Math.round(midiToHz(69))).toBe(440);
    expect(midiToNoteName(69)).toBe("A4");
    expect(midiToNoteName(60)).toBe("C4");
  });

  it("transposes keys and computes semitone shift", () => {
    expect(transposeKey("G", -3)).toBe("E");
    expect(transposeKey("Em", 2)).toBe("F#m");
    expect(transposeKey("C", -2)).toBe("Bb");
    expect(computeSemitoneShift("G", "E")).toBe(-3);
  });

  it("calculates optimal transposition for baritone", () => {
    const res = calculateOptimalTransposition({
      songP10: 55,
      songP90: 72,
      songMin: 52,
      songMax: 74,
      comfortMin: 47,
      comfortMax: 64,
      absMin: 43,
      absMax: 69,
      originalKey: "G",
    });
    expect(res.semitone_shift).toBeLessThan(0);
    expect(res.comfort_score).toBeGreaterThanOrEqual(0);
    expect(res.comfort_score).toBeLessThanOrEqual(100);
  });

  it("finds danger zones", () => {
    const contour = [
      [10.0, 60.0],
      [11.0, 69.0],
      [11.5, 70.0],
      [12.0, 72.0],
      [12.5, 73.0],
    ];
    const zones = findDangerZones(contour, -2, 43, 69, 47, 64);
    expect(zones.length).toBeGreaterThan(0);
  });

  it("suggests ergonomic capo only when needed", () => {
    expect(suggestCapo("E", "guitar")).toBeNull();
    const bb = suggestCapo("Bb", "guitar");
    expect(bb).not.toBeNull();
    expect(bb!.fret).toBeGreaterThanOrEqual(1);
    expect(bb!.fret).toBeLessThanOrEqual(7);
  });

  it("builds CifraClub URL and WhatsApp card", () => {
    const url = CifraClubLinkBuilder.buildUrl("https://www.cifraclub.com.br/artista/musica", "E", "guitar");
    expect(url).toBe("https://www.cifraclub.com.br/artista/musica/?key=E&instrument=violao");
    expect(CifraClubLinkBuilder.buildUrl("https://evil.com/x", "E")).toBeNull();

    const text = buildWhatsappShareText({
      title: "Música Exemplo",
      artist: "Artista Exemplo",
      originalKey: "G",
      recommendedKey: "E",
      semitoneShift: -3,
      capoSuggestion: { fret: 2, chord_shape: "D", reason: "ok" },
      cifraclubUrl: url,
    });
    expect(text).toContain("Tom original: G → Tom definido: E");
    expect(text).toContain("capo na 2ª casa");
  });
});
