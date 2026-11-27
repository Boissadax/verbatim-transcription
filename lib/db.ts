import type { TranscriptRecord } from "./types";

/**
 * Stockage local (IndexedDB) : les transcriptions et l'audio restent dans le
 * navigateur de l'utilisateur, rien n'est conservé côté serveur.
 */
const DB_NAME = "verbatim";
const RECORDS = "records";
const AUDIO = "audio";

let opening: Promise<IDBDatabase> | undefined;

function open(): Promise<IDBDatabase> {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(RECORDS)) db.createObjectStore(RECORDS, { keyPath: "id" });
      if (!db.objectStoreNames.contains(AUDIO)) db.createObjectStore(AUDIO);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return opening;
}

async function run<T>(store: string, mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>) {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    const transaction = db.transaction(store, mode);
    const request = action(transaction.objectStore(store));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

export const loadRecords = () => run<TranscriptRecord[]>(RECORDS, "readonly", (store) => store.getAll());
export const saveRecord = (record: TranscriptRecord) => run(RECORDS, "readwrite", (store) => store.put(record));
export const removeRecord = (id: string) => run(RECORDS, "readwrite", (store) => store.delete(id));

export const saveAudio = (id: string, file: Blob) => run(AUDIO, "readwrite", (store) => store.put(file, id));
export const loadAudio = (id: string) => run<Blob | undefined>(AUDIO, "readonly", (store) => store.get(id));
export const removeAudio = (id: string) => run(AUDIO, "readwrite", (store) => store.delete(id));
