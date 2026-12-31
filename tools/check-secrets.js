// Stops a push if my Shoot'n Score It login is anywhere in the commits, including old versions.
// Runs from .githooks/pre-push, or by hand: node tools/check-secrets.js
const { execFileSync } = require('node:child_process');

const PATTERNS = [
  ['login token', /eyJ[\w-]{10,}\.[\w-]{10,}/],
  ['private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
];

// Returns one line per finding. Never includes the secret itself.
function findSecrets(dir, ref, secrets) {
  const git = (...args) => execFileSync('git', args, { cwd: dir, maxBuffer: 1e9 });
  const found = [];
  for (const line of git('rev-list', '--objects', ref).toString().trim().split('\n')) {
    const [id, ...name] = line.split(' ');
    const type = git('cat-file', '-t', id).toString().trim();
    if (type === 'tree') continue;
    const text = git('cat-file', type, id).toString('latin1');
    const where = `${type === 'commit' ? 'commit' : name.join(' ')} (${id.slice(0, 8)})`;
    const lower = text.toLowerCase();
    secrets.forEach((s) => {
      if (lower.includes(Buffer.from(s.value).toString('latin1').toLowerCase())) found.push(`${s.name} in ${where}`);
    });
    PATTERNS.forEach(([label, pattern]) => { if (pattern.test(text)) found.push(`${label} in ${where}`); });
  }
  return found;
}

function keychainSecrets() {
  return [['API key', 'ssi-api-key'], ['email', 'ssi-email'], ['password', 'ssi-password']].map(([name, item]) => {
    try {
      const value = execFileSync('security', ['find-generic-password', '-s', item, '-w'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
      if (value) return { name, value };
    } catch (e) { /* handled below */ }
    throw new Error(`Could not read ${item} from the Keychain, so the check cannot run.`);
  });
}

if (require.main === module) {
  try {
    const found = [...new Set((process.argv.slice(2).length ? process.argv.slice(2) : ['HEAD'])
      .flatMap((ref) => findSecrets(process.cwd(), ref, keychainSecrets())))];
    if (found.length) {
      console.error(`STOPPED: login details found.\n${found.join('\n')}`);
      process.exit(1);
    }
    console.log('No login details found.');
  } catch (e) {
    console.error(`STOPPED: ${e.message}`);
    process.exit(1);
  }
}

module.exports = { findSecrets };
