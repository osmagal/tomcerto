function subsequenceDtwDistance(query: number[], ref: number[]): number {
  const n = query.length;
  const m = ref.length;
  if (n === 0 || m === 0) return Number.POSITIVE_INFINITY;

  let prev = new Float64Array(m + 1).fill(0);
  let curr = new Float64Array(m + 1).fill(Number.POSITIVE_INFINITY);

  for (let i = 1; i <= n; i++) {
    curr.fill(Number.POSITIVE_INFINITY);
    for (let j = 1; j <= m; j++) {
      const cost = Math.abs(query[i - 1] - ref[j - 1]);
      curr[j] = cost + Math.min(prev[j], curr[j - 1], prev[j - 1]);
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }

  let minFinal = Number.POSITIVE_INFINITY;
  for (let j = 1; j <= m; j++) {
    if (prev[j] < minFinal) minFinal = prev[j];
  }
  return minFinal / n;
}

export interface DtwMatchRequest {
  singerMidi: number[];
  songContour: number[][];
}

self.onmessage = (event: MessageEvent<DtwMatchRequest>) => {
  const { singerMidi, songContour } = event.data;
  const ref = songContour.filter((p) => Array.isArray(p) && p.length >= 2).map((p) => p[1]);

  if (singerMidi.length < 4 || ref.length < 4) {
    self.postMessage({ error: "Trecho vocal insuficiente para alinhamento melódico." });
    return;
  }

  let bestShift = 0;
  let bestDist = Number.POSITIVE_INFINITY;
  let secondBest = Number.POSITIVE_INFINITY;

  for (let shift = -6; shift <= 6; shift++) {
    const shiftedRef = ref.map((v) => v + shift);
    const dist = subsequenceDtwDistance(singerMidi, shiftedRef);
    if (dist < bestDist) {
      secondBest = bestDist;
      bestDist = dist;
      bestShift = shift;
    } else if (dist < secondBest) {
      secondBest = dist;
    }
  }

  const margin = Math.max(0, secondBest - bestDist);
  const confidence = Math.max(0, Math.min(1, (1 / (1 + bestDist * 0.5)) * (0.7 + Math.min(0.3, margin * 0.2))));

  self.postMessage({
    semitone_shift: bestShift,
    confidence: Math.round(confidence * 100) / 100,
  });
};
