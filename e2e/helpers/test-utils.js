import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect } from '@playwright/test';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BACKEND_DIR = path.resolve(__dirname, '../../backend');

export async function getDbConnection() {
  require(path.join(BACKEND_DIR, 'node_modules/dotenv')).config({
    path: path.join(BACKEND_DIR, '.env'),
  });
  const mysql = require(path.join(BACKEND_DIR, 'node_modules/mysql2/promise'));
  return mysql.createConnection({
    host: process.env.DB_HOST || '127.0.0.1',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'db_koperasi',
  });
}

export async function loginAsAdmin(page) {
  await page.goto('/login');
  await page.getByPlaceholder('Masukkan nama pengguna').fill('admin_sistem');
  await page.locator('input[type="password"]').fill('admin');
  await page.getByRole('button', { name: 'Masuk' }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { name: /Selamat datang, Admin Sistem Utama/i })).toBeVisible();
}

export function collectPageErrors(page) {
  const errors = [];
  page.on('pageerror', (err) => {
    errors.push(err.message);
  });
  return errors;
}
