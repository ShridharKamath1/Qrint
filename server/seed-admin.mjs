import 'dotenv/config';
import { closePool, query, runSchemaMigration, upsertSuperAdmin } from './db.mjs';

async function main() {
  const email = process.env.SUPER_ADMIN_EMAIL?.trim();
  const password = process.env.SUPER_ADMIN_PASSWORD?.trim();
  const name = process.env.SUPER_ADMIN_NAME?.trim() || 'Qrint Super Admin';

  if (!email) {
    throw new Error('SUPER_ADMIN_EMAIL environment variable is required.');
  }
  if (!password) {
    throw new Error('SUPER_ADMIN_PASSWORD environment variable is required (min 12 characters).');
  }

  await runSchemaMigration();
  const id = await upsertSuperAdmin({ email, password, name });
  const res = await query('SELECT id, email, owner_name, role FROM users WHERE id = $1', [id]);
  console.log('Super Admin configured:', res.rows[0]);
}

main()
  .catch((err) => {
    console.error('Super Admin seed failed:', err.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closePool();
  });
