const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { YouTubeBookmark } = require('../modules/youtube/models');

test('widget saves a single video with the selected profile', async () => {
  const requests = [];
  const buttons = [];
  let refresh;
  let reset;
  const document = {
    /** Simulate a missing widget. */
    getElementById: () => null,
    /** Simulate an empty player list. */
    querySelectorAll: () => [],
    head: {
      /** Ignore inserted nodes. */
      append() {},
    },
    body: {
      /** Ignore inserted nodes. */
      append() {},
    },
    /**
     * Capture widget buttons.
     * @param {string} tag - Element name
     */
    createElement(tag) {
      const element = {
        dataset: {},
        /** Ignore inserted nodes. */
        append() {},
        /** Ignore attributes. */
        setAttribute() {},
        /**
         * Store the event callback.
         * @param {string} event - Event name
         * @param {Function} handler - Test callback
         */
        addEventListener(event, handler) { this[event] = handler; },
      };
      if (tag === 'button') buttons.push(element);
      return element;
    },
  };
  const location = { href: 'https://www.youtube.com/watch?v=ZeroCool404&list=Gibson' };
  const player = {
    videoDetails: { videoId: 'ZeroCool404', title: 'Hack the Pantry' },
    microformat: { playerMicroformatRenderer: { uploadDate: '1995-09-15' } },
  };
  const script = fs.readFileSync(require.resolve('../modules/youtube/quick-bookmark.user.js'), 'utf8');
  vm.runInNewContext(script, {
    document, location, URL, window: {
      /** Ignore navigation. */
      addEventListener() {},
    },
    unsafeWindow: { document, ytInitialPlayerResponse: player },
    /**
     * Capture the outgoing request.
     * @param {object} request - Request options
     */
    GM_xmlhttpRequest: request => requests.push(request),
    /**
     * Capture the refresh callback.
     * @param {Function} callback
     */
    setInterval(callback) { refresh = callback; },
    /**
     * Capture the reset callback.
     * @param {Function} callback
     */
    setTimeout(callback) { reset = callback; },
    /** Ignore timer cancellation. */
    clearTimeout() {},
  });

  const [video, audio] = buttons;
  assert.deepEqual(buttons.map(b => b.textContent), ['Video', 'Audio']);
  for (const [button, profile, status] of [[video, 'video', 201], [audio, 'audio', 409]]) {
    const saving = button.click();
    assert.ok(buttons.every(b => b.disabled));
    const request = requests.shift();
    assert.equal(request.url, 'http://127.0.0.1:3000/api/youtube/bookmark');
    const payload = YouTubeBookmark.parse(JSON.parse(request.data));
    assert.equal(payload.download_profile, profile);
    assert.equal(payload.url, 'https://www.youtube.com/watch?v=ZeroCool404');
    assert.equal(payload.original_url, location.href);
    assert.equal(payload.playlist_id, 'Gibson');
    assert.equal(payload.upload_date, null);
    request.onload({ status });
    await saving;
    assert.equal(button.dataset.state, status === 201 ? 'ok' : 'exists');
    reset();
  }

  const saving = audio.click();
  location.href = 'https://www.youtube.com/watch?v=AcidBurn404';
  refresh();
  requests.shift().onload({ status: 201 });
  await saving;
  assert.ok(buttons.every(b => b.disabled && b.dataset.state === 'off'));
  player.videoDetails.videoId = 'AcidBurn404';
  refresh();
  assert.ok(buttons.every(b => !b.disabled));
});
