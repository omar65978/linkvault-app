/**
 * services/auth.service.js — register / sign-in for the shipped front-end.
 *
 * The requirements brief describes an open MVP API and never mentions
 * authentication. These endpoints exist so the front-end's Register / Sign In
 * screens work against a real backend instead of a mock; the documented
 * resource endpoints stay reachable without a token (see config.auth.required).
 *
 * Tokens are HS256 JWTs signed with node:crypto — no external dependency.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { ApiError, conflict } from '../http-errors.js';
import { FieldValidator, validateEmail, validatePassword } from '../validators.js';
import config from '../config.js';

/* ------------------------------------------------------------------- JWT */

const b64url = (buf) => Buffer.from(buf).toString('base64url');

function sign(payload, secret) {
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = b64url(JSON.stringify(payload));
  const signature = createHmac('sha256', secret).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${signature}`;
}

export function verifyToken(token, secret = config.auth.secret) {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const [header, body, signature] = parts;
  const expected = createHmac('sha256', secret).update(`${header}.${body}`).digest();
  const given = Buffer.from(signature, 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;

  let payload;
  try {
    payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (payload.exp && Number(payload.exp) * 1000 < Date.now()) return null;
  return payload;
}

/** Read `Authorization: Bearer <token>`; returns null when absent/invalid. */
export function bearerFrom(req) {
  const header = req.headers.authorization || '';
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? verifyToken(match[1]) : null;
}

/* ----------------------------------------------------------------- users */

export function createAuthService(userRepo) {
  const now = () => new Date().toISOString();

  const CLAIMS = {
    email: 'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress',
    name: 'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/name',
  };

  function issueToken(user) {
    const issuedAt = Math.floor(Date.now() / 1000);
    const payload = {
      sub: String(user.id),
      [CLAIMS.email]: user.email,
      [CLAIMS.name]: `${user.firstName} ${user.lastName}`.trim(),
      email: user.email,
      name: `${user.firstName} ${user.lastName}`.trim(),
      iss: config.auth.issuer,
      aud: config.auth.audience,
      iat: issuedAt,
      exp: issuedAt + config.auth.tokenTtlSeconds,
    };
    return {
      token: sign(payload, config.auth.secret),
      expiresAt: new Date((issuedAt + config.auth.tokenTtlSeconds) * 1000).toISOString(),
    };
  }

  function publicUser(user) {
    return { id: user.id, firstName: user.firstName, lastName: user.lastName, email: user.email };
  }

  return {
    register(body = {}) {
      const v = new FieldValidator();

      const firstName = typeof body.firstName === 'string' ? body.firstName.trim() : '';
      if (!firstName) v.add('FirstName', 'First name is required.');
      else if (firstName.length > config.limits.user.firstName) v.add('FirstName', 'First name is too long.');

      const lastName = typeof body.lastName === 'string' ? body.lastName.trim() : '';
      if (!lastName) v.add('LastName', 'Last name is required.');
      else if (lastName.length > config.limits.user.lastName) v.add('LastName', 'Last name is too long.');

      const { value: email } = validateEmail(body.email, v, 'Email');
      validatePassword(body.password, v, 'Password');

      const confirm = body.confirmPassword ?? body.confirm;
      if (confirm !== undefined && typeof body.password === 'string' && confirm !== body.password) {
        v.add('ConfirmPassword', 'Passwords do not match.');
      }

      v.throwIfInvalid();

      if (userRepo.findByEmail(email)) {
        throw conflict(
          'An account with this email already exists. Please sign in instead.',
          'user_email_duplicate',
          { Email: ['This email is already registered.'] },
        );
      }

      const { id } = userRepo.create({
        firstName, lastName, email, password: body.password, createdAt: now(),
      });
      const user = userRepo.findById(id);
      return { ...issueToken(user), user: publicUser(user) };
    },

    login(body = {}) {
      const v = new FieldValidator();
      const { value: email } = validateEmail(body.email, v, 'Email');
      const password = typeof body.password === 'string' ? body.password : '';
      if (!password) v.add('Password', 'Password is required.');
      v.throwIfInvalid();

      const user = userRepo.findByEmail(email);
      // Same message for "no such user" and "wrong password": never reveal
      // which accounts exist.
      if (!user || !userRepo.verifyPassword(password, user.passwordHash, user.passwordSalt)) {
        throw new ApiError(401, 'Invalid email or password.', {
          code: 'invalid_credentials',
          title: 'Unauthorized',
        });
      }

      return { ...issueToken(user), user: publicUser(user) };
    },

    /** Echo the caller's identity back — handy for "am I still signed in?". */
    me(req) {
      const claims = bearerFrom(req);
      if (!claims) {
        throw new ApiError(401, 'A valid access token is required.', {
          code: 'token_required',
          title: 'Unauthorized',
        });
      }
      return { email: claims[CLAIMS.email] || claims.email || '', name: claims[CLAIMS.name] || claims.name || '' };
    },
  };
}

export default createAuthService;
