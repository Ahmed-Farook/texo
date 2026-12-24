// The Mac's store for locked notes' keys, with stand-ins for Touch ID and the Keychain.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const { createNoteKeys } = createRequire(import.meta.url)('../electron/noteKeys.cjs');

Object.defineProperty(process, 'platform', { value: 'darwin' });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'texo-keys-'));
const touch = { available: true, accept: true, asked: 0 };
const keys = createNoteKeys({
  dir: () => dir,
  systemPreferences: {
    canPromptTouchID: () => touch.available,
    promptTouchID: async () => {
      touch.asked++;
      if (!touch.accept) throw new Error('cancelled');
    },
  },
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: (s) => Buffer.from([...Buffer.from(s)].map((b) => b ^ 90)),
    decryptString: (b) => Buffer.from([...b].map((x) => x ^ 90)).toString(),
  },
});
try {
  assert.equal(keys.has('a'), false);
  keys.save('a', 'secret-key');
  assert.equal(keys.has('a'), true);
  assert.ok(!fs.readFileSync(path.join(dir, 'note-keys.json'), 'utf8').includes('secret-key'));
  assert.equal(await keys.read('a', 'x'), 'secret-key');
  touch.accept = false;
  assert.equal(await keys.read('a', 'x'), null, 'no key without Touch ID');
  assert.equal(touch.asked, 2);
  assert.equal(await keys.read('__proto__', 'x'), null);
  assert.equal(keys.has('constructor'), false);
  keys.remove('a');
  assert.equal(keys.has('a'), false);
  touch.available = false;
  keys.save('b', 'secret-key');
  assert.equal(keys.has('b'), false, 'nothing is kept without Touch ID');
  console.log('note keys: all passed');
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
