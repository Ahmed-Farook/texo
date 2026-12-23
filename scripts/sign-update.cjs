// Signs a released Mac or Windows file: node scripts/sign-update.cjs <file> <version>
// Writes <file>.sig, which texō checks before it installs the update. UPDATE_SIGNING_KEY is a GitHub secret.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { hashFile, verifyUpdate } = require('../electron/updateCheck.cjs');

(async () => {
  const [filePath, version] = process.argv.slice(2);
  const key = process.env.UPDATE_SIGNING_KEY;
  if (!key) throw new Error('The UPDATE_SIGNING_KEY secret is missing');
  const file = path.basename(filePath);
  const manifest = JSON.stringify({ file, version, sha512: await hashFile(filePath) });
  const signature = crypto.sign(null, Buffer.from(manifest), key.trim()).toString('base64');
  const signatureText = JSON.stringify({ manifest, signature });
  // Fails here, not on people's computers, if the secret doesn't match the key inside the app
  await verifyUpdate({ filePath, file, version, signatureText });
  fs.writeFileSync(`${filePath}.sig`, signatureText);
  console.log(`Signed ${file}`);
})().catch((err) => {
  console.error(`::error::${err.message}`);
  process.exit(1);
});
