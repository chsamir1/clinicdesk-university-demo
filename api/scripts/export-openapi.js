// Writes the OpenAPI file to docs/openapi.json so CI can lint it (Q-T07).
import fs from 'node:fs';
import path from 'node:path';
import { buildOpenApi } from '../src/docs/openapi.js';

const out = path.resolve(process.argv[2] || 'openapi.json');
fs.writeFileSync(out, `${JSON.stringify(buildOpenApi(), null, 2)}\n`);
console.log(`Wrote ${out}`);
