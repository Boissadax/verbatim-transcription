import { deleteTranscript, fetchTranscript, UpstreamError } from "@/lib/server/assemblyai";
import { rejectUnauthorized } from "@/lib/server/auth";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

const validId = (id: string) => /^[\w-]{8,64}$/.test(id);

function failure(error: unknown): Response {
  if (error instanceof UpstreamError) {
    return Response.json({ error: error.message }, { status: error.status === 404 ? 404 : 502 });
  }
  return Response.json({ error: "Service de transcription injoignable." }, { status: 502 });
}

/** État d'une transcription ; contient le texte une fois terminée. */
export async function GET(request: Request, { params }: Context) {
  const denied = rejectUnauthorized(request);
  if (denied) return denied;
  const { id } = await params;
  if (!validId(id)) return Response.json({ error: "Identifiant invalide." }, { status: 400 });

  try {
    return Response.json(await fetchTranscript(id));
  } catch (error) {
    return failure(error);
  }
}

/** Efface la transcription des serveurs d'AssemblyAI. */
export async function DELETE(request: Request, { params }: Context) {
  const denied = rejectUnauthorized(request);
  if (denied) return denied;
  const { id } = await params;
  if (!validId(id)) return Response.json({ error: "Identifiant invalide." }, { status: 400 });

  try {
    await deleteTranscript(id);
    return Response.json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
