import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { MAX_FILE_BYTES } from "@/lib/constants";
import { passwordMatches } from "@/lib/server/auth";

/**
 * Délivre au navigateur un jeton à usage limité pour envoyer le fichier audio
 * directement dans Vercel Blob. Le fichier ne transite jamais par une fonction
 * Vercel, ce qui contourne la limite de 4,5 Mo par requête.
 */
export async function POST(request: Request) {
  let body: HandleUploadBody;
  try {
    body = (await request.json()) as HandleUploadBody;
  } catch {
    return Response.json({ error: "Requête invalide." }, { status: 400 });
  }

  try {
    const result = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname, clientPayload) => {
        let password: string | undefined;
        try {
          password = JSON.parse(clientPayload || "{}").password;
        } catch {
          password = undefined;
        }
        if (!passwordMatches(password)) throw new Error("Code d'accès incorrect.");
        if (!pathname.startsWith("audio/")) throw new Error("Destination non autorisée.");

        return {
          allowedContentTypes: ["audio/*", "video/*", "application/ogg"],
          maximumSizeInBytes: MAX_FILE_BYTES,
          addRandomSuffix: true,
          // Un gros fichier peut mettre longtemps à partir sur une connexion lente.
          validUntil: Date.now() + 6 * 60 * 60 * 1000,
          // Filet de sécurité : le fichier disparaît seul au bout d'un jour,
          // même si l'onglet est fermé avant la fin de la transcription.
          ttlDays: 1,
        };
      },
    });
    return Response.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Échec de la préparation de l'envoi.";
    return Response.json({ error: message }, { status: 400 });
  }
}
