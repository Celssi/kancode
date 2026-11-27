// Points git at the committed hooks in .githooks. Runs from `npm install`
// (the "prepare" script); does nothing outside a git checkout, e.g. in the
// Docker build.
const { execFileSync } = require('node:child_process');
const { existsSync } = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
if (!existsSync(path.join(root, '.git'))) process.exit(0);
try {
  execFileSync('git', ['config', 'core.hooksPath', '.githooks'], {
    cwd: root,
    stdio: 'ignore',
  });
} catch {
  // git missing: hooks are a convenience, never block an install.
}
