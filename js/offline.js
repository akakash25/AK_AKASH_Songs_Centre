(() => {
  'use strict';

  const DB_NAME = 'ak_akash_offline_db';
  const DB_VERSION = 1;
  const STORE_NAME = 'tracks';
  let dbPromise = null;
  const blobUrlCache = new Map();

  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        reject(new Error('IndexedDB unavailable'));
        return;
      }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('DB open failed'));
    });
    return dbPromise;
  }

  async function requestPersist() {
    try {
      if (navigator.storage && typeof navigator.storage.persist === 'function') {
        await navigator.storage.persist();
      }
    } catch {}
  }

  async function listTrackMeta() {
    const db = await openDB();
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const out = [];
      const cursorReq = store.openCursor();
      cursorReq.onsuccess = (e) => {
        const cur = e.target.result;
        if (cur) {
          const val = cur.value;
          out.push({
            id: val.id,
            title: val.title,
            size: val.size || (val.blob ? val.blob.size : 0),
            savedAt: val.savedAt || Date.now()
          });
          cur.continue();
        } else {
          resolve(out);
        }
      };
      cursorReq.onerror = () => resolve([]);
    });
  }

  async function getTrackBlob(id) {
    const db = await openDB();
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(Number(id));
      req.onsuccess = () => resolve(req.result?.blob || null);
      req.onerror = () => resolve(null);
    });
  }

  async function getPlayableUrl(id) {
    const numId = Number(id);
    if (blobUrlCache.has(numId)) return blobUrlCache.get(numId);
    const blob = await getTrackBlob(numId);
    if (!blob) return null;
    const url = URL.createObjectURL(blob);
    blobUrlCache.set(numId, url);
    return url;
  }

  async function saveTrack(song, onProgress = null, signal = null) {
    if (!navigator.onLine) {
      throw new Error('Offline: connect to internet to download');
    }
    const res = await fetch(song.src, { signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);

    const total = Number(res.headers.get('Content-Length') || 0);
    let blob;
    if (res.body && typeof res.body.getReader === 'function' && onProgress) {
      const reader = res.body.getReader();
      const chunks = [];
      let loaded = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        loaded += value.byteLength;
        onProgress(total > 0 ? Math.min(100, Math.round((loaded / total) * 100)) : 50, loaded, total);
      }
      blob = new Blob(chunks, { type: res.headers.get('Content-Type') || 'audio/mpeg' });
    } else {
      blob = await res.blob();
    }

    await requestPersist();
    const db = await openDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put({
        id: Number(song.id),
        title: song.title,
        size: blob.size,
        savedAt: Date.now(),
        blob
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });

    if (blobUrlCache.has(Number(song.id))) {
      URL.revokeObjectURL(blobUrlCache.get(Number(song.id)));
      blobUrlCache.delete(Number(song.id));
    }
    return blob.size;
  }

  async function deleteTrack(id) {
    const numId = Number(id);
    const db = await openDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(numId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    if (blobUrlCache.has(numId)) {
      URL.revokeObjectURL(blobUrlCache.get(numId));
      blobUrlCache.delete(numId);
    }
  }

  async function clearAll() {
    const db = await openDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    for (const url of blobUrlCache.values()) {
      try { URL.revokeObjectURL(url); } catch {}
    }
    blobUrlCache.clear();
  }

  async function getStorageEstimate() {
    try {
      if (navigator.storage && typeof navigator.storage.estimate === 'function') {
        const est = await navigator.storage.estimate();
        return { usage: est.usage || 0, quota: est.quota || 0 };
      }
    } catch {}
    return { usage: 0, quota: 0 };
  }

  function formatBytes(bytes) {
    if (!bytes || bytes <= 0) return '0 MB';
    const mb = bytes / (1024 * 1024);
    if (mb < 1) return `${Math.round(bytes / 1024)} KB`;
    return `${mb.toFixed(1)} MB`;
  }

  function isNetworkPoor() {
    if (!navigator.onLine) return true;
    const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    if (conn && (conn.effectiveType === 'slow-2g' || conn.effectiveType === '2g')) {
      return true;
    }
    return false;
  }

  window.AK_OFFLINE = {
    listTrackMeta,
    getTrackBlob,
    getPlayableUrl,
    saveTrack,
    deleteTrack,
    clearAll,
    getStorageEstimate,
    formatBytes,
    isNetworkPoor
  };
})();
