const fs = require('fs');
const path = require('path');

const appName = process.argv[2] || 'sanasiili';
const swPath = path.join(__dirname, '..', 'public', 'sw.js');
let swContent = fs.readFileSync(swPath, 'utf8');
const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
const newCacheName = `${appName}-v${timestamp}`;
swContent = swContent.replace(
  /const CACHE_NAME = '[^']+';/,
  `const CACHE_NAME = '${newCacheName}';`
);
fs.writeFileSync(swPath, swContent);
console.log(`Updated cache version to: ${newCacheName}`);
