const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const KEYS = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];

export function hzToMidi(hz: number): number {
  return 69 + 12 * Math.log2(hz / 440);
}

export function midiToNoteName(midi: number): string {
  const m = Math.round(midi);
  const octave = Math.floor(m / 12) - 1;
  const pc = ((m % 12) + 12) % 12;
  return `${NOTE_NAMES[pc]}${octave}`;
}

export function transposeKeyName(key: string, delta: number): string {
  const isMinor = key.endsWith("m");
  const root = isMinor ? key.slice(0, -1) : key;
  const alias: Record<string, string> = { Db: "C#", "D#": "Eb", Gb: "F#", "G#": "Ab", "A#": "Bb" };
  const normRoot = alias[root] || root;
  const idx = KEYS.indexOf(normRoot);
  if (idx === -1) return key;
  const next = KEYS[((idx + delta) % 12 + 12) % 12];
  return isMinor ? `${next}m` : next;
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

export function formatTimeSec(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

/** Encodes Float32 mono audio buffer into PCM 16-bit WAV Blob */
export function encodeWavPcm16(samples: Float32Array, sampleRate: number): Blob {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, samples.length * 2, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }

  return new Blob([buffer], { type: "audio/wav" });
}
