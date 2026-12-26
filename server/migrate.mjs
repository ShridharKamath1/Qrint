import 'dotenv/config';
import { closePool, query, runSchemaMigration } from './db.mjs';

async function main() {
  await runSchemaMigration();
  const res = await query(
    `SELECT table_name
     FROM information_schema.tables
     WHERE table_schema = 'public'
       AND table_name IN ('users', 'shops', 'orders', 'order_items')
     ORDER BY table_name`
  );
  console.log('Migration complete. Tables verified:', res.rows.map((r) => r.table_name).join(', '));
}

main()
  .catch((err) => {
    console.error('Migration failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closePool();
  });
