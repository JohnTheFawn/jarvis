const express = require('express');
const router = express.Router();
const validate = require('../../middleware/validate');
const { YouTubeBookmark, YouTubeBookmarksResponse } = require('./models');
const { saveBookmark, getBookmarks } = require('./database');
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

module.exports = router;
