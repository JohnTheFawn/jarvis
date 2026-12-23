const { z } = require('zod');

const { UtcDateTime, Timestamps } = require('../../models/common');

const DownloadProfile = z.enum(['audio', 'video']);

const YouTubeChannel = z.object({
  name: z.string().nullish(),
  id: z.string().nullish(),
  url: z.url().nullish(),
});

const YouTubeBookmark = z.object({
  video_id: z.string().regex(/^[\w-]{11}$/),
  download_profile: DownloadProfile,
  url: z.url().refine(value => {
    const url = URL.parse(value);
    return url && url.pathname !== '/playlist' && !url.searchParams.has('list');
  }, 'Use a single video URL without playlist parameters'),
  original_url: z.url().nullish(),
  title: z.string().trim().min(1),
  description: z.string().nullish(),
  upload_date: UtcDateTime.nullish().default(null),
  channel: YouTubeChannel.nullish(),
  thumbnail: z.url().nullish(),
  duration: z.int().nonnegative().nullish(),
  tags: z.array(z.string()).nullish(),
  category: z.string().nullish(),
  playlist_id: z.string().nullish(),
  bookmarked_at: UtcDateTime,
});

const YouTubeBookmarkResponse = YouTubeBookmark.extend({
  ...Timestamps.shape,
  download_status: z.enum(['pending', 'downloading', 'completed', 'failed', 'skipped']),
  downloaded_at: UtcDateTime.nullable(),
  file_path: z.string().nullable(),
  download_error: z.string().nullable(),
  download_attempts: z.int().nonnegative(),
  retry_at: UtcDateTime.nullable(),
}).required();

const YouTubeBookmarksResponse = z.array(YouTubeBookmarkResponse);
const LibraryQuery = z.strictObject({
  q: z.string().trim().max(250).optional(),
  status: YouTubeBookmarkResponse.shape.download_status.optional(),
  profile: DownloadProfile.optional(),
  sort: z.enum(['bookmarked_at', 'upload_date', 'duration', 'title']).default('bookmarked_at'),
  direction: z.enum(['asc', 'desc']).default('desc'),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).max(2147483647).default(0),
});
const LibraryPage = z.object({ items: YouTubeBookmarksResponse, total: z.int() });
const LibraryStats = z.object({
  total: z.int(), pending: z.int(), downloading: z.int(), completed: z.int(), failed: z.int(),
});
const ProfileUpdate = z.strictObject({ download_profile: DownloadProfile });

module.exports = {
  LibraryQuery, LibraryPage, LibraryStats, ProfileUpdate,
  DownloadProfile,
  YouTubeBookmark,
  YouTubeChannel,
  YouTubeBookmarkResponse,
  YouTubeBookmarksResponse,
};
