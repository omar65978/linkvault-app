/**
 * services/bookmarks.service.js — bookmark and annotation-note rules.
 *
 * Bookmarks
 *   • URL: long text, required, valid, unique across the whole system
 *   • title: medium text, required
 *   • isFavorite / isArchived: default false
 *   • categoryId: required, and the category must exist
 *   • createdAt: tracked automatically
 *   • the URL cannot be changed after creation
 *   • favourite and archive are dedicated toggle actions, not part of update
 *   • detail response carries categoryName + noteCount
 *   • filters: categoryId, isFavorite, isArchived, search (title OR url)
 *
 * Annotation notes
 *   • content: medium text, required; createdAt tracked automatically
 *   • always reached through the parent bookmark
 *   • list / add / delete
 *   • the parent bookmark must exist ("bookmark not found")
 *   • a note can only be deleted through its own bookmark
 *   • deleting a bookmark deletes its notes (ON DELETE CASCADE)
 */
import { ApiError, notFound, conflict, businessRule } from '../http-errors.js';
import { FieldValidator, idParam, validateUrl, parseListQuery, flagField } from '../validators.js';
import config from '../config.js';

export function createBookmarksService(repo, categoriesRepo) {
  const now = () => new Date().toISOString();

  /* ------------------------------------------------------------ helpers */

  /** "The referenced category must exist — if it doesn't, reject … clearly." */
  function assertCategoryExists(categoryId) {
    if (!repo.categoryExists(categoryId)) {
      throw businessRule(
        `Category with id ${categoryId} does not exist. Choose an existing category for the bookmark.`,
        'bookmark_category_not_found',
        422,
      );
    }
  }

  /** "must be unique across the system" */
  function assertUrlAvailable(url, excludeId = null) {
    const clash = repo.findByUrlKey(url.toLowerCase(), excludeId);
    if (clash) {
      throw conflict(
        `A bookmark with the URL "${url}" already exists.`,
        'bookmark_url_duplicate',
        { Url: ['A bookmark with this URL already exists.'] },
      );
    }
  }

  function requireBookmark(rawId) {
    const id = idParam(rawId, 'bookmark');
    const bookmark = repo.findById(id);
    if (!bookmark) throw notFound('Bookmark', id);
    return { id, bookmark };
  }

  function validateCreate(body = {}) {
    const v = new FieldValidator();

    const { value: url } = validateUrl(body.url ?? body.Url, v, 'Url');

    const title = typeof body.title === 'string' ? body.title.trim() : '';
    if (!title) v.add('Title', 'Bookmark title is required.');
    else if (title.length > config.limits.bookmark.title) {
      v.add('Title', `Title must not exceed ${config.limits.bookmark.title} characters.`);
    }

    const categoryId = Number.parseInt(body.categoryId ?? body.CategoryId, 10);
    if (!Number.isInteger(categoryId) || categoryId <= 0) {
      v.add('CategoryId', 'A category is required. Provide the id of an existing category.');
    }

    v.throwIfInvalid();
    return { url, title, categoryId };
  }

  function validateUpdate(body = {}) {
    const v = new FieldValidator();

    const title = typeof body.title === 'string' ? body.title.trim() : '';
    if (!title) v.add('Title', 'Bookmark title is required.');
    else if (title.length > config.limits.bookmark.title) {
      v.add('Title', `Title must not exceed ${config.limits.bookmark.title} characters.`);
    }

    const categoryId = Number.parseInt(body.categoryId ?? body.CategoryId, 10);
    if (!Number.isInteger(categoryId) || categoryId <= 0) {
      v.add('CategoryId', 'A category is required. Provide the id of an existing category.');
    }

    v.throwIfInvalid();
    return { title, categoryId };
  }

  function validateNoteContent(body = {}) {
    const v = new FieldValidator();
    const content = typeof body.content === 'string' ? body.content.trim() : '';
    if (!content) v.add('Content', 'Note content is required.');
    else if (content.length > config.limits.bookmarkNote.content) {
      v.add('Content', `Note content must not exceed ${config.limits.bookmarkNote.content} characters.`);
    }
    v.throwIfInvalid();
    return content;
  }

  /* -------------------------------------------------------------- API */

  return {
    /** Filters: category, favourite, archived, search over title or URL. */
    list(query = {}) {
      const filters = parseListQuery(query, { searchFields: ['title', 'url'] });
      return repo.list(filters);
    },

    /** Detail includes categoryName and how many annotations are attached. */
    getById(rawId) {
      const { bookmark } = requireBookmark(rawId);
      return bookmark;
    },

    create(body = {}) {
      const { url, title, categoryId } = validateCreate(body);
      assertCategoryExists(categoryId);
      assertUrlAvailable(url);

      const { id } = repo.insert({
        url,
        title,
        isFavorite: false,   // "defaults to false"
        isArchived: false,   // "defaults to false"
        categoryId,
        createdAt: now(),
      });
      return repo.findById(id);
    },

    /**
     * Update accepts title and category only. A different URL in the body is
     * rejected rather than silently ignored, because the brief is explicit
     * that the URL is immutable — a silent no-op would mislead the caller.
     */
    update(rawId, body = {}) {
      const { id, bookmark } = requireBookmark(rawId);
      const { title, categoryId } = validateUpdate(body);

      const incomingUrl = body.url ?? body.Url;
      const sameUrl = typeof incomingUrl === 'string'
        && incomingUrl.trim().toLowerCase() === bookmark.url.trim().toLowerCase();
      if (incomingUrl !== undefined && incomingUrl !== null && String(incomingUrl).trim() && !sameUrl) {
        throw businessRule(
          'A bookmark URL cannot be changed after creation. Delete the bookmark and create a new one with the desired URL.',
          'bookmark_url_immutable',
        );
      }

      assertCategoryExists(categoryId);
      repo.update({ id, title, categoryId });
      return repo.findById(id);
    },

    /**
     * Dedicated toggle — not part of the generic update. An empty body flips
     * the flag; `{ isFavorite: true|false }` sets it explicitly so a client can
     * stay idempotent.
     */
    toggleFavorite(rawId, body, bodySent) {
      const { desired } = flagField(body, { flag: 'isFavorite', label: 'isFavorite', bodySent });
      const { id } = requireBookmark(rawId);
      repo.setFlag(id, 'isFavorite', desired);
      return repo.findById(id);
    },

    /** Dedicated toggle — not part of the generic update. */
    toggleArchived(rawId, body, bodySent) {
      const { desired } = flagField(body, { flag: 'isArchived', label: 'isArchived', bodySent });
      const { id } = requireBookmark(rawId);
      repo.setFlag(id, 'isArchived', desired);
      return repo.findById(id);
    },

    /** Cascade delete of annotations is enforced by the schema. */
    delete(rawId) {
      const { id } = requireBookmark(rawId);
      repo.delete(id);
      return null; // 204 No Content
    },

    /* ------------------------------------------------ annotation notes */

    notes: {
      /** "Before any operation, verify the parent bookmark exists." */
      list(rawBookmarkId) {
        const { id } = requireBookmark(rawBookmarkId);
        return repo.listNotes(id);
      },

      add(rawBookmarkId, body = {}) {
        const { id } = requireBookmark(rawBookmarkId);
        const content = validateNoteContent(body);
        return repo.addNote({ bookmarkId: id, content, createdAt: now() });
      },

      /**
       * Ownership is part of the lookup key: a note that belongs to a
       * different bookmark is reported as not found, never deleted. The
       * message names both ids so a wrong guess is obvious to the caller.
       */
      remove(rawBookmarkId, rawNoteId) {
        const { id } = requireBookmark(rawBookmarkId);
        const noteId = idParam(rawNoteId, 'note');

        if (!repo.findNote(id, noteId)) {
          throw new ApiError(404, `Note with id ${noteId} was not found on bookmark ${id}.`, {
            code: 'bookmark_note_not_found',
            title: 'Not Found',
          });
        }
        repo.deleteNote(id, noteId);
        return null; // 204 No Content
      },

      count(bookmarkId) {
        return repo.countNotes(bookmarkId);
      },
    },
  };
}

export default createBookmarksService;
