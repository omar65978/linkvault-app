/**
 * routes/body-hint.js — did the client actually send a request body?
 *
 * Express' JSON parser turns "no body" into `{}` and a literal `null` body into
 * `null`, so the two are indistinguishable from `req.body` alone. The
 * Content-Type header is the honest signal, and the toggle actions need it:
 * "no body" means *flip the flag*, "null" means *nonsense, ask again*.
 */
export function hasBody(req) {
  return Boolean(req.headers['content-type']);
}

export default hasBody;
