// Vercel Serverless Function: Live Bar Bingo (Classic 1-75 + Live Sports Bingo)
// Zero npm dependencies. Uses Upstash Redis / Vercel KV REST API automatically when
// KV_REST_API_URL+KV_REST_API_TOKEN (or UPSTASH_REDIS_REST_URL+TOKEN) are set,
// and falls back cleanly to warm in-memory room state + TV host backup recovery.

const ROOM_TTL_SEC = 86400; // 24 hours
const MAX_PLAYERS = 80;
const ALLOWED_AVATARS = ['🏈', '🏀', '⚾', '🏒', '🍺', '🔥', '👑', '🐂', '🎯', '⚡', '🏆', '🦅', '🐺', '🎲', '⭐', '🥊'];
const ALLOWED_PATTERNS = ['line', 'corners', 'blackout'];
const ALLOWED_HOLIDAY_THEMES = ['', 'xmas', 'tgiv', 'nye', 'stpat', 'halloween', 'july4', 'patriotic', 'sb', 'worldseries', 'nbafinals', 'stanleycup', 'marchmadness', 'opening'];

const SPORTS_DECKS = {
    nfl: {
        label: 'NFL',
        header: 'BEARS',
        squares: [
            { id: 'td', label: 'TOUCHDOWN', short: 'TD', auto: true },
            { id: 'fg', label: 'FIELD GOAL', short: 'FG', auto: true },
            { id: 'int', label: 'INTERCEPTION', short: 'INT', auto: true },
            { id: 'fumble', label: 'FUMBLE REC', short: 'FUMBLE', auto: true },
            { id: 'redzone', label: 'RED ZONE', short: 'RED ZONE', auto: true },
            { id: 'sack', label: 'SACK', short: 'SACK', auto: true },
            { id: 'big_play', label: '30+ YD PLAY', short: '30+ YD', auto: true },
            { id: 'lead_change', label: 'LEAD CHANGE', short: 'LEAD CHG', auto: true },
            { id: 'turnover', label: 'TURNOVER', short: 'TURNOVER', auto: true },
            { id: 'xp', label: 'EXTRA POINT', short: 'PAT', auto: true },
            { id: 'two_pt', label: '2-PT ATTEMPT', short: '2-PT TRY', auto: true },
            { id: 'punt', label: 'PUNT', short: 'PUNT', auto: true },
            { id: 'timeout', label: 'TIMEOUT', short: 'TIMEOUT', auto: true },
            { id: 'fourth_stop', label: '4TH DN STOP', short: '4TH STOP', auto: true },
            { id: 'ot', label: 'OVERTIME', short: 'OVERTIME', auto: true },
            { id: 'safety', label: 'SAFETY', short: 'SAFETY', auto: true },
            { id: 'missed_fg', label: 'MISSED KICK', short: 'MISS FG', auto: true },
            { id: 'tie_game', label: 'TIED SCORE', short: 'TIED', auto: true },
            { id: 'penalty', label: 'FLAG / PENALTY', short: 'PENALTY', auto: false },
            { id: 'challenge', label: 'CHALLENGE', short: 'REVIEW', auto: false },
            { id: 'fan_tv', label: 'FAN ON TV', short: 'FAN TV', auto: false },
            { id: 'scramble', label: 'QB SCRAMBLE', short: 'SCRAMBLE', auto: false },
            { id: 'holding', label: 'HOLDING CALL', short: 'HOLDING', auto: false },
            { id: 'coach_mad', label: 'COACH YELLS', short: 'COACH', auto: false },
            { id: 'announcer', label: 'STAT GRAPHIC', short: 'STAT POP', auto: false },
            { id: 'kick_ret', label: 'BIG RETURN', short: 'RETURN', auto: false },
            { id: 'first_down', label: '1ST & GOAL', short: '1ST GOAL', auto: false },
            { id: 'drop', label: 'DROPPED PASS', short: 'DROP', auto: false }
        ]
    },
    nba: {
        label: 'NBA',
        header: 'BULLS',
        squares: [
            { id: 'three_pt', label: '3-POINTER', short: '3-PT', auto: true },
            { id: 'dunk', label: 'SLAM DUNK', short: 'DUNK', auto: true },
            { id: 'lead_change', label: 'LEAD CHANGE', short: 'LEAD CHG', auto: true },
            { id: 'tie_game', label: 'TIED SCORE', short: 'TIED', auto: true },
            { id: 'run_10', label: '10-0 RUN', short: '10-0 RUN', auto: true },
            { id: 'ot', label: 'OVERTIME', short: 'OVERTIME', auto: true },
            { id: 'timeout', label: 'TIMEOUT', short: 'TIMEOUT', auto: true },
            { id: 'steal', label: 'STEAL', short: 'STEAL', auto: true },
            { id: 'block', label: 'BLOCK SHOT', short: 'BLOCK', auto: true },
            { id: 'and_one', label: 'AND-1 PLAY', short: 'AND-1', auto: true },
            { id: 'free_throw', label: 'FREE THROWS', short: '2 FTS', auto: true },
            { id: 'turnover', label: 'TURNOVER', short: 'TURNOVER', auto: true },
            { id: 'pt_20', label: '20+ PT PLAYER', short: '20+ PTS', auto: true },
            { id: 'pt_30', label: '30+ PT PLAYER', short: '30+ PTS', auto: true },
            { id: 'fast_break', label: 'FAST BREAK', short: 'FAST BRK', auto: true },
            { id: 'alley_oop', label: 'ALLEY-OOP', short: 'OOP', auto: false },
            { id: 'tech_foul', label: 'TECH FOUL', short: 'TECH', auto: false },
            { id: 'air_ball', label: 'AIR BALL', short: 'AIR BALL', auto: false },
            { id: 'challenge', label: 'REVIEW', short: 'REVIEW', auto: false },
            { id: 'fan_tv', label: 'FAN ON TV', short: 'FAN TV', auto: false },
            { id: 'charge', label: 'CHARGE CALL', short: 'CHARGE', auto: false },
            { id: 'travel', label: 'TRAVELING', short: 'TRAVEL', auto: false },
            { id: 'coach_mad', label: 'COACH YELLS', short: 'COACH', auto: false },
            { id: 'buzzer', label: 'BUZZER SHOT', short: 'BUZZER', auto: false },
            { id: 'bench_hype', label: 'BENCH HYPE', short: 'BENCH', auto: false },
            { id: 'brick_ft', label: 'MISSED FT', short: 'MISS FT', auto: false }
        ]
    },
    nhl: {
        label: 'NHL',
        header: 'HAWKS',
        squares: [
            { id: 'goal', label: 'GOAL!', short: 'GOAL', auto: true },
            { id: 'pp_goal', label: 'POWER PLAY GOAL', short: 'PP GOAL', auto: true },
            { id: 'lead_change', label: 'LEAD CHANGE', short: 'LEAD CHG', auto: true },
            { id: 'tie_game', label: 'TIED SCORE', short: 'TIED', auto: true },
            { id: 'ot', label: 'OVERTIME', short: 'OVERTIME', auto: true },
            { id: 'shootout', label: 'SHOOTOUT', short: 'SHOOTOUT', auto: true },
            { id: 'hat_trick', label: '2+ GOAL PLAYER', short: '2+ GOALS', auto: true },
            { id: 'timeout', label: 'TIMEOUT', short: 'TIMEOUT', auto: true },
            { id: 'penalty', label: 'PENALTY BOX', short: 'PENALTY', auto: true },
            { id: 'empty_net', label: 'EMPTY NET', short: 'EMPTY NET', auto: true },
            { id: 'save_10', label: '10+ SAVES', short: '10 SAVES', auto: true },
            { id: 'short_hand', label: 'SHORTHANDED', short: 'SHG', auto: true },
            { id: 'hit_post', label: 'HIT THE POST', short: 'POST!', auto: false },
            { id: 'icing', label: 'ICING', short: 'ICING', auto: false },
            { id: 'offside', label: 'OFFSIDE', short: 'OFFSIDE', auto: false },
            { id: 'big_save', label: 'ROBBERY SAVE', short: 'BIG SAVE', auto: false },
            { id: 'scrum', label: 'NET SCRUM', short: 'SCRUM', auto: false },
            { id: 'fight', label: 'GLOVES DROP', short: 'FIGHT', auto: false },
            { id: 'broken_stick', label: 'BROKEN STICK', short: 'STICK!', auto: false },
            { id: 'fan_tv', label: 'FAN ON TV', short: 'FAN TV', auto: false },
            { id: 'challenge', label: 'REVIEW', short: 'REVIEW', auto: false },
            { id: 'faceoff', label: 'KICKED FACEOFF', short: 'FACEOFF', auto: false },
            { id: 'wrap', label: 'WRAP-AROUND', short: 'WRAP', auto: false },
            { id: 'zamboni', label: 'ZAMBONI SHOT', short: 'ZAMBONI', auto: false },
            { id: 'two_min', label: 'TRIPPING CALL', short: 'TRIP', auto: false },
            { id: 'shove', label: 'AFTER WHISTLE', short: 'WHISTLE', auto: false }
        ]
    },
    mlb: {
        label: 'MLB',
        header: 'SOX',
        squares: [
            { id: 'hr', label: 'HOME RUN', short: 'HR', auto: true },
            { id: 'grand_slam', label: 'GRAND SLAM', short: 'SLAM', auto: true },
            { id: 'run', label: 'RUN SCORES', short: 'RUN', auto: true },
            { id: 'lead_change', label: 'LEAD CHANGE', short: 'LEAD CHG', auto: true },
            { id: 'tie_game', label: 'TIED SCORE', short: 'TIED', auto: true },
            { id: 'extra_inn', label: 'EXTRA INNINGS', short: 'EXTRAS', auto: true },
            { id: 'double_play', label: 'DOUBLE PLAY', short: 'DP', auto: true },
            { id: 'strikeout', label: 'STRIKEOUT', short: 'K!', auto: true },
            { id: 'walk', label: 'BASE ON BALLS', short: 'WALK', auto: true },
            { id: 'double', label: 'DOUBLE', short: '2B', auto: true },
            { id: 'error', label: 'ERROR', short: 'ERROR', auto: true },
            { id: 'steal', label: 'STOLEN BASE', short: 'SB', auto: true },
            { id: 'pitch_chg', label: 'PITCHING CHG', short: 'NEW P', auto: true },
            { id: 'hit_pitch', label: 'HIT BY PITCH', short: 'HBP', auto: true },
            { id: 'foul_fan', label: 'FOUL TO FANS', short: 'FOUL', auto: false },
            { id: 'mound_visit', label: 'MOUND VISIT', short: 'MOUND', auto: false },
            { id: 'diving', label: 'DIVING CATCH', short: 'WEB GEM', auto: false },
            { id: 'bunt', label: 'BUNT PLAY', short: 'BUNT', auto: false },
            { id: 'review', label: 'REPLAY REVIEW', short: 'REVIEW', auto: false },
            { id: 'fan_tv', label: 'FAN ON TV', short: 'FAN TV', auto: false },
            { id: 'bat_flip', label: 'BAT FLIP', short: 'FLIP', auto: false },
            { id: 'broken_bat', label: 'BROKEN BAT', short: 'BAT!', auto: false },
            { id: 'pickoff', label: 'PICKOFF TRY', short: 'PICKOFF', auto: false },
            { id: 'pitch_clock', label: 'CLOCK VIOL.', short: 'CLOCK', auto: false },
            { id: 'stretch', label: '7TH STRETCH', short: 'STRETCH', auto: false },
            { id: 'coach_mad', label: 'UMP ARGUE', short: 'ARGUE', auto: false }
        ]
    }
};

function getKvConfig() {
    const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '';
    const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '';
    return (url && token) ? { url: url.replace(/\/+$/, ''), token } : null;
}

if (!globalThis.__mbBingoRooms) globalThis.__mbBingoRooms = new Map();

function sanitizeRoom(raw) {
    const s = String(raw || 'MB82').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    return s || 'MB82';
}
function sanitizeName(raw) {
    const s = String(raw || '').replace(/[^\w\s\-'&.!]/g, '').replace(/\s+/g, ' ').trim().slice(0, 14);
    return s || 'PLAYER';
}
function sanitizePlayerId(raw) {
    return String(raw || '').replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, 48);
}
function sanitizeAvatar(raw) {
    const s = String(raw || '').trim();
    return ALLOWED_AVATARS.includes(s) ? s : '🏈';
}
function sanitizeSport(raw) {
    const s = String(raw || 'nfl').toLowerCase();
    return SPORTS_DECKS[s] ? s : 'nfl';
}
function sanitizePattern(raw) {
    const s = String(raw || 'line').toLowerCase();
    return ALLOWED_PATTERNS.includes(s) ? s : 'line';
}
function sanitizeHolidayTheme(raw) {
    const s = String(raw || '').toLowerCase().trim();
    if (s === 'finalfour') return 'marchmadness';
    return ALLOWED_HOLIDAY_THEMES.includes(s) ? s : '';
}

// Deterministic seeded PRNG so each player gets a stable unique card per round
function hashSeed(str) {
    let h = 2166136261 >>> 0;
    const s = String(str || '');
    for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return h >>> 0;
}
function mulberry32(a) {
    return function () {
        let t = (a += 0x6D2B79F5);
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
function shuffleSeeded(arr, rng) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
}

function buildClassicCard(seedStr) {
    const rng = mulberry32(hashSeed(seedStr));
    const cols = [0, 1, 2, 3, 4].map((c) => {
        const start = c * 15 + 1;
        const pool = Array.from({ length: 15 }, (_, k) => start + k);
        return shuffleSeeded(pool, rng).slice(0, 5);
    });
    // Row-major 5x5 flattened (25 cells); index 12 is FREE (0)
    const cells = [];
    for (let r = 0; r < 5; r++) {
        for (let c = 0; c < 5; c++) {
            cells.push((r === 2 && c === 2) ? 0 : cols[c][r]);
        }
    }
    return cells;
}

function buildSportsCard(seedStr, sportKey) {
    const deck = SPORTS_DECKS[sanitizeSport(sportKey)];
    const rng = mulberry32(hashSeed(seedStr));
    const autoPool = shuffleSeeded(deck.squares.filter((x) => x.auto), rng);
    const manPool = shuffleSeeded(deck.squares.filter((x) => !x.auto), rng);
    // Guarantee strong mix: ~17 auto-verified squares + ~7 fun manual bar squares + FREE center
    const pick = shuffleSeeded([
        ...autoPool.slice(0, 17),
        ...manPool.slice(0, 7)
    ], rng);
    // If a deck had fewer than 24 picked, top up from remaining
    const usedIds = new Set(pick.map((x) => x.id));
    for (const sq of shuffleSeeded(deck.squares, rng)) {
        if (pick.length >= 24) break;
        if (!usedIds.has(sq.id)) { pick.push(sq); usedIds.add(sq.id); }
    }
    const cells = [];
    let p = 0;
    for (let i = 0; i < 25; i++) {
        if (i === 12) cells.push('FREE');
        else cells.push(pick[p++].id);
    }
    return cells;
}

function emptyRoom(code) {
    return {
        room: code,
        updatedAt: Date.now(),
        mode: 'classic',       // 'classic' | 'sports'
        sport: 'nfl',          // 'nfl' | 'nba' | 'nhl' | 'mlb'
        gameId: '',
        gameLabel: '',
        gameHeader: 'BEARS',
        pattern: 'line',       // 'line' | 'corners' | 'blackout'
        holidayTheme: '',      // '' | 'xmas' | 'tgiv' | 'nye' | ...
        round: 1,
        autoDrawSec: 10,       // 0 = manual
        autoPaused: false,
        nextDrawAt: 0,
        called: [],            // classic: [1..75]
        calledEvents: [],      // sports: ['td', 'int', ...]
        latestEvent: null,     // { id, label, detail, at }
        winner: null,          // { playerId, name, avatar, cardNum, lineIndices, pattern, labels, at }
        players: {}            // { [id]: { id, name, avatar, cardNum, wins, joinedAt, cardRound, cardMode, cardSport, card, daubs } }
    };
}

function ensurePlayerCard(state, p) {
    const needNew = !Array.isArray(p.card) || p.card.length !== 25
        || p.cardRound !== state.round
        || p.cardMode !== state.mode
        || (state.mode === 'sports' && p.cardSport !== state.sport);
    if (needNew) {
        const seed = `${state.room}:${state.round}:${state.mode}:${state.sport}:${p.id}`;
        p.card = state.mode === 'sports' ? buildSportsCard(seed, state.sport) : buildClassicCard(seed);
        p.cardRound = state.round;
        p.cardMode = state.mode;
        p.cardSport = state.sport;
        p.daubs = [];
    }
    if (!Array.isArray(p.daubs)) p.daubs = [];
}

function getWinningLines(pattern) {
    if (pattern === 'corners') return [[0, 4, 20, 24]];
    if (pattern === 'blackout') return [Array.from({ length: 25 }, (_, i) => i)];
    // Classic 5-in-a-row: 5 rows, 5 cols, 2 diagonals
    const lines = [];
    for (let r = 0; r < 5; r++) lines.push([r * 5, r * 5 + 1, r * 5 + 2, r * 5 + 3, r * 5 + 4]);
    for (let c = 0; c < 5; c++) lines.push([c, c + 5, c + 10, c + 15, c + 20]);
    lines.push([0, 6, 12, 18, 24], [4, 8, 12, 16, 20]);
    return lines;
}

function evaluateCard(state, p, includePlayerManual = true) {
    ensurePlayerCard(state, p);
    const lines = getWinningLines(state.pattern);
    const calledNumSet = new Set(state.called || []);
    const calledEvtSet = new Set(state.calledEvents || []);
    const daubSet = new Set(p.daubs || []);
    const deck = state.mode === 'sports' ? SPORTS_DECKS[sanitizeSport(state.sport)] : null;
    const sqMap = {};
    if (deck) deck.squares.forEach((sq) => { sqMap[sq.id] = sq; });

    const isCellMarked = (idx) => {
        const val = p.card[idx];
        if (idx === 12 || val === 0 || val === 'FREE') return true;
        if (state.mode === 'classic') return calledNumSet.has(Number(val));
        // Sports mode: auto squares must be verified in calledEvents; manual bar squares count when player tapped them (or host toggled them)
        const meta = sqMap[val];
        if (calledEvtSet.has(val)) return true;
        if (includePlayerManual && meta && !meta.auto && daubSet.has(val)) return true;
        return false;
    };

    const marked = Array.from({ length: 25 }, (_, i) => isCellMarked(i));
    let bestNeed = 25;
    let bestLine = null;
    let winLine = null;
    const neededLabels = new Set();

    for (const ln of lines) {
        const missing = ln.filter((i) => !marked[i]);
        if (missing.length === 0 && !winLine) {
            winLine = ln;
            bestNeed = 0;
            bestLine = ln;
        } else if (missing.length < bestNeed) {
            bestNeed = missing.length;
            bestLine = ln;
        }
        if (missing.length === 1) {
            const idx = missing[0];
            const val = p.card[idx];
            if (state.mode === 'classic') neededLabels.add(ballLabel(val));
            else neededLabels.add(sqMap[val]?.short || String(val).toUpperCase());
        }
    }

    return {
        marked,
        need: bestNeed,
        hasBingo: !!winLine,
        winLine,
        bestLine,
        neededLabels: Array.from(neededLabels).slice(0, 3)
    };
}

function ballLabel(n) {
    const num = Number(n);
    if (!num) return 'FREE';
    if (num <= 15) return `B-${num}`;
    if (num <= 30) return `I-${num}`;
    if (num <= 45) return `N-${num}`;
    if (num <= 60) return `G-${num}`;
    return `O-${num}`;
}

async function kvFetch(cfg, args) {
    const res = await fetch(cfg.url, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${cfg.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(args)
    });
    if (!res.ok) throw new Error(`KV HTTP ${res.status}`);
    return res.json();
}

async function loadRoom(code) {
    const cfg = getKvConfig();
    if (cfg) {
        try {
            const j = await kvFetch(cfg, ['GET', `mbbingo:${code}`]);
            if (j && typeof j.result === 'string' && j.result) {
                return { state: JSON.parse(j.result), storage: 'redis' };
            }
            return { state: emptyRoom(code), storage: 'redis' };
        } catch (_) {}
    }
    const existing = globalThis.__mbBingoRooms.get(code);
    return { state: existing || emptyRoom(code), storage: 'memory' };
}

async function saveRoom(code, state) {
    state.updatedAt = Date.now();
    const now = state.updatedAt;
    for (const [k, v] of globalThis.__mbBingoRooms.entries()) {
        if (!v || (now - (v.updatedAt || 0)) > ROOM_TTL_SEC * 1000) globalThis.__mbBingoRooms.delete(k);
    }
    globalThis.__mbBingoRooms.set(code, state);
    const cfg = getKvConfig();
    if (cfg) {
        try {
            await kvFetch(cfg, ['SET', `mbbingo:${code}`, JSON.stringify(state), 'EX', ROOM_TTL_SEC]);
            return 'redis';
        } catch (_) {
            return 'memory';
        }
    }
    return 'memory';
}

function buildPublicPayload(state, storage, playerId, includeHostPlayers = false) {
    const list = Object.values(state.players || {});
    const closestFull = list.map((p) => {
        const ev = evaluateCard(state, p, true);
        return {
            id: p.id,
            name: p.name,
            avatar: p.avatar || '🏈',
            cardNum: p.cardNum || 1,
            wins: p.wins || 0,
            need: ev.need,
            hasBingo: ev.hasBingo,
            joinedAt: p.joinedAt || 0,
            cardRound: p.cardRound,
            cardMode: p.cardMode,
            cardSport: p.cardSport,
            card: p.card,
            daubs: p.daubs
        };
    });
    closestFull.sort((a, b) => a.need - b.need || b.wins - a.wins || a.joinedAt - b.joinedAt);

    let me = null;
    if (playerId && state.players && state.players[playerId]) {
        const p = state.players[playerId];
        const ev = evaluateCard(state, p, true);
        me = {
            name: p.name,
            avatar: p.avatar || '🏈',
            cardNum: p.cardNum || 1,
            wins: p.wins || 0,
            card: p.card,
            daubs: p.daubs || [],
            marked: ev.marked,
            need: ev.need,
            hasBingo: ev.hasBingo,
            winLine: ev.winLine,
            neededLabels: ev.neededLabels
        };
    }

    const deck = state.mode === 'sports' ? SPORTS_DECKS[sanitizeSport(state.sport)] : null;
    return {
        ok: true,
        room: state.room,
        storage,
        serverNow: Date.now(),
        mode: state.mode,
        sport: state.sport,
        gameId: state.gameId || '',
        gameLabel: state.gameLabel || (deck ? `${deck.label} BINGO` : 'CLASSIC 1-75'),
        gameHeader: state.gameHeader || (deck ? deck.header : 'BINGO'),
        pattern: state.pattern,
        holidayTheme: sanitizeHolidayTheme(state.holidayTheme),
        round: state.round || 1,
        autoDrawSec: state.autoDrawSec || 0,
        autoPaused: !!state.autoPaused,
        nextDrawAt: state.nextDrawAt || 0,
        called: state.called || [],
        calledEvents: state.calledEvents || [],
        latestEvent: state.latestEvent || null,
        deck: deck ? deck.squares : null,
        winner: state.winner || null,
        playersCount: closestFull.length,
        oneAwayCount: closestFull.filter((x) => x.need === 1).length,
        closest: closestFull.slice(0, 8).map(({ id, card, daubs, cardRound, cardMode, cardSport, ...rest }) => rest),
        ...(includeHostPlayers ? { hostPlayers: closestFull.slice(0, MAX_PLAYERS) } : {}),
        me
    };
}

async function readBody(req) {
    if (req.body && typeof req.body === 'object') return req.body;
    if (typeof req.body === 'string' && req.body.trim()) {
        try { return JSON.parse(req.body); } catch { return {}; }
    }
    return new Promise((resolve) => {
        let data = '';
        req.on('data', (chunk) => {
            data += chunk;
            if (data.length > 65536) { req.destroy(); resolve({}); }
        });
        req.on('end', () => {
            try { resolve(data ? JSON.parse(data) : {}); } catch { resolve({}); }
        });
        req.on('error', () => resolve({}));
    });
}

function restoreHostPlayers(state, list) {
    if (!Array.isArray(list) || !list.length) return;
    list.slice(0, MAX_PLAYERS).forEach((kp, idx) => {
        const pid = sanitizePlayerId(kp && kp.id);
        if (!pid) return;
        state.players[pid] = {
            id: pid,
            name: sanitizeName(kp.name),
            avatar: sanitizeAvatar(kp.avatar),
            cardNum: Number(kp.cardNum || (idx + 1)),
            wins: Math.max(0, Number(kp.wins || 0)),
            joinedAt: Number(kp.joinedAt || Date.now()),
            cardRound: kp.cardRound || state.round,
            cardMode: kp.cardMode || state.mode,
            cardSport: kp.cardSport || state.sport,
            card: Array.isArray(kp.card) && kp.card.length === 25 ? kp.card : null,
            daubs: Array.isArray(kp.daubs) ? kp.daubs : []
        };
        ensurePlayerCard(state, state.players[pid]);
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
            const roomCode = sanitizeRoom(req.query && req.query.room);
            const playerId = sanitizePlayerId(req.query && req.query.playerId);
            const { state, storage } = await loadRoom(roomCode);
            res.status(200).json(buildPublicPayload(state, storage, playerId));
            return;
        }

        if (req.method === 'POST') {
            const body = await readBody(req);
            const action = String(body.action || '').toLowerCase();
            const roomCode = sanitizeRoom(body.room);
            const { state } = await loadRoom(roomCode);

            if (Object.keys(state.players || {}).length === 0 && Array.isArray(body.knownPlayers) && body.knownPlayers.length) {
                restoreHostPlayers(state, body.knownPlayers);
            }

            if (action === 'host_sync') {
                if (body.mode === 'classic' || body.mode === 'sports') state.mode = body.mode;
                if (body.sport) state.sport = sanitizeSport(body.sport);
                if (body.pattern) state.pattern = sanitizePattern(body.pattern);
                if (typeof body.holidayTheme === 'string') state.holidayTheme = sanitizeHolidayTheme(body.holidayTheme);
                if (typeof body.gameId === 'string') state.gameId = body.gameId.slice(0, 64);
                if (typeof body.gameLabel === 'string') state.gameLabel = body.gameLabel.slice(0, 48);
                if (typeof body.gameHeader === 'string') state.gameHeader = body.gameHeader.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5) || 'BINGO';
                if (Number.isFinite(Number(body.autoDrawSec))) state.autoDrawSec = Math.max(0, Math.min(30, Number(body.autoDrawSec)));
                if (typeof body.autoPaused === 'boolean') state.autoPaused = body.autoPaused;
                if (Number.isFinite(Number(body.nextDrawAt))) state.nextDrawAt = Number(body.nextDrawAt);
                if (Array.isArray(body.calledEvents) && state.mode === 'sports') {
                    const deck = SPORTS_DECKS[sanitizeSport(state.sport)];
                    const validIds = new Set(deck.squares.map((sq) => sq.id));
                    const curSet = new Set(state.calledEvents || []);
                    for (const evId of body.calledEvents) {
                        const clean = String(evId || '').trim();
                        if (validIds.has(clean) && !curSet.has(clean)) {
                            curSet.add(clean);
                            const sq = deck.squares.find((x) => x.id === clean);
                            state.latestEvent = { id: clean, label: sq?.label || clean.toUpperCase(), detail: String(body.eventDetail || 'AUTO-DETECTED • ESPN'), at: Date.now() };
                        }
                    }
                    state.calledEvents = Array.from(curSet);
                }
                Object.values(state.players || {}).forEach((p) => ensurePlayerCard(state, p));
                const storage = await saveRoom(roomCode, state);
                res.status(200).json(buildPublicPayload(state, storage, '', true));
                return;
            }

            if (action === 'draw') {
                if (state.mode !== 'classic') {
                    res.status(200).json(buildPublicPayload(state, 'memory', '', true));
                    return;
                }
                if (state.winner) {
                    res.status(200).json(buildPublicPayload(state, 'memory', '', true));
                    return;
                }
                const used = new Set(state.called || []);
                const avail = [];
                for (let n = 1; n <= 75; n++) if (!used.has(n)) avail.push(n);
                if (avail.length) {
                    const pick = avail[Math.floor(Math.random() * avail.length)];
                    state.called = [...(state.called || []), pick];
                    state.latestEvent = { id: String(pick), label: ballLabel(pick), detail: `CALL #${state.called.length} OF 75`, at: Date.now() };
                    state.nextDrawAt = (state.autoDrawSec > 0 && !state.autoPaused) ? (Date.now() + state.autoDrawSec * 1000) : 0;
                }
                const storage = await saveRoom(roomCode, state);
                res.status(200).json(buildPublicPayload(state, storage, '', true));
                return;
            }

            if (action === 'toggle_event') {
                if (state.mode === 'sports') {
                    const evId = String(body.eventId || '').trim();
                    const deck = SPORTS_DECKS[sanitizeSport(state.sport)];
                    const sq = deck.squares.find((x) => x.id === evId);
                    if (sq) {
                        const set = new Set(state.calledEvents || []);
                        if (set.has(evId)) {
                            set.delete(evId);
                        } else {
                            set.add(evId);
                            state.latestEvent = { id: evId, label: sq.label, detail: body.auto ? 'AUTO-DETECTED • ESPN' : 'CALLED BY HOUSE', at: Date.now() };
                        }
                        state.calledEvents = Array.from(set);
                    }
                }
                const storage = await saveRoom(roomCode, state);
                res.status(200).json(buildPublicPayload(state, storage, '', true));
                return;
            }

            if (action === 'new_round') {
                if (body.mode === 'classic' || body.mode === 'sports') state.mode = body.mode;
                if (body.sport) state.sport = sanitizeSport(body.sport);
                if (body.pattern) state.pattern = sanitizePattern(body.pattern);
                if (typeof body.holidayTheme === 'string') state.holidayTheme = sanitizeHolidayTheme(body.holidayTheme);
                if (typeof body.gameId === 'string') state.gameId = body.gameId.slice(0, 64);
                if (typeof body.gameLabel === 'string') state.gameLabel = body.gameLabel.slice(0, 48);
                if (typeof body.gameHeader === 'string') state.gameHeader = body.gameHeader.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5) || 'BINGO';
                state.round = (state.round || 1) + 1;
                state.called = [];
                state.calledEvents = [];
                state.latestEvent = null;
                state.winner = null;
                state.autoPaused = false;
                state.nextDrawAt = (state.mode === 'classic' && state.autoDrawSec > 0) ? (Date.now() + state.autoDrawSec * 1000) : 0;
                Object.values(state.players || {}).forEach((p) => ensurePlayerCard(state, p));
                const storage = await saveRoom(roomCode, state);
                res.status(200).json(buildPublicPayload(state, storage, '', true));
                return;
            }

            if (action === 'join') {
                const pid = sanitizePlayerId(body.playerId);
                if (!pid) { res.status(400).json({ ok: false, error: 'Missing playerId' }); return; }
                const name = sanitizeName(body.name);
                const avatar = sanitizeAvatar(body.avatar);
                if (!state.players[pid]) {
                    if (Object.keys(state.players).length >= MAX_PLAYERS) {
                        res.status(400).json({ ok: false, error: 'Room is full' });
                        return;
                    }
                    state.players[pid] = {
                        id: pid, name, avatar,
                        cardNum: Object.keys(state.players).length + 1,
                        wins: 0, joinedAt: Date.now(),
                        cardRound: 0, cardMode: '', cardSport: '', card: null, daubs: []
                    };
                } else {
                    state.players[pid].name = name;
                    state.players[pid].avatar = avatar;
                }
                ensurePlayerCard(state, state.players[pid]);
                const storage = await saveRoom(roomCode, state);
                res.status(200).json(buildPublicPayload(state, storage, pid));
                return;
            }

            if (action === 'daub') {
                const pid = sanitizePlayerId(body.playerId);
                const p = state.players && state.players[pid];
                if (!p) { res.status(400).json({ ok: false, error: 'Join the room first' }); return; }
                ensurePlayerCard(state, p);
                const val = state.mode === 'classic' ? Number(body.value) : String(body.value || '').trim();
                if (!p.daubs) p.daubs = [];
                const idx = p.daubs.indexOf(val);
                if (idx >= 0) p.daubs.splice(idx, 1);
                else if (p.card.includes(val)) p.daubs.push(val);
                const storage = await saveRoom(roomCode, state);
                res.status(200).json(buildPublicPayload(state, storage, pid));
                return;
            }

            if (action === 'claim') {
                const pid = sanitizePlayerId(body.playerId);
                const p = state.players && state.players[pid];
                if (!p) { res.status(400).json({ ok: false, error: 'Join the room first' }); return; }
                if (state.winner) {
                    res.status(200).json({ ...buildPublicPayload(state, 'memory', pid), ok: false, error: `${state.winner.name} already won this round!` });
                    return;
                }
                const ev = evaluateCard(state, p, true);
                if (!ev.hasBingo || !ev.winLine) {
                    res.status(200).json({ ...buildPublicPayload(state, 'memory', pid), ok: false, error: `Not a valid Bingo yet (${ev.need} away).` });
                    return;
                }
                const deck = state.mode === 'sports' ? SPORTS_DECKS[sanitizeSport(state.sport)] : null;
                const sqMap = {};
                if (deck) deck.squares.forEach((sq) => { sqMap[sq.id] = sq; });
                const labels = ev.winLine.map((i) => {
                    const v = p.card[i];
                    if (state.mode === 'classic') return ballLabel(v);
                    return v === 'FREE' ? 'FREE' : (sqMap[v]?.short || String(v).toUpperCase());
                });
                p.wins = (p.wins || 0) + 1;
                state.winner = {
                    playerId: pid,
                    name: p.name,
                    avatar: p.avatar || '🏈',
                    cardNum: p.cardNum || 1,
                    pattern: state.pattern,
                    lineIndices: ev.winLine,
                    labels,
                    callsCount: state.mode === 'classic' ? (state.called || []).length : (state.calledEvents || []).length,
                    at: Date.now()
                };
                state.nextDrawAt = 0;
                const storage = await saveRoom(roomCode, state);
                res.status(200).json(buildPublicPayload(state, storage, pid));
                return;
            }

            if (action === 'reset') {
                const fresh = emptyRoom(roomCode);
                fresh.mode = state.mode;
                fresh.sport = state.sport;
                fresh.pattern = state.pattern;
                fresh.holidayTheme = sanitizeHolidayTheme(state.holidayTheme);
                fresh.autoDrawSec = state.autoDrawSec;
                const storage = await saveRoom(roomCode, fresh);
                res.status(200).json(buildPublicPayload(fresh, storage, '', true));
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
