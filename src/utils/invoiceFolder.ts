/**
 * The folder on this computer where invoice PDFs are saved, chosen once by the user. The browser
 * only gives a page access to a folder the user picked, and may ask again after a restart.
 * Chrome and Edge on a computer support it; elsewhere the PDF is downloaded as usual.
 */
const DB = 'sa_crm_files';
const STORE = 'folders';
const KEY = 'invoices';

export const folderSavingSupported = (): boolean => typeof window !== 'undefined' && 'showDirectoryPicker' in window && 'indexedDB' in window;

const withStore = <T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction(STORE, mode);
      const req = run(tx.objectStore(STORE));
      tx.oncomplete = () => {
        db.close();
        resolve(req.result);
      };
      tx.onerror = tx.onabort = () => {
        db.close();
        reject(tx.error);
      };
    };
  });

export const getInvoiceFolder = async (): Promise<FileSystemDirectoryHandle | null> => {
  if (!folderSavingSupported()) return null;
  try {
    return (await withStore<FileSystemDirectoryHandle | undefined>('readonly', (s) => s.get(KEY))) || null;
  } catch {
    return null;
  }
};

/** Opens the folder picker. Returns null when the user closes it without choosing. */
export const chooseInvoiceFolder = async (): Promise<FileSystemDirectoryHandle | null> => {
  let folder: FileSystemDirectoryHandle;
  try {
    folder = await (window as any).showDirectoryPicker({ id: 'invoices', mode: 'readwrite', startIn: 'documents' });
  } catch (e: any) {
    if (e?.name === 'AbortError') return null;
    throw e;
  }
  await withStore('readwrite', (s) => s.put(folder, KEY));
  return folder;
};

export const forgetInvoiceFolder = async (): Promise<void> => {
  await withStore('readwrite', (s) => s.delete(KEY));
};

/** Call straight from a click, before any slow work: the browser only asks right after one. */
export const allowInvoiceFolder = async (folder: FileSystemDirectoryHandle): Promise<boolean> => {
  const f = folder as any;
  try {
    if (typeof f.queryPermission !== 'function') return true;
    if ((await f.queryPermission({ mode: 'readwrite' })) === 'granted') return true;
    return (await f.requestPermission({ mode: 'readwrite' })) === 'granted';
  } catch {
    return false;
  }
};

/** Writes the file. The same invoice saved again replaces its earlier PDF. */
export const writeToFolder = async (folder: FileSystemDirectoryHandle, filename: string, blob: Blob): Promise<void> => {
  const file = await folder.getFileHandle(filename, { create: true });
  const out = await file.createWritable();
  try {
    await out.write(blob);
    await out.close();
  } catch (e) {
    await out.abort().catch(() => undefined);
    throw e;
  }
};
