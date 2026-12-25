const NOTE_NAMES_SHARP = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const NOTE_NAMES_FLAT = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];

export const CANONICAL_MAJOR_KEYS = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
export const CANONICAL_MINOR_KEYS = ["Cm", "C#m", "Dm", "Ebm", "Em", "Fm", "F#m", "Gm", "G#m", "Am", "Bbm", "Bm"];

const NOTE_TO_SEMITONE: Record<string, number> = {
  C: 0, "B#": 0,
  "C#": 1, Db: 1,
  D: 2,
  "D#": 3, Eb: 3,
  E: 4, Fb: 4,
  F: 5, "E#": 5,
  "F#": 6, Gb: 6,
  G: 7,
  "G#": 8, Ab: 8,
  A: 9,
  "A#": 10, Bb: 10,
  B: 11, Cb: 11,
};

const UNCOMFORTABLE_GUITAR_ROOTS = new Set([1, 3, 6, 8, 10]);

const OPEN_MAJOR_SHAPES: Array<[string, number]> = [
  ["G", 7],
  ["C", 0],
  ["D", 2],
  ["A", 9],
  ["E", 4],
];

const OPEN_MINOR_SHAPES: Array<[string, number]> = [
  ["Em", 4],
  ["Am", 9],
  ["Dm", 2],
];

export interface CapoSuggestion {
  fret: number;
  chord_shape: string;
  reason: string;
}

export interface DangerZone {
  start_sec: number;
  end_sec: number;
  peak_midi: number;
  peak_note: string;
  type: "high" | "high_edge" | "low" | "low_edge";
}

export interface TranspositionResult {
  recommended_key: string;
  semitone_shift: number;
  comfort_score: number;
}

export function hzToMidi(hz: number): number {
  if (hz <= 0) throw new Error("Frequência deve ser positiva");
  return 69 + 12 * Math.log2(hz / 440);
}

export function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function midiToNoteName(midi: number, preferFlats = false): string {
  const m = Math.round(midi);
  const octave = Math.floor(m / 12) - 1;
  const pc = ((m % 12) + 12) % 12;
  const names = preferFlats ? NOTE_NAMES_FLAT : NOTE_NAMES_SHARP;
  return `${names[pc]}${octave}`;
}

export function parseKey(keyStr: string): { pitchClass: number; isMinor: boolean } {
  const s = keyStr.trim();
  if (!s) throw new Error("Tonalidade vazia");
  const isMinor = s.endsWith("m") && !s.endsWith("dim");
  const root = isMinor ? s.slice(0, -1) : s;
  if (!(root in NOTE_TO_SEMITONE)) throw new Error(`Tonalidade desconhecida: ${keyStr}`);
  return { pitchClass: NOTE_TO_SEMITONE[root], isMinor };
}

export function transposeKey(keyStr: string, semitones: number): string {
  const { pitchClass, isMinor } = parseKey(keyStr);
  const newPc = ((pitchClass + semitones) % 12 + 12) % 12;
  return isMinor ? CANONICAL_MINOR_KEYS[newPc] : CANONICAL_MAJOR_KEYS[newPc];
}

export function computeSemitoneShift(fromKey: string, toKey: string): number {
  const from = parseKey(fromKey);
  const to = parseKey(toKey);
  let diff = ((to.pitchClass - from.pitchClass) % 12 + 12) % 12;
  if (diff > 6) diff -= 12;
  return diff;
}

export function estimateVoiceType(minMidi: number, maxMidi: number): string {
  const center = (minMidi + maxMidi) / 2;
  if (center >= 67) return "soprano";
  if (center >= 63) return "mezzo";
  if (center >= 59) return "contralto";
  if (center >= 56) return "tenor";
  if (center >= 51) return "baritono";
  return "baixo";
}

export function calculateOptimalTransposition(params: {
  songP10: number;
  songP90: number;
  songMin: number;
  songMax: number;
  comfortMin: number;
  comfortMax: number;
  absMin: number;
  absMax: number;
  originalKey: string;
}): TranspositionResult {
  const { songP10, songP90, songMin, songMax, comfortMin, comfortMax, absMin, absMax, originalKey } = params;

  let bestShift = 0;
  let bestCost = Number.POSITIVE_INFINITY;
  const comfortCenter = (comfortMin + comfortMax) / 2;
  const songCenter = (songP10 + songP90) / 2;

  for (let shift = -6; shift <= 6; shift++) {
    const sP10 = songP10 + shift;
    const sP90 = songP90 + shift;
    const sMin = songMin + shift;
    const sMax = songMax + shift;

    const absOver = Math.max(0, absMin - sMin) + Math.max(0, sMax - absMax);
    const comfortOver = Math.max(0, comfortMin - sP10) + Math.max(0, sP90 - comfortMax);
    const centerDist = Math.abs(songCenter + shift - comfortCenter);
    const shiftPenalty = Math.abs(shift) * 0.15;

    const cost = absOver * 12 + comfortOver * 4 + centerDist * 0.6 + shiftPenalty;
    if (cost < bestCost) {
      bestCost = cost;
      bestShift = shift;
    }
  }

  const sP10 = songP10 + bestShift;
  const sP90 = songP90 + bestShift;
  const sMin = songMin + bestShift;
  const sMax = songMax + bestShift;

  const penaltyPoints =
    (Math.max(0, absMin - sMin) + Math.max(0, sMax - absMax)) * 12 +
    (Math.max(0, comfortMin - sP10) + Math.max(0, sP90 - comfortMax)) * 5;

  const comfortScore = Math.max(0, Math.min(100, Math.round(100 - penaltyPoints)));

  return {
    recommended_key: transposeKey(originalKey, bestShift),
    semitone_shift: bestShift,
    comfort_score: comfortScore,
  };
}

export function findDangerZones(
  melodyContour: number[][],
  semitoneShift: number,
  absMin: number,
  absMax: number,
  comfortMin: number,
  comfortMax: number
): DangerZone[] {
  const zones: DangerZone[] = [];
  let current: { start_sec: number; end_sec: number; _peak: number; type: DangerZone["type"] } | null = null;

  const finalize = (z: { start_sec: number; end_sec: number; _peak: number; type: DangerZone["type"] }): DangerZone => {
    const peakMidi = Math.round(z._peak);
    return {
      start_sec: z.start_sec,
      end_sec: z.end_sec,
      peak_midi: peakMidi,
      peak_note: midiToNoteName(peakMidi),
      type: z.type,
    };
  };

  for (const pt of melodyContour) {
    if (!Array.isArray(pt) || pt.length < 2) continue;
    const ts = Number(pt[0]);
    const shifted = Number(pt[1]) + semitoneShift;

    let zoneType: DangerZone["type"] | null = null;
    if (shifted > absMax) zoneType = "high";
    else if (shifted >= comfortMax) zoneType = "high_edge";
    else if (shifted < absMin) zoneType = "low";
    else if (shifted <= comfortMin) zoneType = "low_edge";

    if (zoneType) {
      if (current && current.type === zoneType && ts - current.end_sec <= 1.2) {
        current.end_sec = Math.round(ts * 10) / 10;
        if ((zoneType.includes("high") && shifted > current._peak) || (zoneType.includes("low") && shifted < current._peak)) {
          current._peak = shifted;
        }
      } else {
        if (current) zones.push(finalize(current));
        current = {
          start_sec: Math.round(ts * 10) / 10,
          end_sec: Math.round(ts * 10) / 10,
          _peak: shifted,
          type: zoneType,
        };
      }
    } else if (current) {
      zones.push(finalize(current));
      current = null;
    }
  }

  if (current) zones.push(finalize(current));
  return zones.filter((z) => z.end_sec - z.start_sec >= 0.5).slice(0, 15);
}

export function suggestCapo(targetKey: string, instrument = "guitar"): CapoSuggestion | null {
  if (instrument !== "guitar" && instrument !== "ukulele") return null;
  const { pitchClass, isMinor } = parseKey(targetKey);
  if (!UNCOMFORTABLE_GUITAR_ROOTS.has(pitchClass)) return null;

  const shapes = isMinor ? OPEN_MINOR_SHAPES : OPEN_MAJOR_SHAPES;
  let bestOption: CapoSuggestion | null = null;
  let bestScore = Number.POSITIVE_INFINITY;

  shapes.forEach(([shapeName, shapePc], idx) => {
    const fret = ((pitchClass - shapePc) % 12 + 12) % 12;
    if (fret >= 1 && fret <= 7) {
      const score = fret + 0.3 * idx;
      if (score < bestScore) {
        bestScore = score;
        bestOption = {
          fret,
          chord_shape: shapeName,
          reason: `Mantém acordes abertos no formato de ${shapeName} (casa ${fret})`,
        };
      }
    }
  });

  return bestOption;
}

export class CifraClubLinkBuilder {
  static readonly VERSION = "v1";
  static readonly ALLOWED_HOST = "www.cifraclub.com.br";

  static buildUrl(canonicalUrl: string | null | undefined, targetKey: string, instrument?: string): string | null {
    if (!canonicalUrl) return null;
    try {
      const parsed = new URL(canonicalUrl.trim());
      if ((parsed.protocol !== "http:" && parsed.protocol !== "https:") || parsed.hostname.toLowerCase() !== this.ALLOWED_HOST) {
        return null;
      }
      parsed.protocol = "https:";
      if (!parsed.pathname.endsWith("/")) parsed.pathname = `${parsed.pathname}/`;
      parsed.searchParams.set("key", targetKey);

      const instMap: Record<string, string> = {
        guitar: "violao",
        ukulele: "ukulele",
        keyboard: "teclado",
        bass: "baixo",
      };
      if (instrument && instMap[instrument]) {
        parsed.searchParams.set("instrument", instMap[instrument]);
      }
      return parsed.toString();
    } catch {
      return null;
    }
  }
}

export function buildWhatsappShareText(params: {
  title: string;
  artist: string;
  originalKey: string;
  recommendedKey: string;
  semitoneShift: number;
  capoSuggestion: CapoSuggestion | null;
  cifraclubUrl: string | null;
}): string {
  const { title, artist, originalKey, recommendedKey, semitoneShift, capoSuggestion, cifraclubUrl } = params;
  const shiftLabel = semitoneShift !== 0 ? `${semitoneShift > 0 ? "+" : ""}${semitoneShift} semitons` : "tom original";
  const lines = [
    `🎵 ${title} (${artist})`,
    `Tom original: ${originalKey} → Tom definido: ${recommendedKey} (${shiftLabel})`,
  ];

  if (capoSuggestion && capoSuggestion.fret > 0) {
    lines.push(
      `🎸 Violão: ${recommendedKey} (ou formato de ${capoSuggestion.chord_shape} com capo na ${capoSuggestion.fret}ª casa)`
    );
  } else {
    lines.push(`🎸 Violão/Teclado: ${recommendedKey}`);
  }

  if (cifraclubUrl) lines.push(`🔗 ${cifraclubUrl}`);
  return lines.join("\n");
}
