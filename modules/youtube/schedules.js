module.exports = [{
  name: 'youtube.process_downloads',
  description: 'Download the oldest eligible YouTube bookmark',
  cron: '* * * * *',
  timeout_seconds: Number(process.env.YOUTUBE_MAX_RUNTIME_SECONDS || 86400),
  max_retries: 0,
  handler: context => require('./tasks').processDownloads(context),
}];
