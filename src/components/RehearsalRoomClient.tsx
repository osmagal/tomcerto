"use client";

import React, { useEffect, useState } from "react";
import { ExternalLink, Radio, Users } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

interface Props {
  shareCode?: string;
  initialRoomData?: { room: any; items: any[] } | null;
}

export const RehearsalRoomClient: React.FC<Props> = ({ shareCode: initialCode, initialRoomData = null }) => {
  const [rooms, setRooms] = useState<any[]>([]);
  const [newRoomName, setNewRoomName] = useState("");
  const [activeCode, setActiveCode] = useState(initialCode || "");
  const [roomData, setRoomData] = useState<{ room: any; items: any[] } | null>(initialRoomData);
  const [error, setError] = useState<string | null>(null);

  const loadRoomByCode = async (code: string) => {
    if (!code.trim()) return;
    setError(null);
    try {
      const resp = await fetch(`/api/v1/rooms/public/${code.trim().toUpperCase()}`);
      if (!resp.ok) throw new Error("Sala não encontrada");
      setRoomData(await resp.json());
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Erro ao carregar sala");
    }
  };

  useEffect(() => {
    if (!initialCode) {
      fetch("/api/v1/rooms")
        .then((r) => (r.ok ? r.json() : { rooms: [] }))
        .then((d) => setRooms(d.rooms || []))
        .catch(() => {});
    } else if (!initialRoomData) {
      loadRoomByCode(initialCode);
    }
  }, [initialCode]);

  useEffect(() => {
    if (!roomData?.room?.id) return;
    const supabase = createClient();
    const roomId = roomData.room.id;

    const channel = supabase
      .channel(`room-${roomId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "rehearsal_rooms", filter: `id=eq.${roomId}` }, () =>
        loadRoomByCode(roomData.room.share_code)
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "rehearsal_room_items", filter: `room_id=eq.${roomId}` },
        () => loadRoomByCode(roomData.room.share_code)
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [roomData?.room?.id]);

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRoomName.trim()) return;
    const resp = await fetch("/api/v1/rooms", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: newRoomName.trim() }),
    });
    if (resp.ok) {
      const created = await resp.json();
      setRooms((p) => [created, ...p]);
      setNewRoomName("");
      setActiveCode(created.share_code);
      loadRoomByCode(created.share_code);
    }
  };

  return (
    <div className="space-y-5">
      {!initialCode && (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-4">
          <h2 className="text-lg font-semibold text-white flex items-center gap-2">
            <Users className="w-5 h-5 text-emerald-400" /> Salas de Ensaio
          </h2>
          <form onSubmit={handleCreateRoom} className="flex gap-2">
            <input
              value={newRoomName}
              onChange={(e) => setNewRoomName(e.target.value)}
              placeholder="Nome do culto ou ensaio (ex: Domingo Noite)"
              className="flex-1 rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-sm text-white"
            />
            <button className="px-4 py-2 rounded-xl bg-emerald-500 text-slate-950 font-semibold text-sm">Criar</button>
          </form>

          {rooms.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {rooms.map((r) => (
                <button
                  key={r.id}
                  onClick={() => {
                    setActiveCode(r.share_code);
                    loadRoomByCode(r.share_code);
                  }}
                  className="px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-800 hover:border-emerald-500 text-xs text-slate-200"
                >
                  {r.name} · <span className="text-emerald-400 font-mono">{r.share_code}</span>
                </button>
              ))}
            </div>
          )}

          <div className="flex gap-2 pt-1">
            <input
              value={activeCode}
              onChange={(e) => setActiveCode(e.target.value.toUpperCase())}
              placeholder="Código da sala (ex: DOM-742)"
              className="flex-1 rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-sm text-white font-mono"
            />
            <button
              onClick={() => loadRoomByCode(activeCode)}
              className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-sm font-medium"
            >
              Abrir Sala
            </button>
          </div>
        </div>
      )}

      {error && <p className="text-xs text-rose-400">{error}</p>}

      {roomData && (
        <div className="rounded-2xl border border-emerald-500/30 bg-slate-900 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <div className="flex items-center gap-2 text-xs text-emerald-400 font-semibold uppercase">
                <Radio className="w-3.5 h-3.5 animate-pulse" /> Ao Vivo · Código {roomData.room.share_code}
              </div>
              <h3 className="text-xl font-bold text-white mt-0.5">{roomData.room.name}</h3>
            </div>
            <button
              onClick={() => navigator.clipboard.writeText(`${window.location.origin}/sala/${roomData.room.share_code}`)}
              className="px-3 py-1.5 rounded-lg bg-slate-800 text-xs text-slate-200 hover:text-white"
            >
              Copiar Link da Banda
            </button>
          </div>

          {roomData.items.length === 0 ? (
            <p className="text-sm text-slate-400">Nenhuma música adicionada ao repertório ainda.</p>
          ) : (
            <div className="space-y-2.5">
              {roomData.items.map((item) => {
                const isActive = item.id === roomData.room.active_item_id;
                const analysis = item.user_song_analyses;
                const song = analysis?.songs_cache;
                const key = analysis?.custom_key || analysis?.recommended_key;
                return (
                  <div
                    key={item.id}
                    className={`rounded-xl border p-3.5 flex items-center justify-between gap-3 ${
                      isActive ? "border-emerald-500 bg-emerald-500/10" : "border-slate-800 bg-slate-950"
                    }`}
                  >
                    <div>
                      <div className="font-semibold text-white text-sm">
                        {item.position}. {song?.normalized_title || "Música"} —{" "}
                        <span className="text-slate-400">{song?.normalized_artist}</span>
                      </div>
                      <div className="text-xs text-emerald-400 mt-0.5">
                        Tom: <strong>{key}</strong>
                        {analysis?.capo_fret > 0 && ` (Capo ${analysis.capo_fret}ª casa · ${analysis.capo_chord_shape})`}
                      </div>
                      {item.notes && <div className="text-xs text-slate-400 mt-1">{item.notes}</div>}
                    </div>
                    {analysis?.generated_cifraclub_url && (
                      <a
                        href={analysis.generated_cifraclub_url}
                        target="_blank"
                        rel="noreferrer"
                        className="px-3 py-1.5 rounded-lg bg-orange-500 text-slate-950 font-semibold text-xs flex items-center gap-1 shrink-0"
                      >
                        <ExternalLink className="w-3.5 h-3.5" /> Cifra
                      </a>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
