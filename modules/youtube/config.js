const path = require('node:path');
const { DownloadProfile } = require('./models');

const folders = { audio: 'Music', video: 'Videos' };

function downloadDirectory(profile, root = process.env.YOUTUBE_DOWNLOAD_PATH) {
  if (!root?.trim()) throw new Error('Set YOUTUBE_DOWNLOAD_PATH in .env');
  return path.resolve(root, folders[DownloadProfile.parse(profile)]);
}

module.exports = { downloadDirectory };
