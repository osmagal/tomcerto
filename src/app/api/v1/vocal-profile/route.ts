import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { midiToNoteName } from "@/lib/music-theory";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { getAuthenticatedUser } from "@/lib/supabase/auth-helper";

const vocalProfileSchema = z
  .object({
    display_name: z.string().min(1).max(100),
    voice_type: z.enum(["soprano", "mezzo", "contralto", "tenor", "baritono", "baixo", "custom"]).default("custom"),
    min_midi: z.number().int().min(24).max(96),
    max_midi: z.number().int().min(24).max(96),
    comfort_min_midi: z.number().int().min(24).max(96),
    comfort_max_midi: z.number().int().min(24).max(96),
    preferred_instrument: z.enum(["guitar", "keyboard", "bass", "ukulele"]).default("guitar"),
  })
  .refine((d) => d.min_midi < d.max_midi, "min_midi deve ser menor que max_midi")
  .refine((d) => d.comfort_min_midi >= d.min_midi && d.comfort_max_midi <= d.max_midi, "Conforto fora da extensão")
  .refine((d) => d.comfort_min_midi < d.comfort_max_midi, "comfort_min_midi deve ser menor que comfort_max_midi");

export async function GET(req: NextRequest) {
  const user = await getAuthenticatedUser(req);
  if (!user) return NextResponse.json({ detail: "Não autorizado" }, { status: 401 });

  const admin = getSupabaseAdmin();
  const { data } = await admin.from("vocal_profiles").select("*").eq("user_id", user.id).maybeSingle();
  if (!data) return NextResponse.json({ detail: "Perfil vocal ainda não calibrado" }, { status: 404 });

  return NextResponse.json({
    ...data,
    comfort_range_notes: [midiToNoteName(data.comfort_min_midi), midiToNoteName(data.comfort_max_midi)],
    full_range_notes: [midiToNoteName(data.min_midi), midiToNoteName(data.max_midi)],
  });
}

export async function PUT(req: NextRequest) {
  const user = await getAuthenticatedUser(req);
  if (!user) return NextResponse.json({ detail: "Não autorizado" }, { status: 401 });

  const body = await req.json().catch(() => null);
  const parsed = vocalProfileSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ detail: parsed.error.issues[0]?.message || "Dados inválidos" }, { status: 422 });
  }

  const admin = getSupabaseAdmin();
  const { data, error } = await admin
    .from("vocal_profiles")
    .upsert({ user_id: user.id, ...parsed.data }, { onConflict: "user_id" })
    .select()
    .single();

  if (error) return NextResponse.json({ detail: error.message }, { status: 500 });

  return NextResponse.json({
    ...data,
    comfort_range_notes: [midiToNoteName(data.comfort_min_midi), midiToNoteName(data.comfort_max_midi)],
    full_range_notes: [midiToNoteName(data.min_midi), midiToNoteName(data.max_midi)],
  });
}
