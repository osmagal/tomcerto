import { PitchDetector } from "pitchy";
import { hzToMidi } from "../lib/music-theory";

const KRUMHANSL_MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const KRUMHANSL_MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
const MAJOR_KEYS = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
const MINOR_KEYS = ["Cm", "C#m", "Dm", "Ebm", "Em", "Fm", "F#m", "Gm", "G#m", "Am", "Bbm", "Bm"];

function pearsonCorrelation(x: number[], y: number[]): number {
  const n = x.length;
  const meanX = x.reduce((a, b) => a + b, 0) / n;
  const meanY = y.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let denX = 0;
  let denY = 0;
  for (let i = 0; i < n; i++) {
    const dx = x[i] - meanX;
    const dy = y[i] - meanY;
    num += dx * dy;
    denX += dx * dx;
    denY += dy * dy;
  }
  return denX === 0 || denY === 0 ? 0 : num / Math.sqrt(denX * denY);
}

function detectKeyKrumhansl(midiNotes: number[]): { key: string; confidence: number } {
  if (midiNotes.length === 0) return { key: "C", confidence: 0 };
  const hist = new Array<number>(12).fill(0);
  for (const m of midiNotes) {
    const pc = ((Math.round(m) % 12) + 12) % 12;
    hist[pc] += 1;
  }
  const sum = hist.reduce((a, b) => a + b, 0);
  const normHist = hist.map((v) => v / (sum || 1));

  let bestKey = "C";
  let bestCorr = -1;

  for (let shift = 0; shift < 12; shift++) {
    const rotatedMajor = KRUMHANSL_MAJOR.map((_, i) => KRUMHANSL_MAJOR[(i - shift + 12) % 12]);
    const corrMaj = pearsonCorrelation(normHist, rotatedMajor);
    if (corrMaj > bestCorr) {
      bestCorr = corrMaj;
      bestKey = MAJOR_KEYS[shift];
    }

    const rotatedMinor = KRUMHANSL_MINOR.map((_, i) => KRUMHANSL_MINOR[(i - shift + 12) % 12]);
    const corrMin = pearsonCorrelation(normHist, rotatedMinor);
    if (corrMin > bestCorr) {
      bestCorr = corrMin;
      bestKey = MINOR_KEYS[shift];
    }
  }

  return {
    key: bestKey,
    confidence: Math.round(Math.max(0, Math.min(1, (bestCorr + 1) / 2)) * 1000) / 1000,
  };
}

export interface AnalyzeSongMessage {
  samples: Float32Array;
  sampleRate: number;
}

self.onmessage = (event: MessageEvent<AnalyzeSongMessage>) => {
  const { samples, sampleRate } = event.data;
  const frameSize = 2048;
  const hopSize = Math.floor(sampleRate * 0.1); // 10 Hz para maior resolução em mixes com instrumentos
  const detector = PitchDetector.forFloat32Array(frameSize);

  const midiVals: number[] = [];
  const contour: Array<[number, number]> = [];

  for (let start = 0; start + frameSize <= samples.length; start += hopSize) {
    const frame = samples.subarray(start, start + frameSize);
    let sumSq = 0;
    for (let i = 0; i < frame.length; i++) sumSq += frame[i] * frame[i];
    const rms = Math.sqrt(sumSq / frame.length);
    if (rms < 0.006) continue;

    const [pitch, clarity] = detector.findPitch(frame, sampleRate);
    if (clarity > 0.48 && pitch >= 85 && pitch <= 1050) {
      const m = hzToMidi(pitch);
      if (m >= 24 && m <= 96) {
        midiVals.push(m);
        const ts = Math.round((start / sampleRate) * 100) / 100;
        contour.push([ts, Math.round(m * 10) / 10]);
      }
    }
  }

  if (midiVals.length < 20) {
    self.postMessage({ error: "Não foi possível detectar voz suficiente no preview oficial." });
    return;
  }

  const sorted = [...midiVals].sort((a, b) => a - b);
  const { key, confidence } = detectKeyKrumhansl(midiVals);

  self.postMessage({
    detected_key: key,
    key_confidence: confidence,
    vocal_min_midi: Math.round(sorted[0]),
    vocal_max_midi: Math.round(sorted[sorted.length - 1]),
    vocal_p10_midi: Math.round(sorted[Math.floor(sorted.length * 0.1)]),
    vocal_median_midi: Math.round(sorted[Math.floor(sorted.length * 0.5)]),
    vocal_p90_midi: Math.round(sorted[Math.floor(sorted.length * 0.9)]),
    melody_contour: contour.slice(0, 400),
  });
};
