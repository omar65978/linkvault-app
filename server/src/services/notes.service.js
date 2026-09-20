/**
 * services/notes.service.js — standalone notes (not attached to a bookmark).
 *
 *   • title: medium text, required
 *   • content: long text, required
 *   • isPinned: defaults to false, with its own dedicated toggle action
 *   • categoryId: required, and the category must exist
 *   • createdAt: tracked automatically
 *   • list / get / create / update / delete
 *   • responses include categoryName
 *   • filters: categoryId, isPinned, search (title OR content)
 */
import { notFound, businessRule } from '../http-errors.js';
import { FieldValidator, idParam, parseListQuery, flagField } from '../validators.js';
import config from '../config.js';

export function createNotesService(repo) {
  const now = () => new Date().toISOString();

  function assertCategoryExists(categoryId) {
    if (!repo.categoryExists(categoryId)) {
      throw businessRule(
        `Category with id ${categoryId} does not exist. Choose an existing category for the note.`,
        'note_category_not_found',
        422,
      );
    }
  }

  function requireNote(rawId) {
    const id = idParam(rawId, 'note');
    const note = repo.findById(id);
    if (!note) throw notFound('Note', id);
    return { id, note };
  }

  function validate(body = {}) {
    const v = new FieldValidator();

    const title = typeof body.title === 'string' ? body.title.trim() : '';
    if (!title) v.add('Title', 'Note title is required.');
    else if (title.length > config.limits.note.title) {
      v.add('Title', `Title must not exceed ${config.limits.note.title} characters.`);
    }

    const content = typeof body.content === 'string' ? body.content.trim() : '';
    if (!content) v.add('Content', 'Note content is required.');
    else if (content.length > config.limits.note.content) {
      v.add('Content', `Content must not exceed ${config.limits.note.content} characters.`);
    }

    const categoryId = Number.parseInt(body.categoryId ?? body.CategoryId, 10);
    if (!Number.isInteger(categoryId) || categoryId <= 0) {
      v.add('CategoryId', 'A category is required. Provide the id of an existing category.');
    }

    v.throwIfInvalid();
    return { title, content, categoryId };
  }

  return {
    list(query = {}) {
      const filters = parseListQuery(query, { searchFields: ['title', 'content'] });
      return repo.list(filters);
    },

    getById(rawId) {
      const { note } = requireNote(rawId);
      return note;
    },

    create(body = {}) {
      const { title, content, categoryId } = validate(body);
      assertCategoryExists(categoryId);

      const { id } = repo.insert({
        title,
        content,
        isPinned: false,     // "defaults to false"
        categoryId,
        createdAt: now(),
      });
      return repo.findById(id);
    },

    update(rawId, body = {}) {
      const { id } = requireNote(rawId);
      const { title, content, categoryId } = validate(body);
      assertCategoryExists(categoryId);

      repo.update({ id, title, content, categoryId });
      return repo.findById(id);
    },

    /**
     * Dedicated toggle — not part of the generic update. An empty body flips
     * the pin; `{ isPinned: true|false }` sets it explicitly.
     */
    togglePinned(rawId, body, bodySent) {
      const { desired } = flagField(body, { flag: 'isPinned', label: 'isPinned', bodySent });
      const { id } = requireNote(rawId);
      repo.togglePinned(id, desired);
      return repo.findById(id);
    },

    delete(rawId) {
      const { id } = requireNote(rawId);
      repo.delete(id);
      return null; // 204 No Content
    },
  };
}

export default createNotesService;
