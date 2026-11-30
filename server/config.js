/* Settings, read once from the environment: the .env file locally, the host's settings in production.
   A missing required setting stops the server at start-up with a message saying what to fix. */
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
// ENV_FILE picks another settings file (npm run demo -- migrate uses .env.demo). Only that one file is read,
// so a setting missing from it can never silently come from the dev .env instead.
const envFile = path.join(ROOT, process.env.ENV_FILE || '.env');
if (process.env.ENV_FILE && !fs.existsSync(envFile)) throw new Error(`Settings file ${process.env.ENV_FILE} not found. Copy .env.example to ${process.env.ENV_FILE} and fill in the demo project's values.`);
require('dotenv').config({path: envFile, quiet: true});

function required(name) {
  const value = (process.env[name] || '').trim();
  if (!value) throw new Error(`Missing setting ${name}. Copy .env.example to .env and fill it in (on the host, add it to the environment variables).`);
  return value;
}

const isProduction = process.env.NODE_ENV === 'production';

const port = Number(process.env.PORT || 3000);
if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('PORT must be a whole number between 0 and 65535.');

// In production the public address must be stated; it is used for the Origin check on writes and in links.
const appOrigin = (isProduction ? required('APP_ORIGIN') : process.env.APP_ORIGIN || `http://localhost:${port}`).replace(/\/+$/, '');

// Optional: Supabase's CA certificate, so the server can verify it is talking to the real database.
const caFile = (process.env.DATABASE_CA_FILE || '').trim();

module.exports = Object.freeze({
  ROOT,
  isProduction,
  port,
  appOrigin,
  databaseUrl: required('DATABASE_URL'),
  databaseCaFile: caFile ? path.resolve(ROOT, caFile) : '',
  // Supabase Auth. The publishable key signs people in; the secret key manages accounts. Neither reaches the browser.
  supabaseUrl: required('SUPABASE_URL').replace(/\/+$/, ''),
  supabasePublishableKey: required('SUPABASE_PUBLISHABLE_KEY'),
  supabaseSecretKey: required('SUPABASE_SECRET_KEY')
});
