/**
 * Save bill PDFs straight into a folder the admin picks once (e.g. D:\invoice).
 * Uses the browser's File System Access API (Chrome / Edge on a computer). The chosen
 * folder is remembered in this browser only (IndexedDB) — nothing is sent to the server.
 * Phones and other browsers fall back to a normal download.
 */

export type DirHandle = {
  name: string;
  getDirectoryHandle(name: string, o: { create: boolean }): Promise<DirHandle>;
  queryPermission(o: { mode: 'readwrite' }): Promise<PermissionState>;
  requestPermission(o: { mode: 'readwrite' }): Promise<PermissionState>;
  getFileHandle(name: string, o: { create: boolean }): Promise<{ createWritable(): Promise<{ write(b: Blob): Promise<void>; close(): Promise<void> }> }>;
};

const DB = 'mehfeez-admin';
const STORE = 'handles';
/** Which remembered folder: bills (default) or backups. */
export type FolderKind = 'invoice-folder' | 'backup-folder';

export const folderSupported = (): boolean => typeof window !== 'undefined' && 'showDirectoryPicker' in window;

function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

async function idb<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const d = await db();
  return new Promise((resolve, reject) => {
    const req = fn(d.transaction(STORE, mode).objectStore(STORE));
    req.onsuccess = () => resolve(req.result as T);
    req.onerror = () => reject(req.error);
  });
}

/** The remembered folder, if any (no prompt). */
export async function savedFolder(kind: FolderKind = 'invoice-folder'): Promise<DirHandle | null> {
  if (!folderSupported()) return null;
  try {
    return (await idb<DirHandle | undefined>('readonly', (s) => s.get(kind))) ?? null;
  } catch {
    return null;
  }
}

/** Ask the admin to choose the folder (needs a click). */
export async function chooseFolder(kind: FolderKind = 'invoice-folder'): Promise<DirHandle | null> {
  if (!folderSupported()) return null;
  let dir: DirHandle;
  try {
    dir = await (window as unknown as { showDirectoryPicker(o: object): Promise<DirHandle> }).showDirectoryPicker({ id: kind === 'backup-folder' ? 'backups' : 'invoices', mode: 'readwrite', startIn: 'documents' });
  } catch {
    return null; // cancelled
  }
  try {
    await idb('readwrite', (s) => s.put(dir, kind)); // remember it for next time
  } catch {
    /* could not remember: it still works for this bill */
  }
  return dir;
}

/**
 * Call FIRST in a click handler (the browser only shows its prompts right after a click):
 * returns a folder that is ready to write to, asking for the folder / permission if needed.
 * Returns null when not supported or the admin cancels -> caller downloads normally.
 */
export async function readyFolder(kind: FolderKind = 'invoice-folder'): Promise<DirHandle | null> {
  if (!folderSupported()) return null;
  let dir = await savedFolder(kind);
  if (dir) {
    try {
      if ((await dir.queryPermission({ mode: 'readwrite' })) === 'granted') return dir;
      if ((await dir.requestPermission({ mode: 'readwrite' })) === 'granted') return dir;
    } catch {
      /* folder moved or deleted: choose again */
    }
  }
  dir = await chooseFolder(kind);
  return dir;
}

export async function writeFile(dir: DirHandle, name: string, blob: Blob): Promise<void> {
  const fh = await dir.getFileHandle(name, { create: true });
  const w = await fh.createWritable();
  await w.write(blob);
  await w.close();
}
