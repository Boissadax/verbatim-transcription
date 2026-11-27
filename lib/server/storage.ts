import { del, issueSignedToken, presignUrl } from "@vercel/blob";

export function storageReady(): boolean {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN);
}

export function configuredBlobAccess(): "private" | "public" | "auto" {
  const value = (process.env.BLOB_ACCESS || "").trim().toLowerCase();
  return value === "private" || value === "public" ? value : "auto";
}

/** N'accepte que les fichiers audio déposés par l'application dans Vercel Blob. */
export function parseBlobUrl(value: unknown): URL | null {
  if (typeof value !== "string") return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  const trustedHost = url.protocol === "https:" && url.hostname.endsWith(".blob.vercel-storage.com");
  return trustedHost && url.pathname.startsWith("/audio/") ? url : null;
}

const HOUR = 60 * 60 * 1000;

/**
 * URL que le service de transcription peut télécharger. Pour un store privé,
 * c'est un lien signé à durée limitée ; pour un store public, l'URL du blob
 * (non devinable grâce à son suffixe aléatoire).
 */
export async function readableUrl(blobUrl: URL): Promise<string> {
  if (!blobUrl.hostname.includes(".private.")) return blobUrl.toString();

  const pathname = decodeURIComponent(blobUrl.pathname.slice(1));
  let token;
  try {
    token = await issueSignedToken({ pathname, operations: ["get"], validUntil: Date.now() + 6 * HOUR });
  } catch {
    // Durée refusée : on retombe sur la validité par défaut (1 heure).
    token = await issueSignedToken({ pathname, operations: ["get"] });
  }
  const { presignedUrl } = await presignUrl(token, { operation: "get", pathname, access: "private" });
  return presignedUrl;
}

export async function deleteBlob(blobUrl: URL): Promise<void> {
  await del(blobUrl.toString());
}
