/**
 * services/categories.service.js — the category rules from the brief.
 *
 *   • name: short text, required, unique case-insensitively
 *   • description: medium text, optional
 *   • createdAt: tracked automatically
 *   • list / get / create / update / delete
 *   • list and get include bookmarkCount + noteCount
 *   • delete is refused while the category still holds bookmarks or notes
 */
import { ApiError, notFound, conflict, businessRule } from '../http-errors.js';
import { FieldValidator, idParam } from '../validators.js';
import config from '../config.js';

export function createCategoriesService(repo) {
  const now = () => new Date().toISOString();

  /** Validate name/description and return trimmed values. */
  function validatePayload(body, { partial = false } = {}) {
    const v = new FieldValidator();
    const out = {};

    if (!partial || body.name !== undefined) {
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      if (!name) v.add('Name', 'Category name is required.');
      else if (name.length > config.limits.category.name) {
        v.add('Name', `Category name must not exceed ${config.limits.category.name} characters.`);
      }
      out.name = name;
    }

    if (body.description !== undefined && body.description !== null) {
      if (typeof body.description !== 'string') {
        v.add('Description', 'Description must be text.');
      } else if (body.description.length > config.limits.category.description) {
        v.add('Description', `Description must not exceed ${config.limits.category.description} characters.`);
      }
      out.description = String(body.description ?? '').trim();
    } else if (!partial) {
      out.description = '';
    }

    v.throwIfInvalid();
    return out;
  }

  /** "must be unique — case-insensitive" */
  function assertNameAvailable(name, excludeId = null) {
    const clash = repo.findByNameKey(name.toLowerCase(), excludeId);
    if (clash) {
      throw conflict(
        `A category named "${clash.name}" already exists.`,
        'category_name_duplicate',
        { Name: [`A category named "${clash.name}" already exists.`] },
      );
    }
  }

  return {
    /** All categories, each with its bookmark and note counts. */
    list() {
      return repo.list();
    },

    /** One category by id, with counts; 404 names the id that was asked for. */
    getById(rawId) {
      const id = idParam(rawId, 'category');
      const category = repo.findById(id);
      if (!category) throw notFound('Category', id);
      return category;
    },

    create(body = {}) {
      const { name, description } = validatePayload(body);
      assertNameAvailable(name);
      const { id } = repo.insert({ name, description, createdAt: now() });
      return repo.findById(id);
    },

    update(rawId, body = {}) {
      const id = idParam(rawId, 'category');
      if (!repo.findById(id)) throw notFound('Category', id);

      const existing = repo.findById(id);
      const patch = validatePayload(body, { partial: true });
      const name = patch.name !== undefined ? patch.name : existing.name;
      const description = patch.description !== undefined ? patch.description : existing.description;

      assertNameAvailable(name, id);
      repo.update({ id, name, description });
      return repo.findById(id);
    },

    /**
     * "A category cannot be deleted if it still has bookmarks or notes inside
     * it — the user must move or delete them first." The message says why, and
     * how many of each are blocking it.
     */
    delete(rawId) {
      const id = idParam(rawId, 'category');
      const category = repo.findById(id);
      if (!category) throw notFound('Category', id);

      const { bookmarks, notes } = repo.contentCounts(id);
      if (bookmarks > 0 || notes > 0) {
        const parts = [];
        if (bookmarks > 0) parts.push(`${bookmarks} bookmark${bookmarks === 1 ? '' : 's'}`);
        if (notes > 0) parts.push(`${notes} note${notes === 1 ? '' : 's'}`);
        throw businessRule(
          `Category "${category.name}" cannot be deleted because it still contains ${parts.join(' and ')}. ` +
          'Move or delete them first.',
          'category_not_empty',
        );
      }

      repo.delete(id);
      return null; // 204 No Content
    },
  };
}

export default createCategoriesService;
