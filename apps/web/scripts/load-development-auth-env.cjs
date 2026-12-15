const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { parseEnv } = require('node:util');

const developmentKeys = [
  'AI_GATEWAY_API_KEY',
  'NEXTAUTH_SECRET',
  'NEXTAUTH_URL',
  'AUTH_ALLOWED_EMAIL_DOMAIN',
];

const equivalentAuthKeyGroups = [
  ['GOOGLE_CLIENT_ID', 'GOOGLE_OAUTH_CLIENT_ID'],
  ['GOOGLE_CLIENT_SECRET', 'GOOGLE_OAUTH_CLIENT_SECRET'],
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
  for (const key of developmentKeys) {
    // Next has already loaded app-local files; those and injected values win.
    if (env[key] === undefined && rootEnv[key] !== undefined) {
      env[key] = rootEnv[key];
    }
  }
  for (const keys of equivalentAuthKeyGroups) {
    // Either injected spelling wins over root defaults; auth prefers canonical names.
    if (keys.some((key) => env[key] !== undefined)) continue;
    for (const key of keys) {
      if (rootEnv[key] !== undefined) env[key] = rootEnv[key];
    }
  }
};
