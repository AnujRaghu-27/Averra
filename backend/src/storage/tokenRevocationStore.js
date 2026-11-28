const path = require('path');
const { env } = require('../config/env');
const { createJsonFileManager } = require('./jsonFileHelper');

function createEmptyRevocationPayload() {
  return {
    schemaVersion: 1,
    updatedAt: new Date().toISOString(),
    revokedTokens: {},
  };
}

function validateRevocationPayload(payload) {
  if (!payload || typeof payload !== 'object' || typeof payload.revokedTokens !== 'object') {
    throw new Error('Corrupted token revocation storage structure.');
  }
}

function createTokenRevocationStore(
  filePath = path.join(path.dirname(env.storageFilePath), 'revoked-tokens.json')
) {
  const fileManager = createJsonFileManager(
    filePath,
    createEmptyRevocationPayload,
    validateRevocationPayload
  );

  function pruneExpired(revokedTokens) {
    const nowSeconds = Math.floor(Date.now() / 1000);
    const activeEntries = {};
    for (const [jti, exp] of Object.entries(revokedTokens || {})) {
      if (typeof exp === 'number' && exp > nowSeconds) {
        activeEntries[jti] = exp;
      }
    }
    return activeEntries;
  }

  async function revokeToken(jti, exp) {
    if (!jti) {
      return;
    }

    return fileManager.withWriteLock(async () => {
      const store = await fileManager.readRaw();
      const nextRevoked = pruneExpired(store.revokedTokens);
      nextRevoked[jti] = typeof exp === 'number' ? exp : Math.floor(Date.now() / 1000) + 86400;
      await fileManager.writeAtomically({
        ...store,
        revokedTokens: nextRevoked,
      });
    });
  }

  async function isRevoked(jti) {
    if (!jti) {
      return false;
    }
    await fileManager.waitForIdle();
    const store = await fileManager.readRaw();
    const exp = store.revokedTokens[jti];
    if (!exp) {
      return false;
    }
    return exp > Math.floor(Date.now() / 1000);
  }

  return {
    filePath,
    revokeToken,
    isRevoked,
  };
}

const tokenRevocationStore = createTokenRevocationStore();

module.exports = {
  createTokenRevocationStore,
  tokenRevocationStore,
};
