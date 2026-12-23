// U-T02: no hex colour outside the tokens file in web/src.
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve('src');
const bad = [];
function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (!p.endsWith(path.join('styles', 'tokens.css'))) {
      fs.readFileSync(p, 'utf8').split('\n').forEach((line, i) => {
        if (/#[0-9a-fA-F]{6}\b/.test(line)) bad.push(`${path.relative(process.cwd(), p)}:${i + 1}: ${line.trim()}`);
      });
    }
  }
}
walk(root);
if (bad.length) {
  console.error(`Hex colours outside src/styles/tokens.css:\n${bad.join('\n')}`);
  process.exit(1);
}
console.log('OK: all colours come from src/styles/tokens.css');
