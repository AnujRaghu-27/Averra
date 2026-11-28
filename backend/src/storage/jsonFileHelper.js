const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');

function createJsonFileManager(filePath, createInitialPayload, validatePayload) {
  let writeQueue = Promise.resolve();

  function withWriteLock(operation) {
    const run = writeQueue.then(operation, operation);
    writeQueue = run.catch(() => {});
    return run;
  }

  async function writeAtomically(payload) {
    const dir = path.dirname(filePath);
    await fs.mkdir(dir, { recursive: true, mode: 0o700 });

    const dataToWrite = {
      ...payload,
      updatedAt: new Date().toISOString(),
    };
    const serialized = `${JSON.stringify(dataToWrite, null, 2)}\n`;
    const tempFile = `${filePath}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;

    let handle;
    try {
      handle = await fs.open(tempFile, 'w', 0o600);
      await handle.writeFile(serialized, 'utf8');
      await handle.sync();
      await handle.close();
      handle = null;

      await fs.rename(tempFile, filePath);
    } catch (error) {
      if (handle) {
        await handle.close().catch(() => {});
      }
      await fs.unlink(tempFile).catch(() => {});
      throw error;
    }

    return dataToWrite;
  }

  async function readRaw() {
    try {
      const content = await fs.readFile(filePath, 'utf8');
      const parsed = JSON.parse(content);
      if (typeof validatePayload === 'function') {
        validatePayload(parsed);
      }
      return parsed;
    } catch (error) {
      if (error.code === 'ENOENT') {
        const initial = createInitialPayload();
        await writeAtomically(initial);
        return initial;
      }
      throw error;
    }
  }

  async function waitForIdle() {
    await writeQueue.catch(() => {});
  }

  return {
    filePath,
    withWriteLock,
    writeAtomically,
    readRaw,
    waitForIdle,
  };
}

module.exports = {
  createJsonFileManager,
};
