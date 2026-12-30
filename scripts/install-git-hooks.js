// Installs lefthook. Runs from `npm install` (the "prepare" script).
// package.json skips this file when it is not in the tree yet (Docker
// deps layer copies only package.json first). Does nothing outside a
// git checkout, e.g. in the Docker build (.dockerignore excludes .git).
const { execFileSync } = require('node:child_process');
const { existsSync } = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
if (!existsSync(path.join(root, '.git'))) process.exit(0);
try {
  execFileSync('git', ['config', '--unset-all', 'core.hooksPath'], {
    cwd: root,
    stdio: 'ignore',
  });
} catch {
  // No custom hooksPath, or git missing.
}
try {
  execFileSync('npx', ['lefthook', 'install'], {
    cwd: root,
    stdio: 'ignore',
  });
} catch {
  // git missing: hooks are a convenience, never block an install.
}
