import type { VoiceProfile } from "../types";

const DATABASE = "koe-no-moto";
const STORE = "voices";

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: "id" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function run<T>(mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const database = await openDatabase();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = database.transaction(STORE, mode);
      const request = operation(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    database.close();
  }
}

/** 新しい順。 */
export async function listVoices(): Promise<VoiceProfile[]> {
  const voices = await run<VoiceProfile[]>("readonly", (store) => store.getAll());
  return voices.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function saveVoice(voice: VoiceProfile): Promise<void> {
  await run("readwrite", (store) => store.put(voice));
  // 容量が足りなくなったときに自動で消されにくくする。断られても保存はできている
  navigator.storage?.persist?.().catch(() => undefined);
}

export async function deleteVoice(id: string): Promise<void> {
  await run("readwrite", (store) => store.delete(id));
}
