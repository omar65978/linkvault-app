/**
 * routes/bookmarks.routes.js
 *
 *   GET    /Bookmarks                          → list (?categoryId&isFavorite&isArchived&search)
 *   POST   /Bookmarks                          → create
 *   GET    /Bookmarks/:id                      → detail (categoryName + noteCount)
 *   PUT    /Bookmarks/:id                      → update title/category (URL immutable)
 *   DELETE /Bookmarks/:id                      → delete (annotations cascade)
 *   PATCH  /Bookmarks/:id/favorite             → dedicated toggle
 *   PATCH  /Bookmarks/:id/archive              → dedicated toggle
 *
 *   GET    /Bookmarks/:id/notes                → list annotations
 *   POST   /Bookmarks/:id/notes                → add annotation
 *   DELETE /Bookmarks/:id/notes/:noteId        → delete annotation (ownership checked)
 *
 * Annotation notes are mounted *under* the bookmark, never at the top level —
 * the brief requires them to be reached only through their parent.
 */
import { Router } from 'express';
import { hasBody } from './body-hint.js';

export function createBookmarksRouter(service) {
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

  /* Toggle actions — deliberately separate routes, not part of PUT.
     Empty body = flip; { isFavorite: true|false } = set explicitly. */
  router.patch('/:id/favorite', async (req, res) => {
    res.json(await service.toggleFavorite(req.params.id, req.body, hasBody(req)));
  });

  router.patch('/:id/archive', async (req, res) => {
    res.json(await service.toggleArchived(req.params.id, req.body, hasBody(req)));
  });

  /* ------------------------------------------------- annotation notes */
  router.get('/:id/notes', async (req, res) => {
    res.json(await service.notes.list(req.params.id));
  });

  router.post('/:id/notes', async (req, res) => {
    const note = await service.notes.add(req.params.id, req.body);
    res.status(201).location(`${req.baseUrl}/${req.params.id}/notes/${note.id}`).json(note);
  });

  router.delete('/:id/notes/:noteId', async (req, res) => {
    await service.notes.remove(req.params.id, req.params.noteId);
    res.status(204).end();
  });

  return router;
}

export default createBookmarksRouter;
