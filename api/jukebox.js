// Vercel Serverless Function: MONKEY BAR TouchTunes-style Spotify Jukebox
// Uses Spotify Web API (Feb 2026 endpoints: /me/playlists, /playlists/{id}/items, /me/player/queue,
// /me/player/currently-playing, /search with limit<=10).
// Zero npm dependencies. Requires env vars for full Spotify playback & playlist sync:
//   SPOTIFY_CLIENT_ID, SPOTIFY_CLIENT_SECRET, SPOTIFY_REFRESH_TOKEN
// Optional: SPOTIFY_PLAYLIST_ID, SPOTIFY_DEVICE_ID
// Falls back cleanly to free iTunes Search metadata + in-memory/KV queue when Spotify isn't connected yet.

const ROOM_TTL_SEC = 86400;
const ALLOWED_HOLIDAYS = ['', 'xmas', 'tgiv', 'nye', 'stpat', 'halloween', 'july4', 'patriotic', 'sb', 'worldseries', 'nbafinals', 'stanleycup', 'marchmadness', 'opening'];
const SPOTIFY_SCOPES = [
    'playlist-modify-public',
    'playlist-modify-private',
    'user-read-playback-state',
    'user-read-currently-playing',
    'user-modify-playback-state'
].join(' ');

function getKvConfig() {
    const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '';
    const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '';
    return (url && token) ? { url: url.replace(/\/+$/, ''), token } : null;
}
function getSpotifyEnv() {
    const clientId = String(process.env.SPOTIFY_CLIENT_ID || '').trim();
    const clientSecret = String(process.env.SPOTIFY_CLIENT_SECRET || '').trim();
    const refreshToken = String(process.env.SPOTIFY_REFRESH_TOKEN || '').trim();
    return {
        clientId, clientSecret, refreshToken,
        playlistId: String(process.env.SPOTIFY_PLAYLIST_ID || '').trim(),
        deviceId: String(process.env.SPOTIFY_DEVICE_ID || '').trim(),
        configured: !!(clientId && clientSecret && refreshToken),
        hasAppCreds: !!(clientId && clientSecret)
    };
}

if (!globalThis.__mbJukeRooms) globalThis.__mbJukeRooms = new Map();
if (!globalThis.__mbSpotifyTok) globalThis.__mbSpotifyTok = { token: '', exp: 0 };

function sanitizeRoom(raw) { return String(raw || 'MB82').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) || 'MB82'; }
function sanitizePid(raw) { return String(raw || '').replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, 48); }
function sanitizeName(raw) { return String(raw || '').replace(/[^\w\s\-'&.!]/g, '').replace(/\s+/g, ' ').trim().slice(0, 14) || 'GUEST'; }
function sanitizeHol(raw) { const s = String(raw || '').toLowerCase().trim(); return s === 'finalfour' ? 'marchmadness' : (ALLOWED_HOLIDAYS.includes(s) ? s : ''); }

function sanitizeNote(raw) { return String(raw || '').replace(/[^\w\s\-'&.!?,#()]/g, '').replace(/\s+/g, ' ').trim().slice(0, 48); }
const COOLDOWN_MS = 45 * 60 * 1000;
const VETO_THRESHOLD = 5;
const VIBE_PRESETS = [
    { id: 'rock', label: 'Classic Rock', icon: '🎸', queries: ['Back in Black AC/DC', "Don't Stop Believin' Journey", 'Sweet Home Alabama Lynyrd Skynyrd'] },
    { id: '90s', label: '90s Hits', icon: '📼', queries: ['Wonderwall Oasis', 'Closing Time Semisonic', 'Smells Like Teen Spirit Nirvana'] },
    { id: 'country', label: 'Country', icon: '🤠', queries: ['Friends in Low Places Garth Brooks', 'Wagon Wheel Darius Rucker', 'Tennessee Whiskey Chris Stapleton'] },
    { id: 'party', label: 'Party Bar', icon: '🎉', queries: ['Mr. Brightside The Killers', 'Uptown Funk Mark Ronson Bruno Mars', 'Sweet Caroline Neil Diamond'] },
    { id: 'hiphop', label: 'Hip-Hop', icon: '🎤', queries: ['In Da Club 50 Cent', 'Jump Around House of Pain', 'Yeah! Usher Lil Jon'] },
    { id: 'chicago', label: 'Chicago Classics', icon: '🐻', queries: ['Sweet Home Chicago Blues Brothers', 'My Kind of Town Frank Sinatra', 'Go Cubs Go Steve Goodman'] }
];

function emptyRoom(code) {
    return {
        room: code,
        updatedAt: Date.now(),
        holidayTheme: '',
        autoQueue: true,         // true = push directly to Spotify; false = bartender approves first
        blockExplicit: false,
        maxPerGuest: 2,          // 0 = unlimited
        volumePct: 75,
        vetoThreshold: VETO_THRESHOLD,
        playlistId: process.env.SPOTIFY_PLAYLIST_ID || '',
        playlistName: `MONKEY BAR — Queue (${code})`,
        playlistUrl: '',
        nowPlaying: null,        // { id, uri, title, artist, album, artwork, durationMs, progressMs, isPlaying, reqBy, reqAva, note, vetoVotes }
        queue: [],               // [{ id, uri, title, artist, album, artwork, durationMs, explicit, reqPid, reqBy, reqAva, note, pinnedTop, votes: [pid], status: 'queued'|'pending'|'synced', addedAt }]
        history: []              // last 20 played/synced tracks
    };
}

async function kvFetch(cfg, args) {
    const r = await fetch(cfg.url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(args)
    });
    if (!r.ok) throw new Error(`KV HTTP ${r.status}`);
    return r.json();
}
async function loadRoom(code) {
    const cfg = getKvConfig();
    if (cfg) {
        try {
            const j = await kvFetch(cfg, ['GET', `mbjuke:${code}`]);
            if (j && typeof j.result === 'string' && j.result) return { state: JSON.parse(j.result), storage: 'redis' };
            return { state: emptyRoom(code), storage: 'redis' };
        } catch (_) {}
    }
    return { state: globalThis.__mbJukeRooms.get(code) || emptyRoom(code), storage: 'memory' };
}
async function saveRoom(code, state) {
    state.updatedAt = Date.now();
    globalThis.__mbJukeRooms.set(code, state);
    const cfg = getKvConfig();
    if (cfg) {
        try {
            await kvFetch(cfg, ['SET', `mbjuke:${code}`, JSON.stringify(state), 'EX', ROOM_TTL_SEC]);
            return 'redis';
        } catch (_) {}
    }
    return 'memory';
}

async function getSpotifyToken() {
    const env = getSpotifyEnv();
    if (!env.configured) return null;
    if (globalThis.__mbSpotifyTok.token && Date.now() < globalThis.__mbSpotifyTok.exp - 30000) {
        return globalThis.__mbSpotifyTok.token;
    }
    const basic = Buffer.from(`${env.clientId}:${env.clientSecret}`).toString('base64');
    const body = new URLSearchParams({ grant_type: 'refresh_token', refresh_token: env.refreshToken });
    const resp = await fetch('https://accounts.spotify.com/api/token', {
        method: 'POST',
        headers: { Authorization: `Basic ${basic}`, 'Content-Type': 'application/x-www-form-urlencoded' },
        body
    });
    if (!resp.ok) throw new Error(`Spotify token HTTP ${resp.status}`);
    const data = await resp.json();
    globalThis.__mbSpotifyTok = { token: data.access_token, exp: Date.now() + (Number(data.expires_in) || 3600) * 1000 };
    return data.access_token;
}

async function spFetch(path, opts = {}) {
    const tok = await getSpotifyToken();
    if (!tok) return null;
    const resp = await fetch(`https://api.spotify.com/v1${path}`, {
        ...opts,
        headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json', ...(opts.headers || {}) }
    });
    if (resp.status === 204) return { ok: true, status: 204 };
    const text = await resp.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch (_) {}
    if (!resp.ok) throw new Error(json?.error?.message || `Spotify HTTP ${resp.status}`);
    return json;
}

async function ensurePlaylist(state) {
    if (state.playlistId) return state.playlistId;
    const env = getSpotifyEnv();
    if (!env.configured) return '';
    if (env.playlistId) { state.playlistId = env.playlistId; return env.playlistId; }
    const created = await spFetch('/me/playlists', {
        method: 'POST',
        body: JSON.stringify({
            name: state.playlistName || `MONKEY BAR — Queue`,
            description: 'Live guest requests from MONKEY BAR Sports Ticker Jukebox',
            public: false
        })
    });
    if (created && created.id) {
        state.playlistId = created.id;
        state.playlistUrl = created.external_urls?.spotify || `https://open.spotify.com/playlist/${created.id}`;
    }
    return state.playlistId;
}

async function pushTrackToSpotify(state, item) {
    const env = getSpotifyEnv();
    if (!env.configured || !item.uri || !item.uri.startsWith('spotify:track:')) return { queued: false, playlistAdded: false };
    let queued = false, playlistAdded = false;
    try {
        const plId = await ensurePlaylist(state);
        if (plId) {
            await spFetch(`/playlists/${encodeURIComponent(plId)}/items`, {
                method: 'POST',
                body: JSON.stringify({ uris: [item.uri] })
            });
            playlistAdded = true;
        }
    } catch (_) {}
    try {
        const devQ = env.deviceId ? `&device_id=${encodeURIComponent(env.deviceId)}` : '';
        await spFetch(`/me/player/queue?uri=${encodeURIComponent(item.uri)}${devQ}`, { method: 'POST' });
        queued = true;
    } catch (_) {}
    return { queued, playlistAdded };
}

async function refreshNowPlaying(state) {
    const env = getSpotifyEnv();
    if (!env.configured) return;
    try {
        const cp = await spFetch('/me/player/currently-playing');
        if (!cp || cp.status === 204 || !cp.item) return;
        const tr = cp.item;
        const hitQ = (state.queue || []).find((q) => q.uri && q.uri === tr.uri);
        if (hitQ) {
            state.queue = state.queue.filter((q) => q.id !== hitQ.id);
            state.history = [{ ...hitQ, playedAt: Date.now() }, ...(state.history || [])].slice(0, 20);
        }
        const sameTrack = state.nowPlaying && state.nowPlaying.uri === tr.uri;
        state.nowPlaying = {
            id: tr.id, uri: tr.uri, title: tr.name,
            artist: (tr.artists || []).map((a) => a.name).join(', '),
            album: tr.album?.name || '',
            artwork: tr.album?.images?.[0]?.url || '',
            durationMs: Number(tr.duration_ms || 0),
            progressMs: Number(cp.progress_ms || 0),
            isPlaying: !!cp.is_playing,
            reqBy: hitQ ? hitQ.reqBy : (sameTrack ? state.nowPlaying.reqBy : ''),
            reqAva: hitQ ? hitQ.reqAva : (sameTrack ? state.nowPlaying.reqAva : ''),
            note: hitQ ? (hitQ.note || '') : (sameTrack ? (state.nowPlaying.note || '') : ''),
            vetoVotes: sameTrack && Array.isArray(state.nowPlaying.vetoVotes) ? state.nowPlaying.vetoVotes : []
        };
    } catch (_) {}
}

async function searchTracks(query, blockExplicit) {
    const q = String(query || '').trim().slice(0, 80);
    if (!q) return { source: 'none', tracks: [] };
    const env = getSpotifyEnv();
    if (env.configured) {
        try {
            const data = await spFetch(`/search?q=${encodeURIComponent(q)}&type=track&limit=10`);
            let items = (data?.tracks?.items || []).map((t) => ({
                id: t.id, uri: t.uri, title: t.name,
                artist: (t.artists || []).map((a) => a.name).join(', '),
                album: t.album?.name || '',
                artwork: t.album?.images?.[0]?.url || '',
                durationMs: Number(t.duration_ms || 0),
                explicit: !!t.explicit,
                previewUrl: ''
            }));
            if (blockExplicit) items = items.filter((x) => !x.explicit);
            return { source: 'spotify', tracks: items };
        } catch (_) {}
    }
    // Fallback: free iTunes Search API so the UI & queue work before Spotify keys are connected
    try {
        const r = await fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(q)}&entity=song&limit=10`);
        const j = await r.json();
        let items = (j.results || []).map((t) => ({
            id: `it_${t.trackId}`,
            uri: '',
            title: t.trackName || '',
            artist: t.artistName || '',
            album: t.collectionName || '',
            artwork: String(t.artworkUrl100 || '').replace('100x100bb', '600x600bb'),
            durationMs: Number(t.trackTimeMillis || 0),
            explicit: t.trackExplicitness === 'explicit',
            previewUrl: t.previewUrl || ''
        })).filter((x) => x.title);
        if (blockExplicit) items = items.filter((x) => !x.explicit);
        return { source: 'itunes_preview', tracks: items };
    } catch (_) {
        return { source: 'error', tracks: [] };
    }
}

function sortQueue(q) {
    return (q || []).slice().sort((a, b) => {
        if (a.status === 'pending' && b.status !== 'pending') return 1;
        if (b.status === 'pending' && a.status !== 'pending') return -1;
        const pa = Number(a.pinnedTop || 0), pb = Number(b.pinnedTop || 0);
        if (pa !== pb) return pb - pa;
        return (b.votes?.length || 0) - (a.votes?.length || 0) || (a.addedAt || 0) - (b.addedAt || 0);
    });
}

function computeTopDj(state) {
    const map = new Map();
    const bump = (item) => {
        if (!item || !item.reqBy || item.reqBy === 'AUTO DJ') return;
        const key = String(item.reqBy).toUpperCase();
        const cur = map.get(key) || { name: item.reqBy, avatar: item.reqAva || '🎵', count: 0, votes: 0 };
        cur.count += 1;
        cur.votes += Array.isArray(item.votes) ? item.votes.length : Number(item.voteCount || 0);
        map.set(key, cur);
    };
    (state.history || []).forEach(bump);
    (state.queue || []).forEach(bump);
    if (state.nowPlaying && state.nowPlaying.reqBy) bump(state.nowPlaying);
    const list = Array.from(map.values()).sort((a, b) => b.count - a.count || b.votes - a.votes);
    return list[0] || null;
}

function buildPayload(state, storage, pid = '') {
    const env = getSpotifyEnv();
    const qSorted = sortQueue(state.queue).map(({ reqPid, votes, ...rest }) => ({
        ...rest,
        voteCount: Array.isArray(votes) ? votes.length : 0,
        votedByMe: !!(pid && Array.isArray(votes) && votes.includes(pid)),
        isMine: !!(pid && reqPid === pid)
    }));
    const myCount = pid ? (state.queue || []).filter((x) => x.reqPid === pid).length : 0;
    const npRaw = state.nowPlaying;
    let npPub = null;
    if (npRaw) {
        const { reqPid, votes, vetoVotes, ...rest } = npRaw;
        const vv = Array.isArray(vetoVotes) ? vetoVotes : [];
        npPub = {
            ...rest,
            note: rest.note || '',
            vetoCount: vv.length,
            vetoedByMe: !!(pid && vv.includes(pid))
        };
    }
    return {
        ok: true,
        room: state.room,
        storage,
        serverNow: Date.now(),
        spotifyConnected: env.configured,
        spotifyHasAppCreds: env.hasAppCreds,
        holidayTheme: sanitizeHol(state.holidayTheme),
        autoQueue: state.autoQueue !== false,
        blockExplicit: !!state.blockExplicit,
        maxPerGuest: Number.isFinite(Number(state.maxPerGuest)) ? Number(state.maxPerGuest) : 2,
        volumePct: Number.isFinite(Number(state.volumePct)) ? Math.max(0, Math.min(100, Number(state.volumePct))) : 75,
        vetoThreshold: Number(state.vetoThreshold || VETO_THRESHOLD),
        topDj: computeTopDj(state),
        vibePresets: VIBE_PRESETS.map(({ id, label, icon }) => ({ id, label, icon })),
        playlistId: state.playlistId || '',
        playlistName: state.playlistName || '',
        playlistUrl: state.playlistUrl || (state.playlistId ? `https://open.spotify.com/playlist/${state.playlistId}` : ''),
        nowPlaying: npPub,
        queue: qSorted,
        history: (state.history || []).slice(0, 10).map(({ reqPid, votes, vetoVotes, ...r }) => r),
        myActiveCount: myCount
    };
}

async function readBody(req) {
    if (req.body && typeof req.body === 'object') return req.body;
    if (typeof req.body === 'string' && req.body.trim()) { try { return JSON.parse(req.body); } catch { return {}; } }
    return new Promise((resolve) => {
        let d = '';
        req.on('data', (c) => { d += c; if (d.length > 65536) { req.destroy(); resolve({}); } });
        req.on('end', () => { try { resolve(d ? JSON.parse(d) : {}); } catch { resolve({}); } });
        req.on('error', () => resolve({}));
    });
}

module.exports = async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    if (req.method === 'OPTIONS') { res.status(204).end(); return; }

    try {
        if (req.method === 'GET') {
            const q = req.query || {};
            // One-time Spotify OAuth helper: ?action=auth_url (JSON), ?action=connect (302 redirect), or ?code=...
            if (q.action === 'auth_url' || q.action === 'connect') {
                const env = getSpotifyEnv();
                if (!env.hasAppCreds) {
                    if (q.action === 'connect') { res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.status(400).send('<h3>Missing env vars</h3><p>Set SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET in Vercel and redeploy first.</p>'); return; }
                    res.status(400).json({ ok: false, error: 'Set SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET in Vercel first.' }); return;
                }
                const host = req.headers?.host || 'monkey-bar-sports-ticker.vercel.app';
                const redirectUri = `https://${host}/api/jukebox`;
                const authUrl = `https://accounts.spotify.com/authorize?response_type=code&client_id=${encodeURIComponent(env.clientId)}&scope=${encodeURIComponent(SPOTIFY_SCOPES)}&redirect_uri=${encodeURIComponent(redirectUri)}`;
                if (q.action === 'connect') { res.setHeader('Location', authUrl); res.status(302).end(); return; }
                res.status(200).json({ ok: true, redirectUri, authUrl });
                return;
            }
            if (q.code) {
                const env = getSpotifyEnv();
                if (!env.hasAppCreds) { res.status(400).send('Missing SPOTIFY_CLIENT_ID / SPOTIFY_CLIENT_SECRET env vars.'); return; }
                const host = req.headers?.host || 'monkey-bar-sports-ticker.vercel.app';
                const redirectUri = `https://${host}/api/jukebox`;
                const basic = Buffer.from(`${env.clientId}:${env.clientSecret}`).toString('base64');
                const body = new URLSearchParams({ grant_type: 'authorization_code', code: String(q.code), redirect_uri: redirectUri });
                const tr = await fetch('https://accounts.spotify.com/api/token', {
                    method: 'POST',
                    headers: { Authorization: `Basic ${basic}`, 'Content-Type': 'application/x-www-form-urlencoded' },
                    body
                });
                const tj = await tr.json();
                res.setHeader('Content-Type', 'text/html; charset=utf-8');
                if (!tj.refresh_token) { res.status(400).send(`<h3>Spotify OAuth error</h3><pre>${JSON.stringify(tj, null, 2)}</pre>`); return; }
                const tokEsc = String(tj.refresh_token).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
                res.status(200).send(`<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;background:#070d18;color:#fff;font-family:sans-serif;"><div style="max-width:640px;margin:28px auto;padding:22px;background:#0f172a;border:1px solid #1e293b;border-radius:14px;"><h2 style="margin-top:0;">✅ Spotify Connected!</h2><p>Tap <b>Copy Token</b>, then add it in Vercel → Environment Variables as <b>SPOTIFY_REFRESH_TOKEN</b> (Production) and redeploy.</p><textarea id="rt" readonly style="width:100%;box-sizing:border-box;height:110px;padding:10px;font-family:monospace;border-radius:8px;background:#020617;color:#e2e8f0;border:1px solid #334155;">${tokEsc}</textarea><button id="cp" onclick="(function(){var el=document.getElementById('rt');el.select();el.setSelectionRange(0,99999);var done=function(){var b=document.getElementById('cp');b.textContent='✅ Copied!';b.style.background='#16a34a';};if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(el.value).then(done).catch(function(){document.execCommand('copy');done();});}else{document.execCommand('copy');done();}})()" style="margin-top:12px;width:100%;padding:14px;font-size:16px;font-weight:700;border:0;border-radius:10px;background:#22c55e;color:#052e16;cursor:pointer;">Copy Token</button><p style="color:#94a3b8;font-size:13px;margin-bottom:0;">Keep this secret. Do not share or paste it in chat.</p></div></body></html>`);
                return;
            }

            const room = sanitizeRoom(q.room);
            const pid = sanitizePid(q.playerId);
            const { state, storage } = await loadRoom(room);
            if (q.action === 'search') {
                const out = await searchTracks(q.q, state.blockExplicit);
                res.status(200).json({ ok: true, ...out });
                return;
            }
            if (q.pollNowPlaying !== '0') await refreshNowPlaying(state);
            res.status(200).json(buildPayload(state, storage, pid));
            return;
        }

        if (req.method === 'POST') {
            const body = await readBody(req);
            const action = String(body.action || '').toLowerCase();
            const room = sanitizeRoom(body.room);
            const pid = sanitizePid(body.playerId);
            const { state } = await loadRoom(room);

            const advanceTrack = async () => {
                if (getSpotifyEnv().configured) {
                    try { await spFetch('/me/player/next', { method: 'POST' }); } catch (_) {}
                    await refreshNowPlaying(state);
                } else {
                    const sorted = sortQueue(state.queue);
                    if (state.nowPlaying) state.history = [{ ...state.nowPlaying, playedAt: Date.now() }, ...(state.history || [])].slice(0, 20);
                    const next = sorted.find((x) => x.status !== 'pending');
                    if (next) {
                        state.queue = state.queue.filter((x) => x.id !== next.id);
                        state.nowPlaying = { ...next, progressMs: 0, isPlaying: true, vetoVotes: [] };
                    } else state.nowPlaying = null;
                }
            };

            if (action === 'host_sync') {
                if (typeof body.holidayTheme === 'string') state.holidayTheme = sanitizeHol(body.holidayTheme);
                if (typeof body.autoQueue === 'boolean') state.autoQueue = body.autoQueue;
                if (typeof body.blockExplicit === 'boolean') state.blockExplicit = body.blockExplicit;
                if (Number.isFinite(Number(body.maxPerGuest))) state.maxPerGuest = Math.max(0, Math.min(20, Number(body.maxPerGuest)));
                if (Number.isFinite(Number(body.vetoThreshold))) state.vetoThreshold = Math.max(2, Math.min(20, Number(body.vetoThreshold)));
                if (body.playlistName) state.playlistName = String(body.playlistName).slice(0, 60);
                await refreshNowPlaying(state);
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPayload(state, storage, ''));
                return;
            }

            if (action === 'request') {
                const tr = body.track;
                if (!tr || !tr.title) { res.status(400).json({ ok: false, error: 'Missing track' }); return; }
                const tLow = String(tr.title).toLowerCase();
                const aLow = String(tr.artist || '').toLowerCase();
                if (state.blockExplicit && tr.explicit) { res.status(200).json({ ...buildPayload(state, 'memory', pid), ok: false, code: 'explicit', error: 'Explicit songs are blocked by the house.' }); return; }
                const dup = (state.queue || []).find((x) => (tr.uri && x.uri === tr.uri) || x.id === tr.id || (x.title.toLowerCase() === tLow && x.artist.toLowerCase() === aLow));
                if (dup) {
                    if (pid && !dup.votes.includes(pid)) dup.votes.push(pid);
                    const storage = await saveRoom(room, state);
                    res.status(200).json({ ...buildPayload(state, storage, pid), code: 'duplicate', message: 'Already in queue — added your upvote!' });
                    return;
                }
                if (!body.override) {
                    const npMatch = state.nowPlaying && ((tr.uri && state.nowPlaying.uri === tr.uri) || (String(state.nowPlaying.title || '').toLowerCase() === tLow && String(state.nowPlaying.artist || '').toLowerCase() === aLow));
                    if (npMatch) {
                        res.status(200).json({ ...buildPayload(state, 'memory', pid), ok: false, code: 'playing', error: 'That song is playing right now!' });
                        return;
                    }
                    const nowTs = Date.now();
                    const recent = (state.history || []).find((x) => (nowTs - Number(x.playedAt || 0)) < COOLDOWN_MS && ((tr.uri && x.uri === tr.uri) || (String(x.title || '').toLowerCase() === tLow && String(x.artist || '').toLowerCase() === aLow)));
                    if (recent) {
                        const minsAgo = Math.max(1, Math.round((nowTs - Number(recent.playedAt || 0)) / 60000));
                        const waitMin = Math.max(1, 45 - minsAgo);
                        res.status(200).json({ ...buildPayload(state, 'memory', pid), ok: false, code: 'cooldown', error: `Recently played ${minsAgo}m ago — cooldown ${waitMin}m left.` });
                        return;
                    }
                }
                const maxP = Number(state.maxPerGuest);
                if (pid && maxP > 0 && state.queue.filter((x) => x.reqPid === pid).length >= maxP) {
                    res.status(200).json({ ...buildPayload(state, 'memory', pid), ok: false, code: 'limit', error: `Limit ${maxP} active requests per guest.` });
                    return;
                }
                const item = {
                    id: String(tr.id || `q_${Date.now()}`).slice(0, 64),
                    uri: String(tr.uri || '').slice(0, 96),
                    title: String(tr.title).slice(0, 80),
                    artist: String(tr.artist || '').slice(0, 80),
                    album: String(tr.album || '').slice(0, 80),
                    artwork: String(tr.artwork || '').slice(0, 300),
                    durationMs: Number(tr.durationMs || 0),
                    explicit: !!tr.explicit,
                    reqPid: pid,
                    reqBy: sanitizeName(body.name),
                    reqAva: String(body.avatar || '🎵').slice(0, 4),
                    note: sanitizeNote(body.note),
                    pinnedTop: 0,
                    votes: pid ? [pid] : [],
                    status: state.autoQueue !== false ? 'queued' : 'pending',
                    addedAt: Date.now()
                };
                if (state.autoQueue !== false && item.uri) {
                    const pushed = await pushTrackToSpotify(state, item);
                    if (pushed.queued || pushed.playlistAdded) item.status = 'synced';
                }
                state.queue.push(item);
                if (!state.nowPlaying && !getSpotifyEnv().configured) {
                    state.nowPlaying = { ...item, progressMs: 0, isPlaying: true, vetoVotes: [] };
                }
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPayload(state, storage, pid));
                return;
            }

            if (action === 'upvote') {
                const tid = String(body.id || '');
                const it = (state.queue || []).find((x) => x.id === tid);
                if (it && pid) {
                    if (!Array.isArray(it.votes)) it.votes = [];
                    const i = it.votes.indexOf(pid);
                    if (i >= 0) it.votes.splice(i, 1); else it.votes.push(pid);
                }
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPayload(state, storage, pid));
                return;
            }

            if (action === 'veto') {
                let skipped = false;
                let msg = '';
                if (state.nowPlaying && pid) {
                    if (!Array.isArray(state.nowPlaying.vetoVotes)) state.nowPlaying.vetoVotes = [];
                    const i = state.nowPlaying.vetoVotes.indexOf(pid);
                    if (i >= 0) {
                        state.nowPlaying.vetoVotes.splice(i, 1);
                        msg = 'Skip vote removed.';
                    } else {
                        state.nowPlaying.vetoVotes.push(pid);
                        const thr = Number(state.vetoThreshold || VETO_THRESHOLD);
                        if (state.nowPlaying.vetoVotes.length >= thr) {
                            await advanceTrack();
                            skipped = true;
                            msg = 'Crowd voted to skip!';
                        } else {
                            msg = `Skip vote ${state.nowPlaying.vetoVotes.length}/${thr}`;
                        }
                    }
                }
                const storage = await saveRoom(room, state);
                res.status(200).json({ ...buildPayload(state, storage, pid), skipped, message: msg });
                return;
            }

            if (action === 'approve') {
                const tid = String(body.id || '');
                const it = (state.queue || []).find((x) => x.id === tid);
                if (it) {
                    it.status = 'queued';
                    const pushed = await pushTrackToSpotify(state, it);
                    if (pushed.queued || pushed.playlistAdded) it.status = 'synced';
                }
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPayload(state, storage, ''));
                return;
            }

            if (action === 'move_top') {
                const tid = String(body.id || '');
                const it = (state.queue || []).find((x) => x.id === tid);
                if (it) {
                    it.pinnedTop = Date.now();
                    if (it.status === 'pending') it.status = 'queued';
                }
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPayload(state, storage, ''));
                return;
            }

            if (action === 'remove') {
                const tid = String(body.id || '');
                state.queue = (state.queue || []).filter((x) => x.id !== tid);
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPayload(state, storage, ''));
                return;
            }

            if (action === 'skip') {
                await advanceTrack();
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPayload(state, storage, ''));
                return;
            }

            if (action === 'volume') {
                const cur = Number.isFinite(Number(state.volumePct)) ? Number(state.volumePct) : 75;
                const nextVol = Number.isFinite(Number(body.volumePct))
                    ? Math.round(Number(body.volumePct))
                    : Math.round(cur + Number(body.delta || 0));
                const clamped = Math.max(0, Math.min(100, nextVol));
                state.volumePct = clamped;
                if (getSpotifyEnv().configured) {
                    try { await spFetch(`/me/player/volume?volume_percent=${clamped}`, { method: 'PUT' }); } catch (_) {}
                }
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPayload(state, storage, ''));
                return;
            }

            if (action === 'seed_vibe') {
                const preset = VIBE_PRESETS.find((v) => v.id === String(body.vibeId || '').toLowerCase());
                if (!preset) { res.status(400).json({ ok: false, error: 'Unknown vibe preset' }); return; }
                let added = 0;
                for (const qry of preset.queries) {
                    const out = await searchTracks(qry, state.blockExplicit);
                    const tr = (out.tracks || [])[0];
                    if (!tr) continue;
                    const exists = (state.queue || []).some((x) => (tr.uri && x.uri === tr.uri) || x.title.toLowerCase() === tr.title.toLowerCase());
                    if (exists) continue;
                    const item = {
                        id: String(tr.id || `v_${Date.now()}_${added}`).slice(0, 64),
                        uri: String(tr.uri || '').slice(0, 96),
                        title: String(tr.title).slice(0, 80),
                        artist: String(tr.artist || '').slice(0, 80),
                        album: String(tr.album || '').slice(0, 80),
                        artwork: String(tr.artwork || '').slice(0, 300),
                        durationMs: Number(tr.durationMs || 0),
                        explicit: !!tr.explicit,
                        reqPid: '',
                        reqBy: 'AUTO DJ',
                        reqAva: preset.icon,
                        note: `${preset.label} Vibe`,
                        pinnedTop: 0,
                        votes: [],
                        status: 'queued',
                        addedAt: Date.now() + added
                    };
                    if (state.autoQueue !== false && item.uri) {
                        const pushed = await pushTrackToSpotify(state, item);
                        if (pushed.queued || pushed.playlistAdded) item.status = 'synced';
                    }
                    state.queue.push(item);
                    added++;
                }
                if (!state.nowPlaying && !getSpotifyEnv().configured && state.queue.length) {
                    const first = state.queue.shift();
                    state.nowPlaying = { ...first, progressMs: 0, isPlaying: true, vetoVotes: [] };
                }
                const storage = await saveRoom(room, state);
                res.status(200).json({ ...buildPayload(state, storage, pid), message: `Queued ${added} ${preset.label} track${added === 1 ? '' : 's'}!` });
                return;
            }

            if (action === 'toggle_play') {
                if (getSpotifyEnv().configured) {
                    const playNow = !(state.nowPlaying && state.nowPlaying.isPlaying);
                    try { await spFetch(playNow ? '/me/player/play' : '/me/player/pause', { method: 'PUT' }); } catch (_) {}
                    if (state.nowPlaying) state.nowPlaying.isPlaying = playNow;
                } else if (state.nowPlaying) {
                    state.nowPlaying.isPlaying = !state.nowPlaying.isPlaying;
                }
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPayload(state, storage, ''));
                return;
            }

            if (action === 'clear_queue') {
                state.queue = [];
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPayload(state, storage, ''));
                return;
            }

            res.status(400).json({ ok: false, error: 'Unknown action' });
            return;
        }

        res.status(405).json({ ok: false, error: 'Method not allowed' });
    } catch (err) {
        res.status(500).json({ ok: false, error: String(err && err.message ? err.message : err) });
    }
};
