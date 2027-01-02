// Vercel Serverless Function: One-Tap Bartender Phone Remote + Live Specials & Bar Takeover Banners
// Zero npm dependencies. Uses Upstash Redis / Vercel KV REST API automatically when
// KV_REST_API_URL+KV_REST_API_TOKEN (or UPSTASH_REDIS_REST_URL+TOKEN) are set,
// and falls back cleanly to warm in-memory room state.

const ROOM_TTL_SEC = 604800; // 7 days
const MAX_QUEUE = 24;
const ALLOWED_CMDS = new Set([
    'mode_ticker', 'mode_trivia', 'mode_bingo_classic', 'mode_bingo_sports',
    'mode_jukebox', 'mode_games', 'arcade_game', 'mode_specials', 'mode_promo',
    'pause_toggle', 'mute_toggle', 'rotate_toggle', 'next_slide', 'prev_slide',
    'celeb', 'bingo_draw', 'juke_skip', 'juke_play', 'juke_vol_up', 'juke_vol_dn',
    'banner_set', 'banner_clear', 'open_settings', 'reload_tv',
    'trivia_reveal', 'trivia_next', 'trivia_pause'
]);

const DEFAULT_SPECIALS = {
    enabled: true,
    hhTitle: 'HAPPY HOUR & DAILY SPECIALS',
    hhHours: 'MON–FRI • 3 PM – 6 PM',
    spotlightTitle: 'HOUSE SPECIAL',
    spotlightSub: '$5 Draft Pints & $12 Domestic Pitchers',
    items: [
        { name: 'Domestic Bottles & Drafts', detail: 'Miller Lite, Coors Light, Bud Light', price: '$3.50' },
        { name: 'House Margaritas & Well Drinks', detail: 'Classic, Mango, or Jalapeño', price: '$5.00' },
        { name: 'Half-Price Wings (10 pc)', detail: 'Buffalo, Garlic Parm, or BBQ', price: '$7.99' },
        { name: 'Loaded Bar Nachos', detail: 'Chili, Jalapeños, Queso & Sour Cream', price: '$8.50' },
        { name: 'Chicago Beef Sliders (3)', detail: 'Sweet or Hot Giardiniera + Au Jus', price: '$9.50' },
        { name: 'Craft Draft Flight', detail: 'Pick any 4 rotating local taps', price: '$10.00' }
    ],
    promoTitle: 'THIS WEEK AT THE BAR',
    promoEvents: [
        { day: 'TUE', title: 'Taco & Trivia Night', time: '7:00 PM', note: '$3 Tacos • $50 Bar Tab Prize' },
        { day: 'WED', title: 'Wing Wednesday + Bar Bingo', time: '7:30 PM', note: '75¢ Wings • Free to Play' },
        { day: 'FRI', title: 'Live Local Band & Jukebox', time: '9:00 PM', note: 'No Cover • Late Night Kitchen' },
        { day: 'SUN', title: 'Chicago Watch Party', time: '12:00 PM', note: 'Sound ON • Bucket Specials' }
    ],
    sponsorName: 'LOCAL CRAFT BREWERY',
    sponsorTag: 'Proud Sponsor of Monkey Bar Game Day — Ask Your Bartender for What’s on Tap!'
};

if (!globalThis.__mbRemoteRooms) globalThis.__mbRemoteRooms = new Map();

function getKvConfig() {
    const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '';
    const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '';
    return (url && token) ? { url: url.replace(/\/$/, ''), token } : null;
}

async function kvFetch(cfg, cmdArr) {
    const res = await fetch(cfg.url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(cmdArr)
    });
    if (!res.ok) throw new Error(`KV HTTP ${res.status}`);
    return res.json();
}

function sanitizeRoom(raw) {
    const s = String(raw || 'MB82').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
    return s || 'MB82';
}

function sanitizePin(raw) {
    const s = String(raw || '').replace(/[^0-9]/g, '').slice(0, 6);
    return s.length >= 4 ? s : '';
}

function cloneDefaultSpecials() {
    return JSON.parse(JSON.stringify(DEFAULT_SPECIALS));
}

function sanitizeSpecials(raw, fallback) {
    const base = fallback ? JSON.parse(JSON.stringify(fallback)) : cloneDefaultSpecials();
    if (!raw || typeof raw !== 'object') return base;
    if (typeof raw.enabled === 'boolean') base.enabled = raw.enabled;
    if (typeof raw.hhTitle === 'string') base.hhTitle = raw.hhTitle.trim().slice(0, 48) || DEFAULT_SPECIALS.hhTitle;
    if (typeof raw.hhHours === 'string') base.hhHours = raw.hhHours.trim().slice(0, 40);
    if (typeof raw.spotlightTitle === 'string') base.spotlightTitle = raw.spotlightTitle.trim().slice(0, 32);
    if (typeof raw.spotlightSub === 'string') base.spotlightSub = raw.spotlightSub.trim().slice(0, 72);
    if (Array.isArray(raw.items)) {
        base.items = raw.items.slice(0, 8).map((it) => ({
            name: String(it?.name || '').trim().slice(0, 42),
            detail: String(it?.detail || '').trim().slice(0, 64),
            price: String(it?.price || '').trim().slice(0, 14)
        })).filter((it) => it.name);
    }
    if (typeof raw.promoTitle === 'string') base.promoTitle = raw.promoTitle.trim().slice(0, 48) || DEFAULT_SPECIALS.promoTitle;
    if (Array.isArray(raw.promoEvents)) {
        base.promoEvents = raw.promoEvents.slice(0, 6).map((ev) => ({
            day: String(ev?.day || '').trim().toUpperCase().slice(0, 8),
            title: String(ev?.title || '').trim().slice(0, 40),
            time: String(ev?.time || '').trim().slice(0, 16),
            note: String(ev?.note || '').trim().slice(0, 56)
        })).filter((ev) => ev.title);
    }
    if (typeof raw.sponsorName === 'string') base.sponsorName = raw.sponsorName.trim().slice(0, 42);
    if (typeof raw.sponsorTag === 'string') base.sponsorTag = raw.sponsorTag.trim().slice(0, 110);
    return base;
}

function emptyRoom(room) {
    return {
        room,
        pin: '1234',
        seq: 0,
        queue: [],
        banner: null,
        specials: cloneDefaultSpecials(),
        specialsUpdatedAt: 0,
        status: {
            activeMode: 'ticker',
            paused: false,
            muted: false,
            rotated: false,
            slideTitle: '',
            buildTag: '',
            zone: 'main',
            lastSeenAt: 0
        }
    };
}

async function loadRoom(code) {
    const cfg = getKvConfig();
    if (cfg) {
        try {
            const j = await kvFetch(cfg, ['GET', `mbremote:${code}`]);
            if (j && typeof j.result === 'string' && j.result) {
                const st = JSON.parse(j.result);
                if (!st.pin) st.pin = '1234';
                if (!Array.isArray(st.queue)) st.queue = [];
                if (!st.specials) st.specials = cloneDefaultSpecials();
                if (!st.status) st.status = emptyRoom(code).status;
                return { state: st, storage: 'redis' };
            }
            return { state: emptyRoom(code), storage: 'redis' };
        } catch (_) {}
    }
    const ex = globalThis.__mbRemoteRooms.get(code);
    if (ex) return { state: ex, storage: 'memory' };
    const fresh = emptyRoom(code);
    globalThis.__mbRemoteRooms.set(code, fresh);
    return { state: fresh, storage: 'memory' };
}

async function saveRoom(code, state) {
    globalThis.__mbRemoteRooms.set(code, state);
    const cfg = getKvConfig();
    if (cfg) {
        try {
            await kvFetch(cfg, ['SET', `mbremote:${code}`, JSON.stringify(state), 'EX', String(ROOM_TTL_SEC)]);
            return 'redis';
        } catch (_) {}
    }
    return 'memory';
}

function activeBanner(state) {
    if (!state.banner) return null;
    if (state.banner.until && Number(state.banner.until) > 0 && Date.now() > Number(state.banner.until)) {
        return null;
    }
    return state.banner;
}

function buildTvPayload(state, storage, afterId = 0) {
    const b = activeBanner(state);
    const pending = (state.queue || []).filter((c) => Number(c.id || 0) > afterId);
    return {
        ok: true,
        storage,
        room: state.room,
        seq: Number(state.seq || 0),
        commands: pending,
        banner: b,
        specials: state.specials,
        specialsUpdatedAt: Number(state.specialsUpdatedAt || 0),
        status: state.status
    };
}

function buildRemotePayload(state, storage) {
    const b = activeBanner(state);
    const online = state.status?.lastSeenAt && (Date.now() - Number(state.status.lastSeenAt)) < 25000;
    return {
        ok: true,
        storage,
        room: state.room,
        seq: Number(state.seq || 0),
        tvOnline: !!online,
        banner: b,
        specials: state.specials,
        specialsUpdatedAt: Number(state.specialsUpdatedAt || 0),
        status: state.status
    };
}

module.exports = async function handler(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Cache-Control', 'no-store');
    if (req.method === 'OPTIONS') { res.status(200).end(); return; }

    try {
        if (req.method === 'GET') {
            const roomCode = sanitizeRoom(req.query?.room);
            const role = String(req.query?.role || 'remote').toLowerCase();
            const afterId = Number(req.query?.afterId || 0) || 0;
            const { state, storage } = await loadRoom(roomCode);
            if (role === 'tv') {
                state.status.lastSeenAt = Date.now();
                await saveRoom(roomCode, state);
                res.status(200).json(buildTvPayload(state, storage, afterId));
                return;
            }
            // Remote client must pass matching PIN
            const pin = String(req.query?.pin || '').trim();
            if (!pin || pin !== String(state.pin || '1234')) {
                res.status(401).json({ ok: false, error: 'Wrong PIN — check TV Settings → Display → Bartender Remote PIN.' });
                return;
            }
            res.status(200).json(buildRemotePayload(state, storage));
            return;
        }

        if (req.method === 'POST') {
            const body = (typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {}));
            const roomCode = sanitizeRoom(body.room);
            const action = String(body.action || '').trim();
            const { state, storage } = await loadRoom(roomCode);

            if (action === 'host_sync') {
                const st = body.status || {};
                state.status = {
                    activeMode: String(st.activeMode || state.status.activeMode || 'ticker').slice(0, 24),
                    paused: typeof st.paused === 'boolean' ? st.paused : !!state.status.paused,
                    muted: typeof st.muted === 'boolean' ? st.muted : !!state.status.muted,
                    rotated: typeof st.rotated === 'boolean' ? st.rotated : !!state.status.rotated,
                    slideTitle: String(st.slideTitle || '').slice(0, 64),
                    buildTag: String(st.buildTag || '').slice(0, 32),
                    zone: String(st.zone || 'main').slice(0, 16),
                    lastSeenAt: Date.now()
                };
                if (body.pin) {
                    const cleanPin = sanitizePin(body.pin);
                    if (cleanPin) state.pin = cleanPin;
                }
                if (body.specials && (!state.specialsUpdatedAt || Number(body.specialsForce))) {
                    state.specials = sanitizeSpecials(body.specials, state.specials);
                    state.specialsUpdatedAt = Date.now();
                }
                const saved = await saveRoom(roomCode, state);
                const afterId = Number(body.afterId || 0) || 0;
                res.status(200).json(buildTvPayload(state, saved, afterId));
                return;
            }

            // All bartender actions require valid PIN
            const pin = String(body.pin || '').trim();
            if (!pin || pin !== String(state.pin || '1234')) {
                res.status(401).json({ ok: false, error: 'Wrong PIN — try again.' });
                return;
            }

            if (action === 'auth') {
                res.status(200).json(buildRemotePayload(state, storage));
                return;
            }

            if (action === 'change_pin') {
                const np = sanitizePin(body.newPin);
                if (!np) { res.status(400).json({ ok: false, error: 'PIN must be 4–6 digits.' }); return; }
                state.pin = np;
                const saved = await saveRoom(roomCode, state);
                res.status(200).json({ ...buildRemotePayload(state, saved), message: 'PIN updated!' });
                return;
            }

            if (action === 'save_specials') {
                state.specials = sanitizeSpecials(body.specials, state.specials);
                state.specialsUpdatedAt = Date.now();
                state.seq = Number(state.seq || 0) + 1;
                state.queue = [...(state.queue || []), { id: state.seq, cmd: 'sync_specials', payload: { show: !!body.showNow }, at: Date.now() }].slice(-MAX_QUEUE);
                const saved = await saveRoom(roomCode, state);
                res.status(200).json({ ...buildRemotePayload(state, saved), message: 'Specials pushed to TV!' });
                return;
            }

            if (action === 'cmd') {
                const cmd = String(body.cmd || '').trim();
                if (!ALLOWED_CMDS.has(cmd)) {
                    res.status(400).json({ ok: false, error: `Unknown command: ${cmd}` });
                    return;
                }
                const payload = (body.payload && typeof body.payload === 'object') ? body.payload : {};
                if (cmd === 'banner_set') {
                    const kind = ['last_call', 'kitchen', 'happy_hour', 'custom'].includes(payload.kind) ? payload.kind : 'custom';
                    const mins = Number(payload.durationMin || 0);
                    state.banner = {
                        kind,
                        title: String(payload.title || (kind === 'last_call' ? 'LAST CALL!' : kind === 'kitchen' ? 'KITCHEN CLOSING SOON' : kind === 'happy_hour' ? 'HAPPY HOUR!' : 'ANNOUNCEMENT')).trim().slice(0, 48),
                        subtitle: String(payload.subtitle || '').trim().slice(0, 96),
                        note: String(payload.note || '').trim().slice(0, 72),
                        at: Date.now(),
                        until: mins > 0 ? Date.now() + Math.min(240, mins) * 60000 : 0
                    };
                } else if (cmd === 'banner_clear') {
                    state.banner = null;
                }
                state.seq = Number(state.seq || 0) + 1;
                state.queue = [...(state.queue || []), { id: state.seq, cmd, payload, at: Date.now() }].slice(-MAX_QUEUE);
                const saved = await saveRoom(roomCode, state);
                res.status(200).json({ ...buildRemotePayload(state, saved), cmdSent: cmd });
                return;
            }

            res.status(400).json({ ok: false, error: 'Invalid action' });
            return;
        }

        res.status(405).json({ ok: false, error: 'Method not allowed' });
    } catch (err) {
        res.status(500).json({ ok: false, error: String(err?.message || err) });
    }
};
