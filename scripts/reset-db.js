/**
 * Deletes the local SQLite database so the app starts fresh on next launch
 * (empty staff list, default admin password).
 *
 *   npm run reset
 */
try { process.loadEnvFile(); } catch (_) { /* optional .env */ }
const fs = require('node:fs');
const path = require('node:path');

const dbPath = path.resolve(process.env.DB_PATH || path.join(__dirname, '..', 'data', 'app.db'));
for (const f of [dbPath, `${dbPath}-shm`, `${dbPath}-wal`]) {
  if (fs.existsSync(f)) fs.rmSync(f);
}
console.log(`Database reset: ${dbPath}`);
