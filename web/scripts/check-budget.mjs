// U-R16 performance budget (Section 11.10), checked on the built files:
//  - JavaScript loaded by the public home route: 170 KB gzipped or less
//  - fonts (woff2): 100 KB or less
//  - no admin or doctor chunk is linked from index.html
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const dist = path.resolve('dist');
const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
const entry = [...html.matchAll(/(?:src|href)="\/(assets\/[^"]+\.js)"/g)].map((m) => m[1]);
const seen = new Set();
function addWithImports(file) {
  if (seen.has(file)) return;
  seen.add(file);
  const code = fs.readFileSync(path.join(dist, file), 'utf8');
  // Static imports only (dynamic imports load later and are not part of the first page).
  for (const m of code.matchAll(/(?:^|[;\n])\s*import\s*(?:[^'"()]*?from\s*)?["']\.\/([^"']+\.js)["']/g)) addWithImports(`assets/${m[1]}`);
}
entry.forEach(addWithImports);
const gz = (f) => zlib.gzipSync(fs.readFileSync(path.join(dist, f))).length;
const jsKb = [...seen].reduce((s, f) => s + gz(f), 0) / 1024;
const fonts = fs.readdirSync(path.join(dist, 'assets')).filter((f) => f.endsWith('.woff2'));
const fontKb = fonts.reduce((s, f) => s + fs.statSync(path.join(dist, 'assets', f)).size, 0) / 1024;
const panelLinked = [...seen].some((f) => /Admin|Doctor|StaffArea|ReportView/.test(f));
console.log(`Home JS (gzip): ${jsKb.toFixed(1)} KB in ${seen.size} file(s) [budget 170]`);
console.log(`Fonts (woff2): ${fontKb.toFixed(1)} KB in ${fonts.length} file(s) [budget 100]`);
console.log(`Panel code in the home bundle: ${panelLinked ? 'YES' : 'no'}`);
if (jsKb > 170 || fontKb > 100 || panelLinked) process.exit(1);
