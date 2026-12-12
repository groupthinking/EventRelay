const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { parseEnv } = require('node:util');

const authKeys = [
  'NEXTAUTH_SECRET',
  'NEXTAUTH_URL',
  'GOOGLE_CLIENT_ID',
  'GOOGLE_CLIENT_SECRET',
  'GOOGLE_OAUTH_CLIENT_ID',
  'GOOGLE_OAUTH_CLIENT_SECRET',
  'AUTH_ALLOWED_EMAIL_DOMAIN',
];

module.exports = function loadDevelopmentAuthEnv(webDirectory, env = process.env) {
  if (env.NODE_ENV !== 'development') return;

  let source;
  try {
    source = readFileSync(resolve(webDirectory, '../../.env.development.local'), 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }

  const rootEnv = parseEnv(source);
  for (const key of authKeys) {
    // Next has already loaded app-local files; those and injected values win.
    if (env[key] === undefined && rootEnv[key] !== undefined) {
      env[key] = rootEnv[key];
    }
  }
};
