import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';

const value = process.env.BACKEND_URL?.trim();
if (!value) {
  throw new Error('BACKEND_URL wajib diisi di frontend/.env atau environment build.');
}
const backend = new URL(value);
if (!['http:', 'https:'].includes(backend.protocol)
    || backend.username || backend.password || backend.search || backend.hash
    || backend.pathname !== '/') {
  throw new Error('BACKEND_URL harus berupa origin HTTP(S), tanpa path, kredensial, query, atau fragment.');
}

const output = new URL('./dist/', import.meta.url);
rmSync(output, { recursive: true, force: true });
mkdirSync(output, { recursive: true });
for (const entry of ['index.html', 'styles.css', 'app.js', 'assets']) {
  cpSync(new URL(entry, import.meta.url), new URL(entry, output), { recursive: true });
}
// Only this public URL is exposed. Never serialize process.env into frontend assets.
writeFileSync(new URL('config.js', output), `export const BACKEND_URL = ${JSON.stringify(backend.origin)};\n`);
console.log(`Frontend built in dist/; backend: ${backend.origin}`);
