// Vercel Serverless Function: Bar-Wide Monthly Loyalty & Season Championship Leaderboard
// Zero npm dependencies. Uses Upstash Redis / Vercel KV REST API automatically when
// KV_REST_API_URL+KV_REST_API_TOKEN (or UPSTASH_REDIS_REST_URL+TOKEN) are set,
// and falls back cleanly to warm in-memory state.

const ALLOWED_GAMES = new Set(['trivia', 'bingo', 'derby', 'tune', 'arcade']);
const DEFAULT_PRIZE = '#1 = $100 BAR TAB + TROPHY • #2 = $50 TAB • #3 = FREE PIZZA & PITCHER';
const MONTH_NAMES = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'];

if (!globalThis.__mbLoyalty) globalThis.__mbLoyalty = new Map();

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

function sanitizeName(raw) {
    return String(raw || '').trim().replace(/\s+/g, ' ').slice(0, 18);
}

function currentMonthInfo(d = new Date()) {
    const yr = d.getUTCFullYear();
    const mo = d.getUTCMonth();
    const key = `${yr}-${String(mo + 1).padStart(2, '0')}`;
    const label = `${MONTH_NAMES[mo]} ${yr}`;
    const nextMo = mo === 11 ? 0 : mo + 1;
    const resetLabel = `RESETS ${MONTH_NAMES[nextMo].slice(0, 3)} 1`;
    return { key, label, resetLabel };
}

function emptyBoard(room, monthKey) {
    return {
        room,
        monthKey,
        prizeText: DEFAULT_PRIZE,
        players: {}
    };
}

function storageKey(code, monthKey) {
    return `mbloyalty:${code}:${monthKey}`;
}

async function loadBoard(code, monthKey) {
    const key = storageKey(code, monthKey);
    const cfg = getKvConfig();
    if (cfg) {
        try {
            const j = await kvFetch(cfg, ['GET', key]);
            if (j && typeof j.result === 'string' && j.result) {
                const st = JSON.parse(j.result);
                if (!st.players) st.players = {};
                if (!st.prizeText) st.prizeText = DEFAULT_PRIZE;
                return { state: st, storage: 'redis' };
            }
            return { state: emptyBoard(code, monthKey), storage: 'redis' };
        } catch (_) {}
    }
    const ex = globalThis.__mbLoyalty.get(key);
    if (ex) return { state: ex, storage: 'memory' };
    const fresh = emptyBoard(code, monthKey);
    globalThis.__mbLoyalty.set(key, fresh);
    return { state: fresh, storage: 'memory' };
}

async function saveBoard(code, monthKey, state) {
    const key = storageKey(code, monthKey);
    globalThis.__mbLoyalty.set(key, state);
    const cfg = getKvConfig();
    if (cfg) {
        try {
            await kvFetch(cfg, ['SET', key, JSON.stringify(state), 'EX', String(60 * 86400)]);
            return 'redis';
        } catch (_) {}
    }
    return 'memory';
}

function recomputeAndSort(state) {
    const arr = Object.values(state.players || {}).map((p) => {
        const trivia = Math.max(0, Math.round(Number(p.trivia || 0)));
        const bingo = Math.max(0, Math.round(Number(p.bingo || 0)));
        const derby = Math.max(0, Math.round(Number(p.derby || 0)));
        const tune = Math.max(0, Math.round(Number(p.tune || 0)));
        const arcade = Math.max(0, Math.round(Number(p.arcade || 0)));
        return {
            name: p.name,
            avatar: p.avatar || '🏆',
            trivia, bingo, derby, tune, arcade,
            total: trivia + bingo + derby + tune + arcade,
            wins: Math.max(0, Math.round(Number(p.wins || 0))),
            streak: Math.max(0, Math.round(Number(p.streak || 0))),
            lastPlayedAt: Number(p.lastPlayedAt || 0)
        };
    });
    arr.sort((a, b) => b.total - a.total || b.wins - a.wins || b.lastPlayedAt - a.lastPlayedAt);
    return arr;
}

function buildPayload(state, storage) {
    const mi = currentMonthInfo();
    const list = recomputeAndSort(state);
    return {
        ok: true,
        storage,
        room: state.room,
        monthKey: state.monthKey || mi.key,
        monthLabel: mi.label,
        resetLabel: mi.resetLabel,
        prizeText: state.prizeText || DEFAULT_PRIZE,
        totalPlayers: list.length,
        leaderboard: list.slice(0, 12)
    };
}

async function recordLoyaltyPoints({ room, name, avatar, game, points, isWin }) {
    const code = sanitizeRoom(room);
    const cleanName = sanitizeName(name);
    if (!cleanName) return null;
    const g = ALLOWED_GAMES.has(String(game || '').toLowerCase()) ? String(game).toLowerCase() : 'arcade';
    const pts = Math.max(0, Math.min(5000, Math.round(Number(points || 0))));
    if (pts <= 0 && !isWin) return null;

    const mi = currentMonthInfo();
    const { state } = await loadBoard(code, mi.key);
    const pKey = cleanName.toUpperCase();
    const cur = state.players[pKey] || {
        name: cleanName,
        avatar: avatar || '🏆',
        trivia: 0, bingo: 0, derby: 0, tune: 0, arcade: 0,
        wins: 0, streak: 0, lastPlayedAt: 0
    };
    cur.name = cleanName;
    if (avatar) cur.avatar = String(avatar).slice(0, 6);
    cur[g] = Number(cur[g] || 0) + pts;
    if (isWin) {
        cur.wins = Number(cur.wins || 0) + 1;
        cur.streak = Number(cur.streak || 0) + 1;
    }
    cur.lastPlayedAt = Date.now();
    state.players[pKey] = cur;
    // Keep top 200 players per room per month
    const entries = Object.entries(state.players);
    if (entries.length > 200) {
        entries.sort((a, b) => (b[1].lastPlayedAt || 0) - (a[1].lastPlayedAt || 0));
        state.players = Object.fromEntries(entries.slice(0, 200));
    }
    const storage = await saveBoard(code, mi.key, state);
    return { state, storage };
}

async function handler(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Cache-Control', 'no-store');
    if (req.method === 'OPTIONS') { res.status(200).end(); return; }

    try {
        const mi = currentMonthInfo();
        if (req.method === 'GET') {
            const roomCode = sanitizeRoom(req.query?.room);
            const { state, storage } = await loadBoard(roomCode, mi.key);
            res.status(200).json(buildPayload(state, storage));
            return;
        }
        if (req.method === 'POST') {
            const body = (typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {}));
            const roomCode = sanitizeRoom(body.room);
            const action = String(body.action || '').trim();

            if (action === 'record') {
                const out = await recordLoyaltyPoints({
                    room: roomCode,
                    name: body.name,
                    avatar: body.avatar,
                    game: body.game,
                    points: body.points,
                    isWin: !!body.isWin
                });
                if (!out) { res.status(400).json({ ok: false, error: 'Missing player name or points.' }); return; }
                res.status(200).json(buildPayload(out.state, out.storage));
                return;
            }
            if (action === 'set_prizes') {
                const { state } = await loadBoard(roomCode, mi.key);
                if (typeof body.prizeText === 'string') state.prizeText = body.prizeText.trim().slice(0, 120) || DEFAULT_PRIZE;
                const storage = await saveBoard(roomCode, mi.key, state);
                res.status(200).json(buildPayload(state, storage));
                return;
            }
            if (action === 'reset_month') {
                const fresh = emptyBoard(roomCode, mi.key);
                const storage = await saveBoard(roomCode, mi.key, fresh);
                res.status(200).json(buildPayload(fresh, storage));
                return;
            }
            res.status(400).json({ ok: false, error: 'Invalid action' });
            return;
        }
        res.status(405).json({ ok: false, error: 'Method not allowed' });
    } catch (err) {
        res.status(500).json({ ok: false, error: String(err?.message || err) });
    }
}

handler.recordLoyaltyPoints = recordLoyaltyPoints;
module.exports = handler;
