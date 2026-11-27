import { rejectUnauthorized } from "@/lib/server/auth";
import { deleteBlob, parseBlobUrl } from "@/lib/server/storage";

/** Supprime le fichier audio temporaire une fois la transcription terminée. */
export async function DELETE(request: Request) {
  const denied = rejectUnauthorized(request);
  if (denied) return denied;

  const { url } = await request.json().catch(() => ({ url: undefined }));
  const blobUrl = parseBlobUrl(url);
  if (!blobUrl) return Response.json({ error: "Fichier inconnu." }, { status: 400 });

  try {
    await deleteBlob(blobUrl);
    return Response.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Suppression impossible.";
    return Response.json({ error: message }, { status: 502 });
  }
}
