const fs = require('fs');
const path = require('path');

/**
 * The keys of locked notes, so Touch ID can open them. Each is encrypted by the Mac's Keychain and
 * only handed out after Touch ID. Without Touch ID nothing is kept, and notes ask for their password.
 */
function createNoteKeys({ safeStorage, systemPreferences, dir }) {
  const file = () => path.join(dir(), 'note-keys.json');
  const canUse = () => {
    try {
      return process.platform === 'darwin' && systemPreferences.canPromptTouchID();
    } catch (_) {
      return false;
    }
  };
  const load = () => {
    try {
      return JSON.parse(fs.readFileSync(file(), 'utf8'));
    } catch (_) {
      return {};
    }
  };
  const store = (keys) => fs.writeFileSync(file(), JSON.stringify(keys), { mode: 0o600 });
  const own = (keys, id) => (typeof id === 'string' && Object.prototype.hasOwnProperty.call(keys, id) ? keys[id] : null);

  return {
    has: (id) => canUse() && own(load(), id) !== null,
    save(id, key) {
      if (!canUse() || typeof id !== 'string' || typeof key !== 'string' || !safeStorage.isEncryptionAvailable()) return;
      store({ ...load(), [id]: safeStorage.encryptString(key).toString('base64') });
    },
    async read(id, reason) {
      const saved = own(load(), id);
      if (!saved || !canUse()) return null;
      try {
        await systemPreferences.promptTouchID(String(reason || 'Unlock a note'));
        return safeStorage.decryptString(Buffer.from(saved, 'base64'));
      } catch (_) {
        return null;
      }
    },
    remove(id) {
      const keys = load();
      if (own(keys, id) === null) return;
      delete keys[id];
      store(keys);
    },
  };
}

module.exports = { createNoteKeys };
