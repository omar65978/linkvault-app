/**
 * routes/notes.routes.js — standalone notes.
 *
 *   GET    /Notes                → list (?categoryId&isPinned&search)
 *   POST   /Notes                → create
 *   GET    /Notes/:id            → one note (with categoryName)
 *   PUT    /Notes/:id            → update
 *   DELETE /Notes/:id            → delete
 *   PATCH  /Notes/:id/pin        → dedicated toggle
 */
import { Router } from 'express';
import { hasBody } from './body-hint.js';

export function createNotesRouter(service) {
  const router = Router();

  router.get('/', async (req, res) => {
    res.json(await service.list(req.query));
  });

  router.post('/', async (req, res) => {
    const created = await service.create(req.body);
    res.status(201).location(`${req.baseUrl}/${created.id}`).json(created);
  });

  router.get('/:id', async (req, res) => {
    res.json(await service.getById(req.params.id));
  });

  router.put('/:id', async (req, res) => {
    res.json(await service.update(req.params.id, req.body));
  });

  router.delete('/:id', async (req, res) => {
    await service.delete(req.params.id);
    res.status(204).end();
  });

  /* Pin is its own action, not part of the generic update.
     Empty body = flip; { isPinned: true|false } = set explicitly. */
  router.patch('/:id/pin', async (req, res) => {
    res.json(await service.togglePinned(req.params.id, req.body, hasBody(req)));
  });

  return router;
}

export default createNotesRouter;
