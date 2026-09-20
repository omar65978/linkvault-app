/**
 * routes/categories.routes.js
 *
 *   GET    /Categories       → all categories, each with bookmarkCount + noteCount
 *   POST   /Categories       → create
 *   GET    /Categories/:id   → one category (with counts)
 *   PUT    /Categories/:id   → update
 *   DELETE /Categories/:id   → delete (refused while it holds content)
 *
 * Express 5 forwards rejected promises from async handlers straight to the
 * error middleware, so no try/catch boilerplate is needed here.
 */
import { Router } from 'express';

export function createCategoriesRouter(service) {
  const router = Router();

  router.get('/', async (req, res) => {
    res.json(await service.list());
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

  return router;
}

export default createCategoriesRouter;
