import 'dotenv/config';
import { initSchema, ensureSuperAdmin, db } from './db.mjs';

initSchema();

const email = process.env.SUPER_ADMIN_EMAIL || 'admin@qrint.demo';
const password = process.env.SUPER_ADMIN_PASSWORD || 'admin1234';
const name = process.env.SUPER_ADMIN_NAME || 'Qrint Super Admin';

const id = ensureSuperAdmin(email, password, name);
const user = db.prepare('SELECT id, email, owner_name, role FROM users WHERE id = ?').get(id);
console.log('Super Admin ready:', user);
