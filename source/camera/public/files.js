// Pending photo data stays in this origin until PNG handoff. Existing v1 records remain readable.
let database;
function open() {
  if (!database) database = new Promise((resolve, reject) => {
    const request = indexedDB.open('tasl-camera', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('shots', { keyPath: 'filename' });
      request.result.createObjectStore('settings');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch(error => { database = undefined; throw error; });
  return database;
}

export async function record(store, mode, run) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode, { durability: 'strict' });
    const request = run(tx.objectStore(store));
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () => reject(tx.error || request.error || Error('端末に記録できませんでした'));
  });
}

let lastTime = 0, sequence = 0;
export function filename() {
  const now = Math.max(Date.now(), lastTime);
  sequence = now === lastTime ? sequence + 1 : 0;
  lastTime = now;
  return 'TASL-' + new Date(now).toISOString().replace(/:/g, '-') + '-' + String(sequence).padStart(6,'0') + '-' + crypto.randomUUID() + '.png';
}

async function identical(file, blob) {
  if (file.size !== blob.size) return false;
  const a = new Uint8Array(await file.arrayBuffer());
  const b = new Uint8Array(await blob.arrayBuffer());
  return a.every((value, i) => value === b[i]);
}

export async function writePNG(folder, name, blob) {
  // Recovery after close() but before journal deletion must be idempotent.
  // A conflicting file is preserved, including one edited outside the app.
  for (let suffix = 0; ; suffix++) {
    const path = suffix ? name.replace(/\.png$/, '-' + suffix + '.png') : name;
    try {
      const existing = await folder.getFileHandle(path);
      if (await identical(await existing.getFile(), blob)) return;
      continue;
    } catch (error) {
      if (error.name !== 'NotFoundError') throw error;
    }
    const file = await folder.getFileHandle(path, { create: true });
    let stream;
    try {
      stream = await file.createWritable();
      await stream.write(blob);
      await stream.close();
      return;
    } catch (error) {
      await stream?.abort().catch(() => {});
      try {
        if (!(await file.getFile()).size) await folder.removeEntry(path);
      } catch { /* Permission can have been revoked. The job is still journaled. */ }
      throw error;
    }
  }
}
