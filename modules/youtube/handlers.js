const { z } = require('zod');
const { DownloadProfile } = require('./models');

module.exports = [{
  name: 'youtube.process_downloads',
  description: 'Download one pending bookmark, optionally filtered by profile',
  parameters: z.strictObject({ profile: DownloadProfile.optional() }),
  /**
   * Load the downloader for this run.
   * @param {import('./tasks').DownloadContext} context
   */
  handler: context => require('./tasks').processDownloads(context),
}];
