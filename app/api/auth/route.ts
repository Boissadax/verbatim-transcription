import { rejectUnauthorized } from "@/lib/server/auth";

/** Vérifie le code d'accès saisi sur l'écran de verrouillage. */
export function POST(request: Request) {
  return rejectUnauthorized(request) ?? Response.json({ ok: true });
}
