import { MAX_FILE_BYTES } from "@/lib/constants";
import { transcriptionReady } from "@/lib/server/assemblyai";
import { passwordRequired } from "@/lib/server/auth";
import { configuredBlobAccess, storageReady } from "@/lib/server/storage";
import type { AppConfig } from "@/lib/types";

export const dynamic = "force-dynamic";

export function GET() {
  const config: AppConfig = {
    passwordRequired: passwordRequired(),
    transcriptionReady: transcriptionReady(),
    storageReady: storageReady(),
    blobAccess: configuredBlobAccess(),
    maxFileBytes: MAX_FILE_BYTES,
  };
  return Response.json(config);
}
