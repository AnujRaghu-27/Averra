import {
  AVERRA_STORAGE_KEYS,
  createAsyncStorageManager,
} from './asyncStorageClient.js';

function createEmptyRevocationPayload() {
  return {
    schemaVersion: 1,
    updatedAt: new Date().toISOString(),
    revocations: {},
  };
}

function validateRevocationPayload(payload) {
  if (
    !payload ||
    typeof payload !== 'object' ||
    !payload.revocations ||
    typeof payload.revocations !== 'object'
  ) {
    throw new Error('Corrupted token revocation storage structure.');
  }
}

export function createLocalRevocationStore(storage) {
  const manager = createAsyncStorageManager(
    storage,
    AVERRA_STORAGE_KEYS.REVOKED_TOKENS,
    createEmptyRevocationPayload,
    validateRevocationPayload
  );

  async function init() {
    return manager.withWriteLock(async () => {
      await manager.readRaw();
    });
  }

  async function revokeToken(jti, expiresAtSeconds = null) {
    if (!jti) {
      return;
    }

    return manager.withWriteLock(async () => {
      const store = await manager.readRaw();
      const nowSeconds = Math.floor(Date.now() / 1000);

      for (const [id, entry] of Object.entries(store.revocations)) {
        if (entry.exp && entry.exp < nowSeconds) {
          delete store.revocations[id];
        }
      }

      store.revocations[jti] = {
        revokedAt: new Date().toISOString(),
        exp: expiresAtSeconds || nowSeconds + 7 * 24 * 60 * 60,
      };

      await manager.writeAtomically(store);
    });
  }

  async function isTokenRevoked(jti) {
    if (!jti) {
      return true;
    }

    await manager.waitForIdle();
    const store = await manager.readRaw();
    return Boolean(store.revocations[jti]);
  }

  return {
    init,
    revokeToken,
    isTokenRevoked,
  };
}
