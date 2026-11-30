export const AVERRA_STORAGE_KEYS = Object.freeze({
  ACCOUNTS: '@averra/v1/accounts',
  ATTENDANCE: '@averra/v1/attendance',
  REVOKED_TOKENS: '@averra/v1/revoked_tokens',
  SETTINGS: '@averra/v1/settings',
  SESSION_SECRET: '@averra/v1/session_secret',
});

/**
 * In-memory AsyncStorage-compatible adapter for isolated tests.
 */
export function createMemoryAsyncStorage(backingMap = new Map()) {
  return {
    async getItem(key) {
      return backingMap.has(key) ? backingMap.get(key) : null;
    },
    async setItem(key, value) {
      backingMap.set(key, String(value));
    },
    async removeItem(key) {
      backingMap.delete(key);
    },
  };
}

/**
 * Serialized AsyncStorage collection manager mirroring atomic file locking semantics.
 */
export function createAsyncStorageManager(
  storage,
  storageKey,
  createDefaultPayload,
  validatePayload = null
) {
  if (
    !storage ||
    typeof storage.getItem !== 'function' ||
    typeof storage.setItem !== 'function'
  ) {
    throw new Error('A valid AsyncStorage instance is required.');
  }

  let writeChain = Promise.resolve();

  function cloneValue(value) {
    if (typeof globalThis.structuredClone === 'function') {
      return globalThis.structuredClone(value);
    }
    return JSON.parse(JSON.stringify(value));
  }

  async function readRaw() {
    const raw = await storage.getItem(storageKey);
    if (!raw || !String(raw).trim()) {
      const initial = createDefaultPayload();
      await writeRaw(initial);
      return initial;
    }

    const parsed = JSON.parse(raw);
    if (validatePayload) {
      validatePayload(parsed);
    }
    return parsed;
  }

  async function writeRaw(payload) {
    const copy = cloneValue(payload);
    if (copy && typeof copy === 'object') {
      copy.updatedAt = new Date().toISOString();
    }
    if (validatePayload) {
      validatePayload(copy);
    }
    await storage.setItem(storageKey, JSON.stringify(copy));
  }

  function withWriteLock(operation) {
    const run = writeChain.then(operation, operation);
    writeChain = run.catch(() => {});
    return run;
  }

  async function waitForIdle() {
    await writeChain;
  }

  return {
    storageKey,
    readRaw,
    writeAtomically: writeRaw,
    withWriteLock,
    waitForIdle,
    cloneValue,
  };
}
