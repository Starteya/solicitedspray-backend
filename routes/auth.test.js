const assert = require('node:assert/strict');
const { after, afterEach, before, test } = require('node:test');
const express = require('express');
const firebaseAdmin = require('../services/firebaseAdmin');
const authRoutes = require('./auth');

const app = express();
app.use('/api/auth', authRoutes);

let server;
let baseUrl;
let verifiedToken;
const verifyIdToken = firebaseAdmin.verifyIdToken;

before(async () => {
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/api/auth/me`;
});

after(async () => {
  firebaseAdmin.verifyIdToken = verifyIdToken;
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
});

afterEach(() => {
  firebaseAdmin.verifyIdToken = verifyIdToken;
});

test('returns 401 when the bearer token is missing', async () => {
  const response = await fetch(baseUrl);
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: 'Authentication required' });
});

test('returns 401 when the bearer token is invalid', async () => {
  firebaseAdmin.verifyIdToken = async () => {
    const error = new Error('Invalid ID token');
    error.code = 'auth/invalid-id-token';
    throw error;
  };
  const response = await fetch(baseUrl, { headers: { authorization: 'Bearer invalid-token' } });
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: 'Invalid or expired authentication token' });
});

test('returns only the authenticated user identity fields', async () => {
  firebaseAdmin.verifyIdToken = async (token) => {
    verifiedToken = token;
    return {
      uid: 'firebase-user-1',
      email: 'user@example.com',
      email_verified: true,
      admin: true,
      secret: 'must not be returned',
    };
  };
  const response = await fetch(baseUrl, { headers: { authorization: 'Bearer valid-token' } });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    uid: 'firebase-user-1',
    email: 'user@example.com',
    emailVerified: true,
  });
  assert.equal(verifiedToken, 'valid-token');
});

test('returns null email and false verification when those claims are absent', async () => {
  firebaseAdmin.verifyIdToken = async () => ({ uid: 'firebase-user-2' });
  const response = await fetch(baseUrl, { headers: { authorization: 'Bearer valid-token' } });

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    uid: 'firebase-user-2',
    email: null,
    emailVerified: false,
  });
});

test('returns 503 when Firebase verification is unavailable', async () => {
  firebaseAdmin.verifyIdToken = async () => {
    throw new Error('Firebase unavailable');
  };
  const response = await fetch(baseUrl, { headers: { authorization: 'Bearer token' } });
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: 'Authentication service unavailable' });
});

test('returns 503 when Firebase Admin configuration is missing', async () => {
  const projectId = process.env.FIREBASE_PROJECT_ID;
  const serviceAccountJSON = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  delete process.env.FIREBASE_PROJECT_ID;
  delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  firebaseAdmin.verifyIdToken = verifyIdToken;
  try {
    const response = await fetch(baseUrl, { headers: { authorization: 'Bearer token' } });
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { error: 'Authentication service unavailable' });
  } finally {
    if (projectId === undefined) delete process.env.FIREBASE_PROJECT_ID;
    else process.env.FIREBASE_PROJECT_ID = projectId;
    if (serviceAccountJSON === undefined) delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    else process.env.FIREBASE_SERVICE_ACCOUNT_JSON = serviceAccountJSON;
  }
});
