// Starts the built app on a fresh local database. Run `npm run build` first.
import { spawn, spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
const port = process.argv[2], dir = `.wrangler/e2e-${port}`;
rmSync(dir, { recursive: true, force: true });
const wrangler = 'node_modules/wrangler/bin/wrangler.js';
const env = { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' };
const m = spawnSync(process.execPath, [wrangler, 'd1', 'migrations', 'apply', 'recall', '--local', '--persist-to', dir], { env, encoding: 'utf8' });
if (m.status !== 0) { console.error(m.stdout, m.stderr); process.exit(1); }
const child = spawn(process.execPath, [wrangler, 'dev', '--port', port, '--inspector-port', String(Number(port) + 1000), '--persist-to', dir, '--test-scheduled'], { env, stdio: 'inherit' });
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => child.kill());
child.on('exit', (c) => process.exit(c ?? 0));
