const DEV_FALLBACK_JWT_SECRET = 'supersecretjwtkey_koperasi';

const AUTO_SSL_HOST_PATTERNS = [
  /\.tidbcloud\.com$/i,
  /\.aivencloud\.com$/i,
  /\.psdb\.cloud$/i,
  /\.mysql\.database\.azure\.com$/i,
  /\.rds\.amazonaws\.com$/i,
];

function parseBooleanFlag(value) {
  if (value === undefined || value === null || value === '') return null;
  const normalized = String(value).trim().toLowerCase();
  if (['true', '1', 'yes', 'require', 'required', 'on'].includes(normalized)) return true;
  if (['false', '0', 'no', 'disable', 'disabled', 'off'].includes(normalized)) return false;
  return null;
}

function normalizePemCertificate(rawCa, rawCaBase64) {
  if (rawCaBase64 && String(rawCaBase64).trim() !== '') {
    return Buffer.from(String(rawCaBase64).trim(), 'base64').toString('utf8');
  }
  if (rawCa && String(rawCa).trim() !== '') {
    return String(rawCa).replace(/\\n/g, '\n');
  }
  return undefined;
}

function buildSslConfig(env = process.env, host = '') {
  const explicitSsl = parseBooleanFlag(env.DB_SSL);
  if (explicitSsl === false) {
    return undefined;
  }

  const ca = normalizePemCertificate(env.DB_SSL_CA, env.DB_SSL_CA_BASE64);
  const isCloudManagedHost = AUTO_SSL_HOST_PATTERNS.some((pattern) => pattern.test(String(host || '').trim()));

  if (explicitSsl === true || Boolean(ca) || isCloudManagedHost) {
    const rejectUnauthorizedFlag = parseBooleanFlag(env.DB_SSL_REJECT_UNAUTHORIZED);
    const ssl = {
      minVersion: 'TLSv1.2',
      rejectUnauthorized: rejectUnauthorizedFlag === null ? true : rejectUnauthorizedFlag,
    };
    if (ca) {
      ssl.ca = ca;
    }
    return ssl;
  }

  return undefined;
}

function parseDatabaseConfig(env = process.env) {
  let host = env.DB_HOST;
  let port = env.DB_PORT ? Number(env.DB_PORT) : undefined;
  let user = env.DB_USER;
  let password = env.DB_PASSWORD;
  let database = env.DB_NAME;
  let urlSslHint = null;

  if (env.DATABASE_URL) {
    try {
      const parsed = new URL(env.DATABASE_URL);
      host = host || parsed.hostname;
      port = port || (parsed.port ? Number(parsed.port) : 3306);
      user = user || decodeURIComponent(parsed.username || '');
      password = password !== undefined ? password : decodeURIComponent(parsed.password || '');
      database = database || parsed.pathname.replace(/^\/+/, '');

      const sslMode = parsed.searchParams.get('ssl-mode') || parsed.searchParams.get('sslmode') || parsed.searchParams.get('ssl');
      if (sslMode) {
        urlSslHint = sslMode;
      }
    } catch (error) {
      console.error('Invalid DATABASE_URL format:', error.message);
    }
  }

  const finalHost = host || 'localhost';
  const finalPort = Number.isInteger(port) && port > 0 ? port : 3306;
  const effectiveEnv = urlSslHint && !env.DB_SSL ? { ...env, DB_SSL: urlSslHint } : env;
  const ssl = buildSslConfig(effectiveEnv, finalHost);
  const isServerless = Boolean(env.VERCEL);

  const config = {
    host: finalHost,
    port: finalPort,
    user: user || 'root',
    password: password ?? '',
    database: database || 'db_koperasi',
    waitForConnections: true,
    connectionLimit: Number(env.DB_CONNECTION_LIMIT) || (isServerless ? 5 : 10),
    queueLimit: 0,
    connectTimeout: Number(env.DB_CONNECT_TIMEOUT) || 10000,
    enableKeepAlive: true,
  };

  if (ssl) {
    config.ssl = ssl;
  }

  return config;
}

function getJwtSecret(env = process.env) {
  const secret = String(env.JWT_SECRET || '').trim();
  if (secret) {
    return secret;
  }
  if (env.NODE_ENV === 'production') {
    throw new Error('JWT_SECRET wajib dikonfigurasi pada environment production');
  }
  return DEV_FALLBACK_JWT_SECRET;
}

function getAuthCookieOptions(env = process.env, { includeMaxAge = true } = {}) {
  const isProduction = env.NODE_ENV === 'production' || Boolean(env.VERCEL);
  const requestedSameSite = String(env.COOKIE_SAME_SITE || 'lax').trim().toLowerCase();
  const sameSite = ['lax', 'strict', 'none'].includes(requestedSameSite) ? requestedSameSite : 'lax';
  const secure = isProduction || sameSite === 'none';

  const options = {
    httpOnly: true,
    secure,
    sameSite,
    path: '/',
  };

  if (includeMaxAge) {
    options.maxAge = 24 * 60 * 60 * 1000;
  }

  return options;
}

module.exports = {
  DEV_FALLBACK_JWT_SECRET,
  parseBooleanFlag,
  buildSslConfig,
  parseDatabaseConfig,
  getJwtSecret,
  getAuthCookieOptions,
};
