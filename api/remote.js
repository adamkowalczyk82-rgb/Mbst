// Vercel Serverless Function: Bartender Phone Remote + Multi-TV Zone Sync (Fire Stick & Google TV)
// + Live Specials/Events/Sponsor Config + "Game Audio On" Indicator Badge + Takeover Banners
// Zero npm dependencies. Uses Upstash Redis / Vercel KV REST API automatically when configured,
// and falls back cleanly to warm in-memory room state.

const ROOM_TTL_SEC = 604800; // 7 days
const MAX_QUEUE = 24;
const ALLOWED_ZONES = ['main', 'patio', 'games', 'bar2'];
const ALLOWED_TARGETS = new Set(['all', ...ALLOWED_ZONES]);
const ALLOWED_CMDS = new Set([
    'mode_ticker', 'mode_trivia', 'mode_bingo_classic', 'mode_bingo_sports',
    'mode_jukebox', 'mode_games', 'arcade_game', 'mode_specials', 'mode_promo', 'mode_loyalty',
    'pause_toggle', 'mute_toggle', 'rotate_toggle', 'next_slide', 'prev_slide',
    'celeb', 'bingo_draw', 'juke_skip', 'juke_play', 'juke_vol_up', 'juke_vol_dn',
    'banner_set', 'banner_clear', 'open_settings', 'reload_tv', 'sync_specials',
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
function sanitizeZone(raw) {
    const z = String(raw || 'main').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 12);
    return ALLOWED_ZONES.includes(z) ? z : 'main';
}
function sanitizeTarget(raw) {
    const t = String(raw || 'all').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 12);
    return ALLOWED_TARGETS.has(t) ? t : 'all';
}
function sanitizePin(raw) {
    const s = String(raw || '').replace(/[^0-9]/g, '').slice(0, 6);
    return s.length >= 4 ? s : '';
}
function cloneDefaultSpecials() { return JSON.parse(JSON.stringify(DEFAULT_SPECIALS)); }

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

function emptyZoneStatus(zone) {
    return { activeMode: 'ticker', paused: false, muted: false, rotated: false, slideTitle: '', buildTag: '', zone, lastSeenAt: 0 };
}

function emptyRoom(room) {
    return {
        room,
        pin: '1234',
        seq: 0,
        queue: [],
        banner: null,
        audioBadge: { enabled: false, text: '', tvLabel: 'TV #1' },
        specials: cloneDefaultSpecials(),
        specialsUpdatedAt: 0,
        status: emptyZoneStatus('main'),
        zones: {
            main: emptyZoneStatus('main'),
            patio: emptyZoneStatus('patio'),
            games: emptyZoneStatus('games'),
            bar2: emptyZoneStatus('bar2')
        }
    };
}

function normalizeRoom(st, code) {
    if (!st.pin) st.pin = '1234';
    if (!Array.isArray(st.queue)) st.queue = [];
    if (!st.specials) st.specials = cloneDefaultSpecials();
    if (!st.audioBadge) st.audioBadge = { enabled: false, text: '', tvLabel: 'TV #1' };
    if (!st.status) st.status = emptyZoneStatus('main');
    if (!st.zones) {
        st.zones = {
            main: { ...emptyZoneStatus('main'), ...(st.status.zone === 'main' ? st.status : {}) },
            patio: { ...emptyZoneStatus('patio'), ...(st.status.zone === 'patio' ? st.status : {}) },
            games: { ...emptyZoneStatus('games'), ...(st.status.zone === 'games' ? st.status : {}) },
            bar2: { ...emptyZoneStatus('bar2'), ...(st.status.zone === 'bar2' ? st.status : {}) }
        };
    } else {
        ALLOWED_ZONES.forEach((z) => { if (!st.zones[z]) st.zones[z] = emptyZoneStatus(z); });
    }
    return st;
}

async function loadRoom(code) {
    const cfg = getKvConfig();
    if (cfg) {
        try {
            const j = await kvFetch(cfg, ['GET', `mbremote:${code}`]);
            if (j && typeof j.result === 'string' && j.result) {
                return { state: normalizeRoom(JSON.parse(j.result), code), storage: 'redis' };
            }
            return { state: emptyRoom(code), storage: 'redis' };
        } catch (_) {}
    }
    const ex = globalThis.__mbRemoteRooms.get(code);
    if (ex) return { state: normalizeRoom(ex, code), storage: 'memory' };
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
    if (state.banner.until && Number(state.banner.until) > 0 && Date.now() > Number(state.banner.until)) return null;
    return state.banner;
}

function zoneSummary(state) {
    const now = Date.now();
    const out = {};
    ALLOWED_ZONES.forEach((z) => {
        const s = state.zones[z] || emptyZoneStatus(z);
        out[z] = {
            ...s,
            online: !!(s.lastSeenAt && (now - Number(s.lastSeenAt)) < 25000)
        };
    });
    return out;
}

function buildTvPayload(state, storage, afterId = 0, tvZone = 'main') {
    const pending = (state.queue || []).filter((c) => {
        if (Number(c.id || 0) <= afterId) return false;
        const tgt = c.target || 'all';
        return tgt === 'all' || tgt === tvZone;
    });
    return {
        ok: true,
        storage,
        room: state.room,
        zone: tvZone,
        seq: Number(state.seq || 0),
        commands: pending,
        banner: activeBanner(state),
        audioBadge: state.audioBadge,
        specials: state.specials,
        specialsUpdatedAt: Number(state.specialsUpdatedAt || 0),
        status: state.zones[tvZone] || state.status
    };
}

function buildRemotePayload(state, storage) {
    const zs = zoneSummary(state);
    const anyOnline = Object.values(zs).some((z) => z.online);
    return {
        ok: true,
        storage,
        room: state.room,
        seq: Number(state.seq || 0),
        tvOnline: anyOnline,
        banner: activeBanner(state),
        audioBadge: state.audioBadge,
        specials: state.specials,
        specialsUpdatedAt: Number(state.specialsUpdatedAt || 0),
        status: zs.main?.online ? zs.main : (Object.values(zs).find((z) => z.online) || state.status),
        zones: zs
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
            const zone = sanitizeZone(req.query?.zone);
            const { state, storage } = await loadRoom(roomCode);
            if (role === 'tv') {
                if (!req.query?.readonly) {
                    state.zones[zone] = { ...(state.zones[zone] || emptyZoneStatus(zone)), zone, lastSeenAt: Date.now() };
                    state.status = state.zones[zone];
                    await saveRoom(roomCode, state);
                }
                res.status(200).json(buildTvPayload(state, storage, afterId, zone));
                return;
            }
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
                const zone = sanitizeZone(st.zone || body.zone);
                const updated = {
                    activeMode: String(st.activeMode || state.zones[zone]?.activeMode || 'ticker').slice(0, 24),
                    paused: typeof st.paused === 'boolean' ? st.paused : !!state.zones[zone]?.paused,
                    muted: typeof st.muted === 'boolean' ? st.muted : !!state.zones[zone]?.muted,
                    rotated: typeof st.rotated === 'boolean' ? st.rotated : !!state.zones[zone]?.rotated,
                    slideTitle: String(st.slideTitle || '').slice(0, 64),
                    buildTag: String(st.buildTag || '').slice(0, 32),
                    zone,
                    lastSeenAt: Date.now()
                };
                state.zones[zone] = updated;
                if (zone === 'main' || !state.status?.lastSeenAt) state.status = updated;
                if (body.pin) {
                    const cleanPin = sanitizePin(body.pin);
                    if (cleanPin) state.pin = cleanPin;
                }
                if (body.specials && (!state.specialsUpdatedAt || Number(body.specialsForce))) {
                    state.specials = sanitizeSpecials(body.specials, state.specials);
                    state.specialsUpdatedAt = Date.now();
                }
                const saved = await saveRoom(roomCode, state);
                res.status(200).json(buildTvPayload(state, saved, Number(body.afterId || 0) || 0, zone));
                return;
            }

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
            if (action === 'set_audio_badge') {
                const ab = body.audioBadge || {};
                state.audioBadge = {
                    enabled: !!ab.enabled,
                    text: String(ab.text || '').trim().slice(0, 48),
                    tvLabel: String(ab.tvLabel || 'TV #1').trim().slice(0, 18)
                };
                const saved = await saveRoom(roomCode, state);
                res.status(200).json({ ...buildRemotePayload(state, saved), message: state.audioBadge.enabled ? 'Audio badge ON!' : 'Audio badge cleared.' });
                return;
            }
            if (action === 'save_specials') {
                const target = sanitizeTarget(body.target || 'all');
                state.specials = sanitizeSpecials(body.specials, state.specials);
                state.specialsUpdatedAt = Date.now();
                state.seq = Number(state.seq || 0) + 1;
                state.queue = [...(state.queue || []), { id: state.seq, target, cmd: 'sync_specials', payload: { show: !!body.showNow, enabled: !!state.specials.enabled }, at: Date.now() }].slice(-MAX_QUEUE);
                const saved = await saveRoom(roomCode, state);
                res.status(200).json({ ...buildRemotePayload(state, saved), message: body.showNow ? 'Specials live on TV!' : 'Specials synced!' });
                return;
            }
            if (action === 'cmd') {
                const cmd = String(body.cmd || '').trim();
                const target = sanitizeTarget(body.target || 'all');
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
                state.queue = [...(state.queue || []), { id: state.seq, target, cmd, payload, at: Date.now() }].slice(-MAX_QUEUE);
                const saved = await saveRoom(roomCode, state);
                res.status(200).json({ ...buildRemotePayload(state, saved), cmdSent: cmd, target });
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
