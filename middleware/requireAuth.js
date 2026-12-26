const firebaseAdmin = require('../services/firebaseAdmin');

const invalidTokenCodes = new Set([
  'auth/argument-error',
  'auth/id-token-expired',
  'auth/id-token-revoked',
  'auth/invalid-id-token',
  'auth/user-disabled',
  'auth/user-not-found',
]);

async function requireAuth(req, res, next) {
  const authorization = req.get('authorization');
  const match = authorization && /^Bearer\s+(\S+)$/i.exec(authorization);

  if (!match) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  try {
    req.user = await firebaseAdmin.verifyIdToken(match[1]);
    return next();
  } catch (error) {
    if (invalidTokenCodes.has(error?.code)) {
      return res.status(401).json({ error: 'Invalid or expired authentication token' });
    }
    return res.status(503).json({ error: 'Authentication service unavailable' });
  }
}

module.exports = requireAuth;
