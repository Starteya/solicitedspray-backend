const admin = require('firebase-admin');

const expectedProjectId = 'solicitedspray';
const appName = 'solicitedspray-auth';
let auth;

function getAuth() {
  if (auth) return auth;

  const projectId = process.env.FIREBASE_PROJECT_ID;
  const serviceAccountJSON = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;

  if (projectId !== expectedProjectId || !serviceAccountJSON) {
    const error = new Error('Firebase Admin configuration is unavailable');
    error.code = 'auth/configuration-error';
    throw error;
  }

  let serviceAccount;
  try {
    serviceAccount = JSON.parse(serviceAccountJSON);
  } catch {
    const error = new Error('Firebase Admin configuration is invalid');
    error.code = 'auth/configuration-error';
    throw error;
  }

  if (serviceAccount.project_id !== expectedProjectId) {
    const error = new Error('Firebase Admin project does not match the configured project');
    error.code = 'auth/configuration-error';
    throw error;
  }

  const app = admin.apps.some((existing) => existing.name === appName)
    ? admin.app(appName)
    : admin.initializeApp({
      credential: admin.credential.cert(serviceAccount),
      projectId: expectedProjectId,
    }, appName);

  auth = admin.auth(app);
  return auth;
}

module.exports = {
  verifyIdToken(token) {
    return getAuth().verifyIdToken(token, true);
  },
};
