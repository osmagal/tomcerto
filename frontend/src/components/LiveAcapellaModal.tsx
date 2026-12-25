import React, { useRef, useState } from "react";
import { Mic, Square, X } from "lucide-react";
import { api } from "../lib/api";
import { encodeWavPcm16 } from "../lib/musicUtils";

interface Props {
  songId: string;
  instrument: string;
  onClose: () => void;
  onMatched: (result: any) => void;
}

export const LiveAcapellaModal: React.FC<Props> = ({ songId, instrument, onClose, onMatched }) => {
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const chunksRef = useRef<Float32Array[]>([]);
  const ctxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);

  const startRecording = async () => {
    setError(null);
    chunksRef.current = [];
    setSeconds(0);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const ctx = new AudioContext({ sampleRate: 16000 });
      const source = ctx.createMediaStreamSource(stream);
      const processor = ctx.createScriptProcessor(4096, 1, 1);

      processor.onaudioprocess = (e) => {
        const input = e.inputBuffer.getChannelData(0);
        chunksRef.current.push(new Float32Array(input));
      };

      source.connect(processor);
      processor.connect(ctx.destination);

      ctxRef.current = ctx;
      streamRef.current = stream;
      setRecording(true);
      timerRef.current = window.setInterval(() => setSeconds((s) => s + 1), 1000);
    } catch (err: any) {
      setError(err?.message || "Erro ao acessar microfone");
    }
  };

  const stopAndMatch = async () => {
    if (timerRef.current) clearInterval(timerRef.current);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    const sr = ctxRef.current?.sampleRate || 16000;
    await ctxRef.current?.close();
    setRecording(false);

    const totalLen = chunksRef.current.reduce((acc, c) => acc + c.length, 0);
    const merged = new Float32Array(totalLen);
    let offset = 0;
    for (const c of chunksRef.current) {
      merged.set(c, offset);
      offset += c.length;
    }

    setLoading(true);
    try {
      const wavBlob = encodeWavPcm16(merged, sr);
      const res = await api.matchAcapella(songId, wavBlob, instrument);
      onMatched(res);
    } catch (err: any) {
      setError(err?.message || "Não foi possível alinhar o trecho cantado");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-bold text-white">Modo Ensaio À Capella</h3>
          <button onClick={onClose} className="text-slate-400 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>
        <p className="text-sm text-slate-300">
          Cante de 10 a 15 segundos de qualquer trecho da música. O sistema alinha o contorno melódico (DTW) e descobre o tom exato em que você entrou.
        </p>

        <div className="rounded-xl bg-slate-950 border border-slate-800 p-5 text-center">
          <div className="text-3xl font-mono font-bold text-emerald-400">{seconds}s</div>
          <div className="text-xs text-slate-500 mt-1">{recording ? "Gravando..." : "Pronto para gravar"}</div>
        </div>

        {error && <p className="text-xs text-rose-400">{error}</p>}

        {!recording ? (
          <button
            onClick={startRecording}
            disabled={loading}
            className="w-full flex items-center justify-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold py-3 text-sm"
          >
            <Mic className="w-4 h-4" /> {loading ? "Alinhando melodia..." : "Começar a Cantar"}
          </button>
        ) : (
          <button
            onClick={stopAndMatch}
            className="w-full flex items-center justify-center gap-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-semibold py-3 text-sm"
          >
            <Square className="w-4 h-4" /> Parar e Detectar Tom
          </button>
        )}
      </div>
    </div>
  );
};
