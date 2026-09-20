/**
 * Authentication — NOT part of the requirements brief.
 *
 * The brief describes an open MVP API, and that is what the documented
 * resources are (the first test below pins that contract). These endpoints
 * exist purely so the shipped front-end's Register / Sign In screens talk to a
 * real backend instead of a mock, so they are tested to the same standard.
 */
import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import config from '../src/config.js';
import { startTestApi, expectProblem } from './helpers.mjs';

let ctx;
before(async () => { ctx = await startTestApi(); });
after(async () => { await ctx.close(); });

const api = {
  get: (...a) => ctx.api.get(...a),
  post: (...a) => ctx.api.post(...a),
  raw: (...a) => ctx.api.raw(...a),
};

const USER = {
  firstName: 'Omar',
  lastName: 'Hassan',
  email: 'omar@example.com',
  password: 'Str0ng!Pass',
};

describe('The documented API stays open', () => {
  test('resources are reachable with no Authorization header', async () => {
    for (const path of ['/api/Categories', '/api/Bookmarks', '/api/Notes', '/api/Bookmarks/1', '/api/Notes/1']) {
      const res = await api.get(path);
      assert.equal(res.status, 200, `${path} must be publicly readable`);
    }
  });

  test('writes are reachable with no Authorization header', async () => {
    const created = await api.post('/api/Categories', { name: 'Public write' });
    assert.equal(created.status, 201);
    assert.equal((await api.raw('DELETE', `/api/Categories/${created.body.id}`)).status, 204);
  });

  test('a bogus token does not break public access', async () => {
    const res = await api.get('/api/Categories', { headers: { Authorization: 'Bearer not.a.token' } });
    assert.equal(res.status, 200);
  });
});

describe('Register', () => {
  test('creates an account and returns a token plus the public user', async () => {
    const res = await api.post('/api/Auth/register', USER);
    assert.equal(res.status, 201);
    assert.ok(res.body.token.split('.').length === 3, 'expected a JWT');
    assert.ok(Date.parse(res.body.expiresAt) > Date.now());
    assert.deepEqual(res.body.user, { id: res.body.user.id, firstName: 'Omar', lastName: 'Hassan', email: 'omar@example.com' });
    assert.ok(!('password' in res.body.user) && !('passwordHash' in res.body.user));
  });

  test('the response never echoes the password', async () => {
    const res = await api.post('/api/Auth/register', { ...USER, email: 'second@example.com' });
    assert.ok(!res.text.includes(USER.password));
  });

  test('a duplicate email is a 409 that says it already exists', async () => {
    const res = await api.post('/api/Auth/register', USER);
    assert.equal(res.status, 409);
    assert.equal(res.body.code, 'user_email_duplicate');
    assert.match(res.body.message, /already exists/i);
  });

  test('email uniqueness is case-insensitive', async () => {
    const res = await api.post('/api/Auth/register', { ...USER, email: 'OMAR@Example.COM' });
    assert.equal(res.status, 409);
  });

  test('every field is validated, and all problems arrive together', async () => {
    const res = await api.post('/api/Auth/register', {});
    assert.equal(res.status, 422);
    assert.deepEqual(expectProblem(res.body, { status: 422, code: 'validation_failed', hasErrors: true }), []);
    assert.deepEqual(Object.keys(res.body.errors).sort(), ['Email', 'FirstName', 'LastName', 'Password']);
  });

  test('the password policy is explained precisely', async () => {
    const weak = await api.post('/api/Auth/register', { ...USER, email: 'weak@example.com', password: 'abc' });
    assert.equal(weak.status, 422);
    assert.match(weak.body.errors.Password[0], /at least 8 characters/);
    assert.match(weak.body.errors.Password[0], /uppercase/);
    assert.match(weak.body.errors.Password[0], /digit/);
    assert.match(weak.body.errors.Password[0], /symbol/);
  });

  test('an invalid email is rejected', async () => {
    for (const email of ['not-an-email', 'a@b', 'spaces in@example.com']) {
      const res = await api.post('/api/Auth/register', { ...USER, email });
      assert.equal(res.status, 422, `${email} should be rejected`);
      assert.match(res.body.errors.Email[0], /valid email/i);
    }
  });

  test('a mismatched confirmPassword is rejected', async () => {
    const res = await api.post('/api/Auth/register', { ...USER, email: 'confirm@example.com', confirmPassword: 'Other!1Pass' });
    assert.equal(res.status, 422);
    assert.match(res.body.errors.ConfirmPassword[0], /do not match/i);
  });

  test('the password is stored hashed, not in plain text', async () => {
    const row = ctx.db.prepare('SELECT passwordHash, passwordSalt FROM users WHERE email = ?').get(USER.email);
    assert.ok(row.passwordHash && row.passwordHash !== USER.password);
    assert.ok(row.passwordSalt);
  });
});

describe('Login', () => {
  test('valid credentials return a token', async () => {
    const res = await api.post('/api/Auth/login', { email: USER.email, password: USER.password });
    assert.equal(res.status, 200);
    assert.ok(res.body.token);
    assert.equal(res.body.user.email, USER.email);
  });

  test('a wrong password is 401', async () => {
    const res = await api.post('/api/Auth/login', { email: USER.email, password: 'Wrong!1Pass' });
    assert.equal(res.status, 401);
    assert.equal(res.body.code, 'invalid_credentials');
  });

  test('an unknown account gets the identical message — no enumeration', async () => {
    const unknown = await api.post('/api/Auth/login', { email: 'nobody@example.com', password: 'Wrong!1Pass' });
    const known = await api.post('/api/Auth/login', { email: USER.email, password: 'Wrong!1Pass' });
    assert.equal(unknown.status, 401);
    assert.equal(unknown.body.message, known.body.message);
    assert.equal(unknown.body.code, known.body.code);
  });

  test('login is case-insensitive about the email', async () => {
    const res = await api.post('/api/Auth/login', { email: USER.email.toUpperCase(), password: USER.password });
    assert.equal(res.status, 200);
  });

  test('missing fields are validated before any lookup', async () => {
    const res = await api.post('/api/Auth/login', {});
    assert.equal(res.status, 422);
    assert.deepEqual(Object.keys(res.body.errors).sort(), ['Email', 'Password']);
  });
});

describe('Bearer tokens', () => {
  test('/Auth/me returns the identity from the token', async () => {
    const login = await api.post('/api/Auth/login', { email: USER.email, password: USER.password });
    const res = await api.get('/api/Auth/me', { headers: { Authorization: `Bearer ${login.body.token}` } });
    assert.equal(res.status, 200);
    assert.equal(res.body.email, USER.email);
    assert.equal(res.body.name, 'Omar Hassan');
  });

  test('/Auth/me without a token is a 401', async () => {
    const res = await api.get('/api/Auth/me');
    assert.equal(res.status, 401);
    assert.equal(res.body.code, 'token_required');
  });

  test('a tampered token is rejected', async () => {
    const login = await api.post('/api/Auth/login', { email: USER.email, password: USER.password });
    const [h, b] = login.body.token.split('.');
    const res = await api.get('/api/Auth/me', { headers: { Authorization: `Bearer ${h}.${b}.AAAA` } });
    assert.equal(res.status, 401);
  });

  test('a forged token (signed with another secret) is rejected', async () => {
    const { createHmac } = await import('node:crypto');
    const b64url = (v) => Buffer.from(v).toString('base64url');
    const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
    const payload = b64url(JSON.stringify({ email: 'hacker@example.com', exp: Math.floor(Date.now() / 1000) + 600 }));
    const signature = createHmac('sha256', 'some-other-secret').update(`${header}.${payload}`).digest('base64url');

    const res = await api.get('/api/Auth/me', { headers: { Authorization: `Bearer ${header}.${payload}.${signature}` } });
    assert.equal(res.status, 401);
    assert.ok(!res.text.includes('hacker@example.com'));
  });

  test('an expired token is rejected', async () => {
    const login = await api.post('/api/Auth/login', { email: USER.email, password: USER.password });
    const [header, body] = login.body.token.split('.');
    const claims = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    claims.exp = Math.floor(Date.now() / 1000) - 10;
    const expiredBody = Buffer.from(JSON.stringify(claims)).toString('base64url');

    const res = await api.get('/api/Auth/me', { headers: { Authorization: `Bearer ${header}.${expiredBody}.x` } });
    assert.equal(res.status, 401);
  });
});

describe('Optional global authentication (AUTH_REQUIRED)', () => {
  test('when enabled, resources demand a token and the failure is consistent', async () => {
    const previous = config.auth.required;
    config.auth.required = true;
    let guarded;
    try {
      guarded = await startTestApi();
      const open = await guarded.api.get('/api/Categories');
      assert.equal(open.status, 401);
      assert.deepEqual(expectProblem(open.body, { status: 401, code: 'authentication_required' }), []);

      const registered = await guarded.api.post('/api/Auth/register', { ...USER, email: 'guarded@example.com' });
      assert.equal(registered.status, 201, 'the auth endpoints stay reachable');

      const authed = await guarded.api.get('/api/Categories', {
        headers: { Authorization: `Bearer ${registered.body.token}` },
      });
      assert.equal(authed.status, 200);
    } finally {
      config.auth.required = previous;
      await guarded?.close();
    }
  });
});
