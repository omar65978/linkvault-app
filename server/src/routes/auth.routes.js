/**
 * routes/auth.routes.js — sign-in support for the shipped front-end.
 *
 * Not part of the requirements brief (which defines an open MVP API); present
 * so the UI's Register / Sign In screens work against a real backend.
 *
 *   POST /Auth/register → { token, expiresAt, user }
 *   POST /Auth/login    → { token, expiresAt, user }
 *   GET  /Auth/me       → identity from the bearer token
 */
import { Router } from 'express';

export function createAuthRouter(service) {
  const router = Router();

  router.post('/register', async (req, res) => {
    res.status(201).json(await service.register(req.body));
  });

  router.post('/login', async (req, res) => {
    res.json(await service.login(req.body));
  });

  router.get('/me', async (req, res) => {
    res.json(service.me(req));
  });

  return router;
}

export default createAuthRouter;
