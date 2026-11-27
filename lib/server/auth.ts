import { createHash, timingSafeEqual } from "node:crypto";

const sha256 = (value: string) => createHash("sha256").update(value).digest();

export function passwordRequired(): boolean {
  return Boolean(process.env.APP_PASSWORD);
}

/** Compare le code d'accès fourni à APP_PASSWORD, en temps constant. */
export function passwordMatches(candidate: string | null | undefined): boolean {
  const expected = process.env.APP_PASSWORD;
  if (!expected) return true;
  if (!candidate) return false;
  return timingSafeEqual(sha256(candidate), sha256(expected));
}

/** Renvoie une réponse 401 si la requête n'est pas autorisée, sinon `null`. */
export function rejectUnauthorized(request: Request): Response | null {
  if (passwordMatches(request.headers.get("x-app-password"))) return null;
  return Response.json({ error: "Code d'accès incorrect." }, { status: 401 });
}
