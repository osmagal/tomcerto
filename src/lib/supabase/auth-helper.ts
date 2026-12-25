import { NextRequest } from "next/server";
import { getSupabaseAdmin } from "./admin";
import { createServerSupabase } from "./server";

export async function getAuthenticatedUser(req: NextRequest): Promise<{ id: string; email?: string } | null> {
  const authHeader = req.headers.get("authorization");
  if (authHeader?.startsWith("Bearer ")) {
    const token = authHeader.slice(7).trim();
    if (token) {
      const admin = getSupabaseAdmin();
      const { data, error } = await admin.auth.getUser(token);
      if (!error && data.user) {
        return { id: data.user.id, email: data.user.email };
      }
    }
  }

  const supabase = await createServerSupabase();
  const { data } = await supabase.auth.getUser();
  if (data.user) {
    return { id: data.user.id, email: data.user.email };
  }
  return null;
}
