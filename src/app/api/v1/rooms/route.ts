import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { getAuthenticatedUser } from "@/lib/supabase/auth-helper";

function generateShareCode(): string {
  const letters = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const l = Array.from({ length: 3 }, () => letters[crypto.randomInt(letters.length)]).join("");
  const d = String(crypto.randomInt(100, 999));
  return `${l}-${d}`;
}

export async function GET(req: NextRequest) {
  const user = await getAuthenticatedUser(req);
  if (!user) return NextResponse.json({ detail: "Não autorizado" }, { status: 401 });

  const admin = getSupabaseAdmin();
  const { data } = await admin
    .from("rehearsal_rooms")
    .select("*")
    .eq("owner_id", user.id)
    .order("created_at", { ascending: false });

  return NextResponse.json({ rooms: data || [] });
}

export async function POST(req: NextRequest) {
  const user = await getAuthenticatedUser(req);
  if (!user) return NextResponse.json({ detail: "Não autorizado" }, { status: 401 });

  const body = await req.json().catch(() => null);
  const parsed = z.object({ name: z.string().min(1).max(120) }).safeParse(body);
  if (!parsed.success) return NextResponse.json({ detail: "Nome da sala inválido" }, { status: 422 });

  const admin = getSupabaseAdmin();
  const { data, error } = await admin
    .from("rehearsal_rooms")
    .insert({
      owner_id: user.id,
      name: parsed.data.name,
      share_code: generateShareCode(),
      is_live: true,
    })
    .select()
    .single();

  if (error) return NextResponse.json({ detail: error.message }, { status: 500 });
  return NextResponse.json(data, { status: 201 });
}
