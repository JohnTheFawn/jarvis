// ==UserScript==
// @name         YouTube Quick Bookmark
// @namespace    local.youtube.quickbookmark
// @version      1.2.1
// @description  Bookmark a single YouTube video in Jarvis with an audio or video profile.
// @match        *://*.youtube.com/*
// @noframes
// @run-at       document-idle
// @grant        GM_xmlhttpRequest
// @grant        unsafeWindow
// @connect      localhost
// @connect      127.0.0.1
// ==/UserScript==

(() => {
    'use strict';
    // If using another hostname, add its @connect entry above.
    const CONFIG = {
        endpoint: 'http://127.0.0.1:3000/api/youtube/bookmark',
        timeout: 10000
    };

    const host = document.createElement('div');
    host.id = 'yt-quick-bookmark-widget';
    if (document.getElementById(host.id)) return;
    const style = document.createElement('style');
    style.textContent = `
        #yt-quick-bookmark-widget {
            all:initial; position:fixed; bottom:15px; left:15px; z-index:2147483647;
            display:flex; align-items:center; gap:6px; padding:10px; box-sizing:border-box;
            border-radius:12px;
            background:rgba(12,14,18,.35); backdrop-filter:blur(8px);
            border:1px solid #ffffff30;
        }
        #yt-quick-bookmark-widget > button {
            all:initial; box-sizing:border-box; text-align:center;
            width:78px; height:30px; border-radius:7px; cursor:pointer;
            background:#20242bd9; color:white; border:1px solid #ffffff42;
            font:600 13px system-ui,sans-serif; transition:background .15s;
        }
        #yt-quick-bookmark-widget > button:enabled:hover { background:#414852 }
        #yt-quick-bookmark-widget > button:focus-visible { outline:2px solid white; outline-offset:2px }
        #yt-quick-bookmark-widget > button:disabled { cursor:default }
        #yt-quick-bookmark-widget > button[data-state="off"] { opacity:.55 }
        #yt-quick-bookmark-widget > button[data-state="ok"] { background:#165c43 }
        #yt-quick-bookmark-widget > button[data-state='exists'] { background:#fbbf24; color:#332000 }
        #yt-quick-bookmark-widget > button[data-state="error"] { background:#912f39 }
    `;
    document.head.append(style);

    const buttons = new Map();
    for (const profile of ['video', 'audio']) {
        const button = document.createElement('button');
        button.type = 'button';
        button.disabled = true;
        button.setAttribute('aria-live', 'polite');
        button.addEventListener('click', () => save(profile));
        buttons.set(profile, button);
        host.append(button);
    }
    document.body.append(host);

    /** @import { DownloadProfile, YouTubeBookmark } from './types' */
    /** @typedef {{videoDetails: Record<string, any>, microformat?: Record<string, any>}} PlayerResponse */
    /** @typedef {Omit<YouTubeBookmark, 'title'> & {title: string|null}} WidgetBookmark */

    /**
     * Extract a supported video ID.
     * @param {URL} url - Current page
     * @returns {string|null|undefined}
     */
    function currentId(url) {
        const path = url.pathname;
        const id = path === '/watch' ? url.searchParams.get('v')
            : path.match(/^\/(?:live|embed|v)\/([^/]+)/)?.[1];
        return /^[\w-]{11}$/.test(id || '') ? id : null;
    }

    /**
     * Read player data safely.
     * @template T
     * @param {() => T} getter - Player lookup
     * @returns {T|null}
     */
    function read(getter) {
        try { return getter(); } catch { return null; }
    }

    // YouTube can retain player data from a previous page.
    // Accept only a response tied to the video in the current URL.
    /**
     * Find player data for the current video.
     * @param {string} id - Video ID
     * @returns {PlayerResponse|null}
     */
    function findResponse(id) {
        const page = unsafeWindow;
        for (const player of page.document.querySelectorAll(
            '#movie_player, .html5-video-player'
        )) {
            const response = read(() => player.getPlayerResponse());
            if (response?.videoDetails?.videoId === id) return response;
        }
        const initial = read(() => page.ytInitialPlayerResponse);
        return initial?.videoDetails?.videoId === id ? initial : null;
    }

    /**
     * Build the widget payload.
     * @param {URL} url - Current page
     * @param {string} id - Video ID
     * @param {PlayerResponse} response - Player data
     * @param {DownloadProfile} profile
     * @returns {WidgetBookmark}
     */
    function bookmark(url, id, response, profile) {
        const video = response.videoDetails;
        const meta = response.microformat?.playerMicroformatRenderer;
        const channelId = video.channelId || meta?.externalChannelId || null;
        const seconds = Number(video.lengthSeconds || meta?.lengthSeconds);
        const thumbnails = Array.from(video.thumbnail?.thumbnails || []);
        thumbnails.sort((a,b) => b.width - a.width);
        return {
            url: 'https://www.youtube.com/watch?v=' + id,
            original_url: url.href,
            video_id: id,
            download_profile: profile,
            title: video.title || meta?.title?.simpleText || null,
            description: video.shortDescription ?? meta?.description?.simpleText ?? null,
            // A date without a timezone cannot identify an upload instant.
            upload_date: /T.*(Z|[+-]\d{2}:\d{2})$/.test(meta?.uploadDate) ? meta.uploadDate : null,
            channel: {
                name: video.author || meta?.ownerChannelName || null,
                id: channelId,
                url: meta?.ownerProfileUrl || (channelId ? 'https://www.youtube.com/channel/' + channelId : null)
            },
            thumbnail: thumbnails[0]?.url || null,
            duration: Number.isFinite(seconds) ? seconds : null,
            tags: video.keywords ? Array.from(video.keywords) : null,
            category: meta?.category || null,
            playlist_id: url.searchParams.get('list') || null,
            bookmarked_at: new Date().toISOString()
        };
    }

    /**
     * Submit a bookmark to Jarvis.
     * @param {WidgetBookmark} payload
     * @returns {Promise<'exists'|'ok'>}
     */
    function send(payload) {
        return new Promise((resolve, reject) => {
            GM_xmlhttpRequest({
                method: 'POST',
                url: CONFIG.endpoint,
                anonymous: true,
                headers: {'Content-Type': 'application/json'},
                data: JSON.stringify(payload),
                timeout: CONFIG.timeout,
                /** Interpret the bookmark response. */
                onload: r => {
                    if (r.status === 409) resolve('exists');
                    else if (r.status >= 200 && r.status < 300) resolve('ok');
                    else {
                        const issue = read(() => JSON.parse(r.responseText).issues[0]);
                        reject(new Error(issue ? issue.path.join('.') + ': ' + issue.message : 'HTTP ' + r.status));
                    }
                },
                /** Report a request timeout. */
                ontimeout: () => reject(new Error('Bookmark request timed out')),
                /** Report connection failure. */
                onerror: () => reject(new Error('Could not reach bookmark service')),
                /** Report cancellation. */
                onabort: () => reject(new Error('Bookmark request cancelled'))
            });
        });
    }

    const labels = {video:'Video', audio:'Audio', busy:'Saving…', ok:'✓ Saved', exists:'✓ Exists', error:'✕ Failed'};
    let activeId, revision = 0, resetTimer;
    /**
     * Update both profile buttons.
     * @param {string} state - Widget state
     * @param {string|null} [hint] - Tooltip
     * @param {DownloadProfile} [selected] - Active button
     */
    function display(state, hint, selected) {
        host.dataset.state = state;
        for (const [profile, button] of buttons) {
            const status = selected && selected !== profile ? 'off' : state;
            button.dataset.state = status;
            button.disabled = state !== 'ready';
            button.textContent = labels[status] || labels[profile];
            button.title = hint || labels[state] || 'Bookmark as ' + profile;
        }
    }
    /** Sync the buttons with YouTube navigation. */
    function refresh() {
        const id = currentId(new URL(location.href));
        if (id !== activeId) {
            activeId = id;
            revision++;
            clearTimeout(resetTimer);
            display('off', 'Waiting for video information');
        }
        if (!id) return display('off', 'Open a video to save it');
        if (['off','ready'].includes(host.dataset.state)) {
            if (findResponse(id)) display('ready');
            else display('off', 'Waiting for video information');
        }
    }


    /**
     * Save the current video and display the outcome.
     * @param {DownloadProfile} profile
     * @returns {Promise<void>}
     */
    async function save(profile) {
        refresh();
        if (host.dataset.state !== 'ready') return;
        const version = revision;
        const url = new URL(location.href);
        display('busy', null, profile);
        try {
            if (!CONFIG.endpoint) {
                throw new Error('Set CONFIG.endpoint in the userscript first');
            }
            const response = findResponse(activeId);
            if (!response) throw new Error('Video information unavailable');
            const state = await send(bookmark(url, activeId, response, profile));
            if (version === revision) display(state, state === 'exists'
                ? 'Already bookmarked. The original profile was kept.'
                : 'Bookmarked as ' + profile, profile);
        } catch (error) {
            console.error('[YouTube Quick Bookmark]', error);
            if (version === revision) display('error', error.message, profile);
        } finally {
            if (version === revision) resetTimer = setTimeout(() => {
                display('off');
                refresh();
            }, 2200);
        }
    }

    for (const event of ['yt-navigate-finish','yt-page-data-updated','popstate']) {
        window.addEventListener(event, refresh);
    }
    refresh();
    // Also catch delayed player initialization.
    setInterval(refresh, 1000);
})();
