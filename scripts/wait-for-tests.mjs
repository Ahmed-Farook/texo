// Runs at the end of the website's build on Vercel. GitHub tests the same commit meanwhile (release.yml), and marks
// it as passed or failed. The website only changes if they passed; otherwise the version before stays online.
import { execFileSync } from 'node:child_process';

const REPO = process.env.TEXO_REPO_URL || 'https://github.com/Ahmed-Farook/texo.git';
const LIMIT_MS = Number(process.env.TEXO_WAIT_MS) || 35 * 60 * 1000;
const POLL_MS = Number(process.env.TEXO_POLL_MS) || 10_000;

// Previews of other branches aren't tested by GitHub
if (process.env.VERCEL_ENV && process.env.VERCEL_ENV !== 'production') process.exit(0);

const commit = process.env.VERCEL_GIT_COMMIT_SHA || execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const started = Date.now();
console.log(`Waiting for the tests of ${commit}`);
while (Date.now() - started < LIMIT_MS) {
  try {
    const res = await fetch(`${REPO}/info/refs?service=git-upload-pack`, { cache: 'no-store', signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
    const refs = await res.text();
    if (refs.includes(`${commit} refs/tested/passed`)) {
      console.log('The tests passed');
      process.exit(0);
    }
    if (refs.includes(`${commit} refs/tested/failed`)) {
      console.error('The tests failed, so the website stays as it is');
      process.exit(1);
    }
  } catch (err) {
    console.log(`Couldn't check yet: ${err.message}`);
  }
  await new Promise((r) => setTimeout(r, POLL_MS));
}
console.error('No test result arrived, so the website stays as it is. Redeploy it in Vercel once the tests have passed.');
process.exit(1);
