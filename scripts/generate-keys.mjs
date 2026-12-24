// Creates the app's secrets. Usage: node scripts/generate-keys.mjs [--local]
// The access key and assistant token are shown once in recall.keys.txt (git-ignored); the server only stores their hashes.
import { createHash, randomBytes, webcrypto } from 'node:crypto';
import { existsSync, writeFileSync } from 'node:fs';
const hash = (s) => createHash('sha256').update(s).digest('hex');
const local = process.argv.includes('--local');
const keysFile = local ? null : 'recall.keys.txt', varsFile = local ? '.dev.vars' : 'secrets.keys.txt';
for (const f of [keysFile, varsFile]) if (f && existsSync(f)) { console.error(`${f} already exists. Move it away first if you really want new keys.`); process.exit(1); }
const accessKey = local ? 'local-dev-key' : randomBytes(20).toString('hex').match(/.{8}/g).join('-');
const assistant = local ? 'local-assistant-token' : randomBytes(32).toString('base64url');
const pair = await webcrypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const { kty, crv, x, y, d } = await webcrypto.subtle.exportKey('jwk', pair.privateKey);
const invite = local ? 'local-invite' : randomBytes(9).toString('base64url');
const secrets = { SESSION_SECRET: randomBytes(32).toString('hex'), INVITE_CODE: invite, ACCESS_KEY_HASH: hash(accessKey), ASSISTANT_TOKEN_HASH: hash(assistant), VAPID_PRIVATE_JWK: JSON.stringify({ kty, crv, x, y, d }) };
if (local) writeFileSync(varsFile, Object.entries(secrets).map(([k, v]) => `${k}='${v}'`).join('\n') + '\n');
else {
  writeFileSync(varsFile, JSON.stringify(secrets, null, 2) + '\n');
  writeFileSync(keysFile, `Owner access key (use it as the invite code to create or recover the owner account):\n${accessKey}\n\nAssistant token (read-only status):\n${assistant}\n\nInvite code for everyone else:\n${invite}\n`);
}
console.log(local ? 'Wrote .dev.vars. Create the owner account with the code local-dev-key, or another account with local-invite.' : `Wrote ${keysFile} (yours to keep) and ${varsFile} (upload with: npx wrangler secret bulk ${varsFile}, then delete it).`);
