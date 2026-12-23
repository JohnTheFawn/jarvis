const express = require('express');
const router = express.Router();
const validate = require('../../middleware/validate');
const { YouTubeBookmark, YouTubeBookmarksResponse, YouTubeBookmarkResponse,
  LibraryQuery, LibraryPage, LibraryStats, ProfileUpdate } = require('./models');
const { saveBookmark, getBookmarks, searchBookmarks, stats, getBookmark,
  changeProfile, retryBookmark, removeBookmark } = require('./database');
const { createLogger, bold } = require('../../logger');
const log = createLogger('YouTube', 'red');

async function acceptBookmark(req, res) {
  const bookmark = req.body;
  let saved;
  try {
    saved = await saveBookmark(bookmark);
  } catch (error) {
    log.error('Failed to save bookmark:', bold(bookmark.title), error);
    return res.status(500).json({ error: 'INTERNAL_SERVER_ERROR' });
  }
  if (!saved) {
    log.warn('Already bookmarked:', bold(bookmark.title));
    return res.status(409).json({
      error: 'BOOKMARK_ALREADY_EXISTS',
      message: 'This video has already been bookmarked.',
    });
  }
  log.success('Bookmark saved:', bold(bookmark.title));
  res.sendStatus(201);
}

router.post('/bookmark', validate(YouTubeBookmark, 'INVALID_BOOKMARK'), acceptBookmark);
router.get('/bookmarks', async (req, res) => {
  res.json(YouTubeBookmarksResponse.parse(await getBookmarks()));
});

router.use(require('../../middleware/local'));
router.get('/stats', async (req, res) => res.json(LibraryStats.parse(await stats())));
router.get('/library', async (req, res) => {
  const query = LibraryQuery.safeParse(req.query);
  if (!query.success) return res.status(400).json({ error: 'INVALID_FILTERS' });
  res.json(LibraryPage.parse(await searchBookmarks(query.data)));
});

router.param('id', (req, res, next, id) => {
  if (!YouTubeBookmark.shape.video_id.safeParse(id).success) {
    return res.status(400).json({ error: 'INVALID_VIDEO_ID' });
  }
  next();
});

async function respond(req, res, bookmark) {
  if (bookmark) return res.json(YouTubeBookmarkResponse.parse(bookmark));
  if (req.method !== 'GET' && await getBookmark(req.params.id)) {
    return res.status(409).json({ error: 'BOOKMARK_STATE_CONFLICT' });
  }
  res.status(404).json({ error: 'BOOKMARK_NOT_FOUND' });
}

router.get('/bookmarks/:id', async (req, res) => {
  return respond(req, res, await getBookmark(req.params.id));
});
router.patch('/bookmarks/:id', validate(ProfileUpdate), async (req, res) => {
  return respond(req, res, await changeProfile(req.params.id, req.body.download_profile));
});
router.post('/bookmarks/:id/retry', async (req, res) => {
  return respond(req, res, await retryBookmark(req.params.id));
});
router.delete('/bookmarks/:id', async (req, res) => {
  if (await removeBookmark(req.params.id)) return res.status(204).end();
  return respond(req, res);
});

module.exports = router;
