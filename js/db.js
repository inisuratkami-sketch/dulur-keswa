/**
 * DulurKeswaDB - IndexedDB + LocalStorage wrapper for DULUR KESWA PWA
 */
const DulurKeswaDB = (() => {
  const DB_NAME = 'DulurKeswaDB';
  const DB_VERSION = 1;
  const STORE_NAME = 'visits';
  const GAS_URL_KEY = 'dulur_keswa_gas_url';

  let dbInstance = null;

  function openDB() {
    if (dbInstance) return Promise.resolve(dbInstance);
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) {
        reject(new Error('Browser tidak mendukung IndexedDB.'));
        return;
      }
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = (event) => {
        const db = event.target.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
          store.createIndex('waktuKunjungan', 'waktuKunjungan', { unique: false });
          store.createIndex('desa', 'desa', { unique: false });
        }
      };

      request.onsuccess = (event) => {
        dbInstance = event.target.result;
        resolve(dbInstance);
      };

      request.onerror = (event) => {
        reject(event.target.error || new Error('Gagal membuka database lokal.'));
      };
    });
  }

  async function addVisit(visit) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.put(visit);
      req.onsuccess = () => resolve(visit);
      req.onerror = () => reject(req.error);
    });
  }

  async function getAllVisits() {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const list = req.result || [];
        list.sort((a, b) => (b.waktuKunjungan || '').localeCompare(a.waktuKunjungan || ''));
        resolve(list);
      };
      req.onerror = () => reject(req.error);
    });
  }

  async function deleteVisit(id) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.delete(id);
      req.onsuccess = () => resolve(true);
      req.onerror = () => reject(req.error);
    });
  }

  async function bulkImportVisits(visits) {
    if (!Array.isArray(visits)) throw new Error('Format data JSON tidak valid.');
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      let count = 0;
      visits.forEach((item) => {
        if (item && item.id && item.namaPasien) {
          store.put(item);
          count++;
        }
      });
      tx.oncomplete = () => resolve(count);
      tx.onerror = () => reject(tx.error);
    });
  }

  function getGasUrl() {
    return localStorage.getItem(GAS_URL_KEY) || '';
  }

  function setGasUrl(url) {
    if (url && url.trim()) {
      localStorage.setItem(GAS_URL_KEY, url.trim());
    } else {
      localStorage.removeItem(GAS_URL_KEY);
    }
  }

  async function syncVisitToGas(visit) {
    const url = getGasUrl();
    if (!url) return { skipped: true };

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(visit)
      });
      return { ok: response.ok, status: response.status };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }

  return {
    init: openDB,
    addVisit,
    getAllVisits,
    deleteVisit,
    bulkImportVisits,
    getGasUrl,
    setGasUrl,
    syncVisitToGas
  };
})();
