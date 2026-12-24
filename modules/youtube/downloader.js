const path = require('node:path');
const fs = require('node:fs/promises');
const { spawn, execFile } = require('node:child_process');
const { downloadDirectory } = require('./config');

const profiles = {
  video: ['-f', 'bv*+ba/b', '-t', 'mkv', '--sponsorblock-remove', 'sponsor'],
  audio: ['-f', 'ba/b', '-x'],
};

/** @import { YouTubeBookmark } from './types' */
/** @typedef {Pick<YouTubeBookmark, 'video_id'|'download_profile'> & {url?: string}} DownloadTarget */
/** @typedef {{executable: string, args: string[], directory: string, id: string}} DownloadCommand */

/**
 * Build a single-video yt-dlp command.
 * @param {DownloadTarget} bookmark
 * @returns {DownloadCommand}
 */
function commandFor({ video_id, download_profile }) {
  if (!/^[\w-]{11}$/.test(video_id)) throw new Error('Invalid YouTube video ID');
  const directory = downloadDirectory(download_profile);
  const tools = process.env.YOUTUBE_TOOLS_PATH;
  const executable = tools ? path.resolve(tools, 'yt-dlp.exe') : 'yt-dlp';
  const args = [
    '--ignore-config', '--no-playlist', '--no-overwrites', '--windows-filenames',
    '--progress', '--newline', '--progress-delta', '10',
    '--progress-template', 'download:jarvis-bytes=%(progress.downloaded_bytes)s',
    '--encoding', 'utf-8', '--js-runtimes', 'node:' + process.execPath,
    ...(tools ? ['--ffmpeg-location', path.resolve(tools)] : []),
    ...profiles[download_profile], '--embed-metadata', '--embed-thumbnail',
    '-P', directory, '-o', '%(title).120B [%(id)s].%(ext)s',
    '--print', 'after_move:filepath', '--no-simulate',
    '--', 'https://www.youtube.com/watch?v=' + video_id,
  ];
  return { executable, args, directory, id: video_id };
}

// FFmpeg can be busy merging or remuxing without printing progress.
/**
 * Capture file sizes and modification times.
 * @param {string} directory - Output folder
 * @param {string} id - Video ID
 * @returns {Promise<string>} Serialized file state.
 */
async function fileSnapshot(directory, id) {
  const names = (await fs.readdir(directory)).filter(name => name.includes('[' + id + ']')).sort();
  const files = await Promise.all(names.map(async name => {
    try {
      const info = await fs.stat(path.join(directory, name));
      return [name, info.size, info.mtimeMs];
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      return null;
    }
  }));
  return JSON.stringify(files);
}

/**
 * Run yt-dlp and stop stalled downloads.
 * @param {DownloadCommand} command
 * @param {AbortSignal} [signal] - Cancellation signal
 * @returns {Promise<string|undefined>} Last output line.
 */
function runCommand({ executable, args, directory, id }, signal) {
  signal?.throwIfAborted();
  const idle = Number(process.env.YOUTUBE_IDLE_TIMEOUT_SECONDS || 900);
  if (!Number.isInteger(idle) || idle < 1 || idle > 2147483) {
    throw new Error('Invalid YOUTUBE_IDLE_TIMEOUT_SECONDS');
  }
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.PGPASSWORD;
    const child = spawn(executable, args, {
      env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    let errors = '';
    let lastBytes;
    let snapshot = '[]';
    let timedOut = false;
    let lastActivity = Date.now();
    /**
     * Track changes in downloaded bytes.
     * @param {string} chunk - Process output
     */
    function progress(chunk) {
      for (const [, bytes] of chunk.matchAll(/jarvis-bytes=(\d+)/g)) {
        if (bytes !== lastBytes) {
          lastBytes = bytes;
          lastActivity = Date.now();
        }
      }
    }
    child.stdout.setEncoding('utf8').on('data', chunk => {
      output = (output + chunk).slice(-8192);
      progress(chunk);
    });
    child.stderr.setEncoding('utf8').on('data', chunk => {
      errors = (errors + chunk).slice(-4096);
      progress(chunk);
    });

    let checking = false;
    const timer = setInterval(async () => {
      if (checking || timedOut) return;
      checking = true;
      try {
        const current = await fileSnapshot(directory, id);
        if (current !== snapshot) lastActivity = Date.now();
        snapshot = current;
      } catch {
        // A missing or inaccessible folder is not a sign of progress.
      } finally {
        checking = false;
      }
      if (Date.now() - lastActivity >= idle * 1000) {
        timedOut = true;
        stop();
      }
    }, Math.min(30000, idle * 500));

    /** Stop the downloader and its child processes. */
    function stop() {
      if (!child.pid || child.exitCode !== null) return;
      if (process.platform === 'win32') {
        // Stop FFmpeg and any other descendants before the scheduler closes the thread.
        execFile('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true },
          error => { if (error) child.kill(); });
      } else {
        child.kill();
      }
    }
    signal?.addEventListener('abort', stop, { once: true });
    child.once('error', reject);
    child.once('close', code => {
      clearInterval(timer);
      signal?.removeEventListener('abort', stop);
      if (signal?.aborted) return reject(signal.reason);
      if (timedOut) return reject(new Error('No download or FFmpeg progress for ' + idle + ' seconds'));
      if (code !== 0) {
        const message = errors.trim().split(/\r?\n/).slice(-3).join(' ').replace(/https?:\/\/\S+/g, '[URL]');
        return reject(new Error(message || 'yt-dlp exited with code ' + code));
      }
      resolve(output.trim().split(/\r?\n/).at(-1));
    });
  });
}

/**
 * Download and verify a media file.
 * @param {DownloadTarget} bookmark
 * @param {AbortSignal} [signal] - Cancellation signal
 * @returns {Promise<string>} Saved path.
 */
async function download(bookmark, signal) {
  const command = commandFor(bookmark);
  await fs.mkdir(command.directory, { recursive: true });
  const file = await runCommand(command, signal);
  if (!file || path.dirname(path.resolve(file)) !== command.directory ||
      !path.basename(file).includes('[' + bookmark.video_id + '].')) {
    throw new Error('yt-dlp did not return the expected output path');
  }
  const info = await fs.stat(file);
  if (!info.isFile() || !info.size) throw new Error('Missing or empty download');
  return file;
}

module.exports = { commandFor, runCommand, download };
