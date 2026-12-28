const assert = require('node:assert/strict');
const { after, test } = require('node:test');
const express = require('express');
const axios = require('axios');
const nodemailer = require('nodemailer');

const originalEnv = {
  RECAPTCHA_SECRET_KEY: process.env.RECAPTCHA_SECRET_KEY,
  EMAIL_USERNAME: process.env.EMAIL_USERNAME,
  EMAIL_APP_PASSWORD: process.env.EMAIL_APP_PASSWORD,
  CONTACT_EMAIL: process.env.CONTACT_EMAIL,
};

process.env.RECAPTCHA_SECRET_KEY = 'test-recaptcha-secret';
process.env.EMAIL_USERNAME = 'sender@example.com';
process.env.EMAIL_APP_PASSWORD = 'test-app-password';
process.env.CONTACT_EMAIL = 'contact@example.com';

const contactModulePath = require.resolve('./contact');

after(() => {
  for (const [key, value] of Object.entries(originalEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

const withContactServer = async (run) => {
  delete require.cache[contactModulePath];

  const app = express();
  app.use(express.json());
  app.use('/api/contact', require(contactModulePath));

  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));

  try {
    const baseUrl = `http://127.0.0.1:${server.address().port}/api/contact`;
    await run(baseUrl);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
};

const postContact = (url, body) => fetch(url, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

const validSubmission = {
  name: 'Ada',
  email: 'ada@example.com',
  comments: 'I would like to get in touch.',
  captchaToken: 'valid-captcha-token',
};

test('rejects missing required contact fields', async () => {
  await withContactServer(async (url) => {
    const response = await postContact(url, {});
    const body = await response.json();

    assert.equal(response.status, 400);
    assert.deepEqual(new Set(body.errors.map((error) => error.path)), new Set([
      'name',
      'comments',
      'captchaToken',
    ]));
  });
});

test('rejects contact fields outside their length and email constraints', async () => {
  await withContactServer(async (url) => {
    const response = await postContact(url, {
      name: 'N'.repeat(26),
      email: 'not-an-email',
      comments: 'C'.repeat(501),
      captchaToken: 'valid-captcha-token',
    });
    const body = await response.json();
    const paths = body.errors.map((error) => error.path);

    assert.equal(response.status, 400);
    assert.ok(paths.includes('name'));
    assert.ok(paths.includes('email'));
    assert.ok(paths.includes('comments'));
  });
});

test('rejects a failed CAPTCHA and does not send email', async (t) => {
  const captchaCall = t.mock.method(axios, 'post', async () => ({
    data: { success: false, 'error-codes': ['invalid-input-response'] },
  }));
  const mailCall = t.mock.method(nodemailer, 'createTransport', () => ({
    sendMail: async () => assert.fail('mail should not be sent after CAPTCHA rejection'),
  }));
  t.mock.method(console, 'error', () => {});

  await withContactServer(async (url) => {
    const response = await postContact(url, validSubmission);
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), {
      errors: [{ msg: 'Captcha verification failed' }],
    });
  });

  assert.equal(captchaCall.mock.callCount(), 1);
  assert.equal(mailCall.mock.callCount(), 0);
});

test('verifies CAPTCHA and sends an escaped, normalized contact message', async (t) => {
  let mailOptions;
  const captchaCall = t.mock.method(axios, 'post', async () => ({ data: { success: true } }));
  const sendMail = async (options) => {
    mailOptions = options;
    return { messageId: 'message-1' };
  };
  const transportCall = t.mock.method(nodemailer, 'createTransport', () => ({ sendMail }));

  await withContactServer(async (url) => {
    const response = await postContact(url, {
      name: '  <Ada>  ',
      email: 'USER@EXAMPLE.COM',
      comments: '  climb <here>  ',
      captchaToken: 'valid-captcha-token',
    });

    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      message: 'Your message has been sent successfully.',
    });
  });

  const [verificationUrl, verificationBody, verificationOptions] = captchaCall.mock.calls[0].arguments;
  assert.equal(verificationUrl, 'https://www.google.com/recaptcha/api/siteverify');
  const verificationParams = new URLSearchParams(verificationBody);
  assert.equal(verificationParams.get('secret'), 'test-recaptcha-secret');
  assert.equal(verificationParams.get('response'), 'valid-captcha-token');
  assert.ok(verificationParams.get('remoteip'));
  assert.equal(verificationOptions.headers['Content-Type'], 'application/x-www-form-urlencoded');
  assert.deepEqual(transportCall.mock.calls[0].arguments[0], {
    service: 'gmail',
    auth: {
      user: 'sender@example.com',
      pass: 'test-app-password',
    },
  });
  assert.deepEqual(mailOptions, {
    from: 'sender@example.com',
    to: 'contact@example.com',
    subject: 'New Contact Form Submission',
    text: 'Name: &lt;Ada&gt;\nEmail: user@example.com\nComments:\nclimb &lt;here&gt;',
  });
});

test('accepts an omitted email and labels it as not provided', async (t) => {
  let mailOptions;
  t.mock.method(axios, 'post', async () => ({ data: { success: true } }));
  t.mock.method(nodemailer, 'createTransport', () => ({
    sendMail: async (options) => {
      mailOptions = options;
    },
  }));

  await withContactServer(async (url) => {
    const response = await postContact(url, {
      name: 'Ada',
      comments: 'Hello',
      captchaToken: 'valid-captcha-token',
    });
    assert.equal(response.status, 200);
  });

  assert.match(mailOptions.text, /Email: Not provided/);
});

test('returns a server error when CAPTCHA verification is unavailable', async (t) => {
  t.mock.method(axios, 'post', async () => {
    throw new Error('provider connection details');
  });
  const mailCall = t.mock.method(nodemailer, 'createTransport', () => ({
    sendMail: async () => assert.fail('mail should not be sent when CAPTCHA verification fails'),
  }));
  t.mock.method(console, 'error', () => {});

  await withContactServer(async (url) => {
    const response = await postContact(url, validSubmission);
    assert.equal(response.status, 500);
    assert.deepEqual(await response.json(), {
      error: 'An error occurred during captcha verification. Please try again later.',
    });
  });

  assert.equal(mailCall.mock.callCount(), 0);
});

test('returns a server error when email delivery fails', async (t) => {
  t.mock.method(axios, 'post', async () => ({ data: { success: true } }));
  t.mock.method(nodemailer, 'createTransport', () => ({
    sendMail: async () => {
      throw new Error('mail transport details');
    },
  }));
  t.mock.method(console, 'error', () => {});

  await withContactServer(async (url) => {
    const response = await postContact(url, validSubmission);
    assert.equal(response.status, 500);
    assert.deepEqual(await response.json(), {
      error: 'An error occurred while sending your message. Please try again later.',
    });
  });
});

test('limits each IP to two contact requests in the configured window', async () => {
  await withContactServer(async (url) => {
    const first = await postContact(url, {});
    const second = await postContact(url, {});
    const third = await postContact(url, {});

    assert.equal(first.status, 400);
    assert.equal(second.status, 400);
    assert.equal(third.status, 429);
    assert.equal(await third.text(), 'Too many contact requests from this IP, please try again later.');
  });
});
