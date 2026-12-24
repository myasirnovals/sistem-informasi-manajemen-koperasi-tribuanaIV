const LOCAL_ORIGIN_REGEX = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i;

/**
 * Normalize raw origin or bare Vercel hostname (without protocol) into origin string.
 * @param {string} rawValue
 * @returns {string}
 */
const normalizeOriginValue = (rawValue) => {
  const trimmed = String(rawValue || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed.toLowerCase();
  }
  return `https://${trimmed}`.toLowerCase();
};

/**
 * Parse whitelisted origins from FRONTEND_URL / CORS_ORIGIN / CORS_ORIGINS / Vercel env vars.
 * @param {object} env
 * @returns {Set<string>}
 */
const getAllowedOrigins = (env = process.env) => {
  const rawList = [
    env.FRONTEND_URL,
    env.CORS_ORIGIN,
    env.CORS_ORIGINS,
    env.VERCEL_URL,
    env.VERCEL_PROJECT_PRODUCTION_URL,
  ]
    .filter(Boolean)
    .flatMap((val) => String(val).split(','));

  const normalized = new Set();
  for (const item of rawList) {
    const clean = normalizeOriginValue(item);
    if (clean) {
      normalized.add(clean);
    }
  }
  return normalized;
};

/**
 * Strictly verify whether a request Origin is allowed by CORS policy.
 * Rejects arbitrary origins and localhost subdomain spoofing (e.g. http://localhost.evil.com).
 * @param {string|undefined} origin
 * @param {object} [env]
 * @returns {boolean}
 */
const isAllowedCorsOrigin = (origin, env = process.env) => {
  if (!origin) return true;
  const normalized = String(origin).trim().replace(/\/+$/, '');
  if (LOCAL_ORIGIN_REGEX.test(normalized)) {
    return true;
  }
  const allowed = getAllowedOrigins(env);
  return allowed.has(normalized.toLowerCase());
};

/**
 * Express CORS options using strict origin whitelist with credentials.
 */
const createCorsOptions = (env = process.env) => ({
  origin: (origin, callback) => {
    if (isAllowedCorsOrigin(origin, env)) {
      return callback(null, true);
    }
    return callback(null, false);
  },
  credentials: true
});

/**
 * Middleware attaching standard defensive HTTP security headers.
 */
const securityHeaders = (req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; object-src 'none'");
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
};

module.exports = {
  getAllowedOrigins,
  isAllowedCorsOrigin,
  createCorsOptions,
  securityHeaders
};
