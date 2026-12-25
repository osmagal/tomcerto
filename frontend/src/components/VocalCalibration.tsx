import React, { useEffect, useRef, useState } from "react";
import { PitchDetector } from "pitchy";
import { Mic, MicOff, CheckCircle2 } from "lucide-react";
import { api, VocalProfile } from "../lib/api";
import { estimateVoiceType, hzToMidi, midiToNoteName } from "../lib/musicUtils";

interface Props {
  initialProfile: VocalProfile | null;
  onSaved: (profile: VocalProfile) => void;
}

type Step = 1 | 2 | 3;

export const VocalCalibration: React.FC<Props> = ({ initialProfile, onSaved }) => {
  const [step, setStep] = useState<Step>(1);
  const [listening, setListening] = useState(false);
  const [currentNote, setCurrentNote] = useState<string>("--");
  const [currentMidi, setCurrentMidi] = useState<number | null>(null);
  const [clarity, setClarity] = useState(0);

  const [displayName, setDisplayName] = useState(initialProfile?.display_name || "Vocalista");
  const [instrument, setInstrument] = useState<VocalProfile["preferred_instrument"]>(
    initialProfile?.preferred_instrument || "guitar"
  );
  const [lowMidi, setLowMidi] = useState<number>(initialProfile?.comfort_min_midi || 48);
  const [highMidi, setHighMidi] = useState<number>(initialProfile?.comfort_max_midi || 65);
  const [freeSamples, setFreeSamples] = useState<number[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);

  const stopMic = () => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    audioCtxRef.current?.close();
    audioCtxRef.current = null;
    streamRef.current = null;
    setListening(false);
  };

  useEffect(() => () => stopMic(), []);

  const startMic = async () => {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const ctx = new AudioContext();
      const source = ctx.createMediaStreamSource(stream);

      // Filtro passa-banda vocal (80 Hz - 1100 Hz) conforme RNF02
      const highpass = ctx.createBiquadFilter();
      highpass.type = "highpass";
      highpass.frequency.value = 80;

      const lowpass = ctx.createBiquadFilter();
      lowpass.type = "lowpass";
      lowpass.frequency.value = 1100;

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;

      source.connect(highpass);
      highpass.connect(lowpass);
      lowpass.connect(analyser);

      const detector = PitchDetector.forFloat32Array(analyser.fftSize);
      const buffer = new Float32Array(detector.inputLength);

      audioCtxRef.current = ctx;
      streamRef.current = stream;
      setListening(true);

      const tick = () => {
        analyser.getFloatTimeDomainData(buffer);
        const [pitch, pitchClarity] = detector.findPitch(buffer, ctx.sampleRate);
        if (pitchClarity > 0.85 && pitch >= 75 && pitch <= 1100) {
          const midi = Math.round(hzToMidi(pitch));
          setCurrentMidi(midi);
          setCurrentNote(midiToNoteName(midi));
          setClarity(Math.round(pitchClarity * 100));

          setStep((activeStep) => {
            if (activeStep === 1) setLowMidi((prev) => Math.min(prev, midi));
            if (activeStep === 2) setHighMidi((prev) => Math.max(prev, midi));
            if (activeStep === 3) setFreeSamples((prev) => [...prev.slice(-120), midi]);
            return activeStep;
          });
        }
        rafRef.current = requestAnimationFrame(tick);
      };
      tick();
    } catch (err: any) {
      setError(err?.message || "Não foi possível acessar o microfone.");
    }
  };

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    stopMic();
    try {
      const sorted = [...freeSamples].sort((a, b) => a - b);
      const p10 = sorted.length >= 10 ? sorted[Math.floor(sorted.length * 0.1)] : lowMidi;
      const p90 = sorted.length >= 10 ? sorted[Math.floor(sorted.length * 0.9)] : highMidi;
      const comfortMin = Math.max(24, Math.min(lowMidi, p10));
      const comfortMax = Math.min(96, Math.max(highMidi, p90));
      const minAbs = Math.max(24, comfortMin - 3);
      const maxAbs = Math.min(96, comfortMax + 3);

      const payload: VocalProfile = {
        display_name: displayName,
        voice_type: estimateVoiceType(comfortMin, comfortMax),
        min_midi: minAbs,
        max_midi: maxAbs,
        comfort_min_midi: comfortMin,
        comfort_max_midi: comfortMax,
        preferred_instrument: instrument,
      };
      const saved = await api.upsertVocalProfile(payload);
      onSaved({ ...payload, ...saved });
    } catch (err: any) {
      setError(err?.message || "Erro ao salvar perfil vocal.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold text-white">Calibração Vocal</h2>
          <p className="text-xs text-slate-400">Passo {step} de 3 — Filtro vocal 80–1100 Hz ativo</p>
        </div>
        <button
          onClick={listening ? stopMic : startMic}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium transition ${
            listening ? "bg-rose-600 hover:bg-rose-500 text-white" : "bg-emerald-600 hover:bg-emerald-500 text-white"
          }`}
        >
          {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          {listening ? "Parar Mic" : "Ativar Mic"}
        </button>
      </div>

      {/* Afinador Visual */}
      <div className="rounded-xl bg-slate-950 border border-slate-800 p-4 flex items-center justify-between">
        <div>
          <span className="text-xs uppercase tracking-wider text-slate-400">Nota Detectada</span>
          <div className="text-3xl font-bold text-emerald-400 mt-1">{currentNote}</div>
        </div>
        <div className="text-right">
          <span className="text-xs text-slate-400">Estabilidade</span>
          <div className="w-28 h-2 bg-slate-800 rounded-full overflow-hidden mt-2">
            <div className="h-full bg-emerald-500 transition-all" style={{ width: `${clarity}%` }} />
          </div>
          <span className="text-[11px] text-slate-500">{currentMidi ? `MIDI ${currentMidi}` : "Aguardando voz"}</span>
        </div>
      </div>

      {/* Passos Guiados */}
      <div className="grid grid-cols-3 gap-2 text-center text-xs">
        <button
          onClick={() => setStep(1)}
          className={`p-3 rounded-xl border ${step === 1 ? "border-emerald-500 bg-emerald-500/10" : "border-slate-800 bg-slate-950"}`}
        >
          <div className="font-semibold text-white">1. Nota Grave</div>
          <div className="text-emerald-400 mt-1">{midiToNoteName(lowMidi)}</div>
        </button>
        <button
          onClick={() => setStep(2)}
          className={`p-3 rounded-xl border ${step === 2 ? "border-emerald-500 bg-emerald-500/10" : "border-slate-800 bg-slate-950"}`}
        >
          <div className="font-semibold text-white">2. Nota Aguda</div>
          <div className="text-emerald-400 mt-1">{midiToNoteName(highMidi)}</div>
        </button>
        <button
          onClick={() => setStep(3)}
          className={`p-3 rounded-xl border ${step === 3 ? "border-emerald-500 bg-emerald-500/10" : "border-slate-800 bg-slate-950"}`}
        >
          <div className="font-semibold text-white">3. Trecho Livre</div>
          <div className="text-slate-400 mt-1">{freeSamples.length} amostras</div>
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="text-xs text-slate-400 block mb-1">Seu Nome</label>
          <input
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-sm text-white"
          />
        </div>
        <div>
          <label className="text-xs text-slate-400 block mb-1">Instrumento Padrão</label>
          <select
            value={instrument}
            onChange={(e) => setInstrument(e.target.value as any)}
            className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-sm text-white"
          >
            <option value="guitar">Violão / Guitarra</option>
            <option value="keyboard">Teclado / Piano</option>
            <option value="bass">Contrabaixo</option>
            <option value="ukulele">Ukulele</option>
          </select>
        </div>
      </div>

      {error && <p className="text-xs text-rose-400">{error}</p>}

      <button
        onClick={handleSave}
        disabled={saving}
        className="w-full flex items-center justify-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold py-2.5 text-sm transition disabled:opacity-50"
      >
        <CheckCircle2 className="w-4 h-4" />
        {saving ? "Salvando..." : "Salvar Tessitura Vocal"}
      </button>
    </div>
  );
};
