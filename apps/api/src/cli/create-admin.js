// Create (or reset) an administrator. Admins cannot self-register.
// Usage: npm run create-admin -- --email admin@uni.edu --name "Admin Name" [--password '...'] [--reset]
import readline from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import bcrypt from 'bcryptjs';
import { db, insertId, now } from '../db/index.js';
import { migrate } from '../db/schema.js';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, arr) => {
  if (a.startsWith('--')) acc.push([a.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : true]);
  return acc;
}, []));

async function ask(q, { silent = false } = {}) {
  const rl = readline.createInterface({ input: stdin, output: stdout, terminal: true });
  if (silent) rl._writeToOutput = (s) => rl.output.write(s.includes(q) ? s : '');
  const a = await rl.question(q);
  rl.close();
  if (silent) stdout.write('\n');
  return a.trim();
}

await migrate();
const email = (args.email || (await ask('Admin email: '))).toLowerCase();
const name = args.name || (await ask('Name: '));
const password = args.password || (await ask('Password (min 12 chars): ', { silent: true }));
if (!/^\S+@\S+\.\S+$/.test(email)) throw new Error('Invalid email');
if (password.length < 12) throw new Error('Password must be at least 12 characters');

const hash = await bcrypt.hash(password, 12);
const existing = await db('admins').where({ email }).first();
if (existing && !args.reset) {
  console.error(`Admin ${email} exists. Use --reset to reset password and 2FA.`);
  process.exitCode = 1;
} else if (existing) {
  await db('admins').where({ id: existing.id }).update({ password_hash: hash, totp_secret: null, totp_enabled: false, active: true, token_version: (existing.token_version || 0) + 1 });
  console.log(`Reset ${email}. They will set up 2FA at next sign-in.`);
} else {
  await insertId('admins', { name, email, password_hash: hash, created_at: now() });
  console.log(`Created admin ${email}. They will set up 2FA (authenticator app) at first sign-in.`);
}
await db.destroy();
