// Decides which files the in-app updater may install. Every Mac and Windows file is signed when it's released
// (scripts/sign-update.cjs) and its signature is published next to it as <file>.sig. The private key is a GitHub
// secret, so a file from anywhere else, or one changed on the way, is refused.
const crypto = require('crypto');
const fs = require('fs');

const PUBLIC_KEY = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAjNqSr+Vv33JKBnotUIMRyUnlnjgZYl5Xq3AaDacuuXc=
-----END PUBLIC KEY-----`;
const RELEASES = 'https://github.com/Ahmed-Farook/texo/releases/download';

const NOT_GENUINE = "texō couldn't confirm that this update is genuine, so it wasn't installed.";

function updateFileName(version, platform) {
  return platform === 'darwin' ? `texo-${version}-arm64.dmg` : `texo-Setup-${version}.exe`;
}

function updateUrl(version, platform) {
  return `${RELEASES}/v${version}/${updateFileName(version, platform)}`;
}

function isNewer(version, current) {
  const a = version.split('.').map(Number);
  const b = current.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] > (b[i] || 0);
  }
  return false;
}

/** The page asks for a URL; only this platform's file of a newer texō release is accepted. */
function parseUpdateUrl(url, platform, currentVersion) {
  const version = String(url).match(/\/releases\/download\/v(\d+\.\d+\.\d+)\//)?.[1];
  if (!version) throw new Error("This update isn't ready for your computer yet. Try again later.");
  if (url !== updateUrl(version, platform)) throw new Error(NOT_GENUINE);
  if (!isNewer(version, currentVersion)) throw new Error('You already have this version of texō, or a newer one.');
  return { version, file: updateFileName(version, platform) };
}

function hashFile(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha512');
    fs.createReadStream(filePath)
      .on('error', reject)
      .on('data', (chunk) => hash.update(chunk))
      .on('end', () => resolve(hash.digest('hex')));
  });
}

/** Throws unless the file is exactly the one released under this name and version. */
async function verifyUpdate({ filePath, file, version, signatureText, publicKey = PUBLIC_KEY }) {
  let signed;
  try {
    const { manifest, signature } = JSON.parse(signatureText);
    if (!crypto.verify(null, Buffer.from(manifest), publicKey, Buffer.from(signature, 'base64'))) throw new Error('signature');
    signed = JSON.parse(manifest);
  } catch {
    throw new Error(NOT_GENUINE);
  }
  if (signed.file !== file || signed.version !== version || signed.sha512 !== (await hashFile(filePath))) {
    throw new Error(NOT_GENUINE);
  }
}

module.exports = { NOT_GENUINE, hashFile, parseUpdateUrl, updateFileName, updateUrl, verifyUpdate };
