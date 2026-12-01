/**
 * High-Capacity Local Storage Engine (IndexedDB)
 * Replaces the 5MB browser localStorage limit, supporting 50MB+ Word (.docx),
 * PowerPoint (.pptx) presentations, embedded images, and playground drafts.
 */

const DB_NAME = 'MDReviewProDB';
const DB_VERSION = 1;

let dbPromise = null;

function openDatabase() {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      if (typeof window === 'undefined' || !window.indexedDB) {
        console.warn('IndexedDB is not supported in this environment.');
        resolve(null);
        return;
      }

      const request = window.indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = (event) => {
        const db = event.target.result;

        // Store 1: Documents & Presentations (metadata, raw buffer/HTML, format)
        if (!db.objectStoreNames.contains('documents')) {
          db.createObjectStore('documents', { keyPath: 'id' });
        }

        // Store 2: Playground Drafts & In-Place Edits
        if (!db.objectStoreNames.contains('drafts')) {
          db.createObjectStore('drafts', { keyPath: 'key' });
        }

        // Store 3: General App Settings & Active State
        if (!db.objectStoreNames.contains('settings')) {
          db.createObjectStore('settings', { keyPath: 'key' });
        }
      };

      request.onsuccess = (event) => {
        resolve(event.target.result);
      };

      request.onerror = (event) => {
        console.warn('Failed to open IndexedDB:', event.target.error);
        resolve(null);
      };
    } catch (err) {
      console.warn('Synchronous error accessing IndexedDB:', err);
      resolve(null);
    }
  });

  return dbPromise;
}

// In-memory fallback if IndexedDB or localStorage is blocked
const memoryFallback = new Map();

/**
 * Safe localStorage wrapper that falls back to in-memory storage when
 * localStorage is blocked (Incognito/Private mode, strict cookie settings,
 * in-app WebViews) or full (QuotaExceededError).
 */
export const safeStorage = {
  getItem(key) {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const val = window.localStorage.getItem(key);
        if (val !== null) return val;
      }
    } catch {
      // SecurityError or restricted storage access
    }
    return memoryFallback.get(`local:${key}`) ?? null;
  },
  setItem(key, value) {
    const strVal = typeof value === 'string' ? value : String(value);
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(key, strVal);
        memoryFallback.delete(`local:${key}`);
        return true;
      }
    } catch {
      // SecurityError or QuotaExceededError
    }
    memoryFallback.set(`local:${key}`, strVal);
    return false;
  },
  removeItem(key) {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.removeItem(key);
      }
    } catch {
      // Ignore storage access errors
    }
    memoryFallback.delete(`local:${key}`);
  },
  clear() {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.clear();
      }
    } catch {
      // Ignore storage access errors
    }
    memoryFallback.clear();
  }
};

/**
 * Get item from specified store
 */
export async function getStorageItem(storeName, key) {
  try {
    const db = await openDatabase();
    if (!db) {
      return memoryFallback.get(`${storeName}:${key}`) ?? null;
    }

    return await new Promise((resolve) => {
      const transaction = db.transaction([storeName], 'readonly');
      const store = transaction.objectStore(storeName);
      const request = store.get(key);

      request.onsuccess = () => {
        const res = request.result?.value ?? request.result;
        resolve(res !== undefined ? res : (memoryFallback.get(`${storeName}:${key}`) ?? null));
      };
      request.onerror = () => resolve(memoryFallback.get(`${storeName}:${key}`) ?? null);
    });
  } catch (err) {
    console.warn(`Error getting ${storeName}/${key}:`, err);
    return memoryFallback.get(`${storeName}:${key}`) ?? null;
  }
}

/**
 * Set item in specified store
 */
export async function setStorageItem(storeName, key, value) {
  try {
    const db = await openDatabase();
    if (!db) {
      memoryFallback.set(`${storeName}:${key}`, value);
      return false;
    }

    return await new Promise((resolve, reject) => {
      const transaction = db.transaction([storeName], 'readwrite');
      const store = transaction.objectStore(storeName);
      const data = typeof value === 'object' && value !== null && !Array.isArray(value)
        ? { ...value, key }
        : { key, value };

      const request = store.put(data);

      request.onsuccess = () => {
        memoryFallback.delete(`${storeName}:${key}`);
        resolve(true);
      };
      request.onerror = (event) => {
        console.warn(`Error writing ${storeName}/${key}:`, event.target.error);
        reject(event.target.error);
      };
      transaction.onerror = (event) => {
        reject(event.target.error);
      };
    });
  } catch (err) {
    console.warn(`Error saving ${storeName}/${key}:`, err);
    memoryFallback.set(`${storeName}:${key}`, value);
    return false;
  }
}

/**
 * Delete item from specified store
 */
export async function removeStorageItem(storeName, key) {
  try {
    const db = await openDatabase();
    if (!db) {
      memoryFallback.delete(`${storeName}:${key}`);
      return;
    }

    return new Promise((resolve) => {
      const transaction = db.transaction([storeName], 'readwrite');
      const store = transaction.objectStore(storeName);
      const request = store.delete(key);

      request.onsuccess = () => resolve(true);
      request.onerror = () => resolve(false);
    });
  } catch (err) {
    console.warn(`Error removing ${storeName}/${key}:`, err);
  }
}

/**
 * Get all items from specified store
 */
export async function getAllStorageItems(storeName) {
  try {
    const db = await openDatabase();
    if (!db) {
      return Array.from(memoryFallback.values());
    }

    return new Promise((resolve) => {
      const transaction = db.transaction([storeName], 'readonly');
      const store = transaction.objectStore(storeName);
      const request = store.getAll();

      request.onsuccess = () => resolve(request.result || []);
      request.onerror = () => resolve([]);
    });
  } catch (err) {
    console.warn(`Error fetching all from ${storeName}:`, err);
    return [];
  }
}

// Playground draft helpers
export async function savePlaygroundDraft(documentKey, content) {
  if (!documentKey) return false;
  return setStorageItem('drafts', `draft_${documentKey}`, {
    key: `draft_${documentKey}`,
    html: typeof content === 'string' ? content : JSON.stringify(content),
    data: content,
    updatedAt: Date.now()
  });
}

export async function getPlaygroundDraft(documentKey) {
  if (!documentKey) return null;
  const item = await getStorageItem('drafts', `draft_${documentKey}`);
  if (!item) return null;
  if (item.data !== undefined) return item.data;
  return item.html || (typeof item === 'string' ? item : null);
}

export async function clearPlaygroundDraft(documentKey) {
  if (!documentKey) return;
  await removeStorageItem('drafts', `draft_${documentKey}`);
}
