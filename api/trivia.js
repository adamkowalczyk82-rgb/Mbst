// Vercel Serverless Function: Live Phone Trivia room state, scoring & leaderboard
// Zero npm dependencies. Uses Upstash Redis / Vercel KV REST API automatically when
// KV_REST_API_URL+KV_REST_API_TOKEN (or UPSTASH_REDIS_REST_URL+TOKEN) are set,
// and falls back seamlessly to warm in-memory room state otherwise.

const ROOM_TTL_SEC = 86400; // 24 hours
const MAX_PLAYERS = 80;
const ALLOWED_AVATARS = ['🏈', '🏀', '⚾', '🏒', '🍺', '🔥', '👑', '🐂', '🎯', '⚡', '🏆', '🦅', '🐺', '🎲', '⭐', '🥊'];

function getKvConfig() {
    const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '';
    const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '';
    return (url && token) ? { url: url.replace(/\/+$/, ''), token } : null;
}

if (!globalThis.__mbTriviaRooms) globalThis.__mbTriviaRooms = new Map();

function sanitizeRoom(raw) {
    const s = String(raw || 'MB82').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    return s || 'MB82';
}

function sanitizeName(raw) {
    const s = String(raw || '').replace(/[^\w\s\-'&.!]/g, '').replace(/\s+/g, ' ').trim().slice(0, 14);
    return s || 'PLAYER';
}

function sanitizePlayerId(raw) {
    const s = String(raw || '').replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, 48);
    return s || '';
}

function sanitizeAvatar(raw) {
    const s = String(raw || '').trim();
    return ALLOWED_AVATARS.includes(s) ? s : '🏈';
}

function emptyRoom(code) {
    return {
        room: code,
        updatedAt: Date.now(),
        phase: 'lobby', // 'lobby' | 'question' | 'reveal'
        round: 0,
        question: null, // { qid, cat, diff, pts, q, opts, ans, fact, hint, logo, revealLogo, logoLbl, revealLbl, startedAt, durSec }
        players: {},    // { [id]: { id, name, avatar, score, streak, bestStreak, correct, answered, joinedAt, prevRank, lastQid, lastChoice, lastCorrect, lastDelta, lastBase, lastSpeed, lastStreakBonus } }
        answers: {}     // { [playerId]: { qid, choice, answeredAt, scored } }
    };
}

async function kvFetch(cfg, args) {
    const res = await fetch(cfg.url, {
        method: 'POST',
        headers: {
            'Authorization': `Bearer ${cfg.token}`,
            'Content-Type': 'application/json'
        },
        body: JSON.stringify(args)
    });
    if (!res.ok) throw new Error(`KV HTTP ${res.status}`);
    return res.json();
}

async function loadRoom(code) {
    const cfg = getKvConfig();
    if (cfg) {
        try {
            const j = await kvFetch(cfg, ['GET', `mbtrv:${code}`]);
            if (j && typeof j.result === 'string' && j.result) {
                return { state: JSON.parse(j.result), storage: 'redis' };
            }
            return { state: emptyRoom(code), storage: 'redis' };
        } catch (err) {
            // Fall through to memory cleanly if KV transiently fails
        }
    }
    const existing = globalThis.__mbTriviaRooms.get(code);
    return { state: existing ? existing : emptyRoom(code), storage: 'memory' };
}

async function saveRoom(code, state) {
    state.updatedAt = Date.now();
    // Prune stale in-memory rooms (> 24h)
    const now = state.updatedAt;
    for (const [k, v] of globalThis.__mbTriviaRooms.entries()) {
        if (!v || (now - (v.updatedAt || 0)) > ROOM_TTL_SEC * 1000) globalThis.__mbTriviaRooms.delete(k);
    }
    globalThis.__mbTriviaRooms.set(code, state);

    const cfg = getKvConfig();
    if (cfg) {
        try {
            await kvFetch(cfg, ['SET', `mbtrv:${code}`, JSON.stringify(state), 'EX', ROOM_TTL_SEC]);
            return 'redis';
        } catch (err) {
            return 'memory';
        }
    }
    return 'memory';
}

function sortedLeaderboard(state) {
    const list = Object.values(state.players || {});
    list.sort((a, b) =>
        (b.score || 0) - (a.score || 0) ||
        (b.correct || 0) - (a.correct || 0) ||
        (b.bestStreak || 0) - (a.bestStreak || 0) ||
        (a.joinedAt || 0) - (b.joinedAt || 0)
    );
    return list.map((p, idx) => ({
        rank: idx + 1,
        id: p.id,
        name: p.name,
        avatar: p.avatar || '🏈',
        score: p.score || 0,
        streak: p.streak || 0,
        bestStreak: p.bestStreak || 0,
        correct: p.correct || 0,
        answered: p.answered || 0,
        prevRank: p.prevRank || (idx + 1),
        lastDelta: p.lastDelta || 0,
        lastCorrect: p.lastCorrect === true ? true : (p.lastCorrect === false ? false : null)
    }));
}

function scoreRound(state) {
    const q = state.question;
    if (!q || !q.qid) return;
    const prevLb = sortedLeaderboard(state);
    const prevRankMap = {};
    prevLb.forEach((r) => { prevRankMap[r.id] = r.rank; });

    const durMs = Math.max(4000, Number(q.durSec || 10) * 1000);
    const startedAt = Number(q.startedAt || Date.now());
    const basePts = Number(q.pts || 100);
    const correctIdx = Number(q.ans);

    Object.values(state.players || {}).forEach((p) => {
        if (p.lastQid === q.qid) return; // Already scored this round
        p.prevRank = prevRankMap[p.id] || 0;
        const a = state.answers && state.answers[p.id];
        if (a && a.qid === q.qid) {
            p.answered = (p.answered || 0) + 1;
            p.lastChoice = a.choice;
            p.lastQid = q.qid;
            if (Number(a.choice) === correctIdx) {
                const elapsedMs = Math.max(0, Math.min(durMs, Number(a.answeredAt || (startedAt + durMs)) - startedAt));
                const speedFrac = Math.max(0, Math.min(1, 1 - (elapsedMs / durMs)));
                const speedBonus = Math.round((basePts * speedFrac) / 5) * 5;
                const newStreak = (p.streak || 0) + 1;
                const streakBonus = newStreak >= 2 ? Math.min(250, (newStreak - 1) * 50) : 0;
                const delta = basePts + speedBonus + streakBonus;
                p.score = (p.score || 0) + delta;
                p.correct = (p.correct || 0) + 1;
                p.streak = newStreak;
                p.bestStreak = Math.max(p.bestStreak || 0, newStreak);
                p.lastCorrect = true;
                p.lastDelta = delta;
                p.lastBase = basePts;
                p.lastSpeed = speedBonus;
                p.lastStreakBonus = streakBonus;
            } else {
                p.streak = 0;
                p.lastCorrect = false;
                p.lastDelta = 0;
                p.lastBase = 0;
                p.lastSpeed = 0;
                p.lastStreakBonus = 0;
            }
        } else {
            // Did not answer this round — keep score, reset last round delta
            p.lastQid = q.qid;
            p.lastChoice = null;
            p.lastCorrect = null;
            p.lastDelta = 0;
            p.lastBase = 0;
            p.lastSpeed = 0;
            p.lastStreakBonus = 0;
        }
    });
}

function buildPublicPayload(state, storage, playerId) {
    const q = state.question;
    const now = Date.now();
    const isReveal = state.phase === 'reveal';
    const isQuestion = state.phase === 'question';
    const durMs = q ? Math.max(4000, Number(q.durSec || 10) * 1000) : 10000;
    const remainingMs = (q && isQuestion) ? Math.max(0, (Number(q.startedAt || now) + durMs) - now) : 0;

    let pubQ = null;
    const voteCounts = [0, 0, 0, 0];
    let answeredCount = 0;
    if (q) {
        Object.values(state.answers || {}).forEach((a) => {
            if (a && a.qid === q.qid) {
                answeredCount += 1;
                const c = Number(a.choice);
                if (c >= 0 && c <= 3) voteCounts[c] += 1;
            }
        });
        pubQ = {
            qid: q.qid,
            cat: q.cat,
            diff: q.diff,
            pts: q.pts,
            q: q.q,
            opts: q.opts,
            hint: (isReveal || remainingMs <= 5500) ? (q.hint || '') : '',
            logo: q.logo || '',
            logoLbl: q.logoLbl || '',
            startedAt: q.startedAt,
            durSec: q.durSec
        };
        if (isReveal) {
            pubQ.ans = q.ans;
            pubQ.fact = q.fact || '';
            pubQ.revealLogo = q.revealLogo || q.logo || '';
            pubQ.revealLbl = q.revealLbl || q.logoLbl || '';
        }
    }

    const fullLb = sortedLeaderboard(state);
    const votesPct = voteCounts.map((c) => answeredCount > 0 ? Math.round((c / answeredCount) * 100) : 0);

    let me = null;
    if (playerId && state.players && state.players[playerId]) {
        const p = state.players[playerId];
        const lbEntry = fullLb.find((x) => x.id === playerId);
        const curAns = state.answers && state.answers[playerId];
        const myChoice = (q && curAns && curAns.qid === q.qid) ? curAns.choice : null;
        me = {
            id: p.id,
            name: p.name,
            avatar: p.avatar || '🏈',
            rank: lbEntry ? lbEntry.rank : fullLb.length,
            score: p.score || 0,
            streak: p.streak || 0,
            correct: p.correct || 0,
            answered: p.answered || 0,
            choice: myChoice,
            lastCorrect: isReveal ? (p.lastQid === q?.qid ? p.lastCorrect : null) : null,
            lastDelta: isReveal ? (p.lastQid === q?.qid ? (p.lastDelta || 0) : 0) : 0,
            lastBase: isReveal ? (p.lastBase || 0) : 0,
            lastSpeed: isReveal ? (p.lastSpeed || 0) : 0,
            lastStreakBonus: isReveal ? (p.lastStreakBonus || 0) : 0
        };
    }

    return {
        ok: true,
        room: state.room,
        storage,
        serverNow: now,
        phase: state.phase,
        round: state.round || 0,
        remainingMs,
        playersCount: fullLb.length,
        answeredCount,
        votes: isReveal ? votesPct : null,
        voteCounts: isReveal ? voteCounts : null,
        question: pubQ,
        leaderboard: fullLb.slice(0, 10).map(({ id, ...rest }) => rest),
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
            if (data.length > 32768) { req.destroy(); resolve({}); }
        });
        req.on('end', () => {
            try { resolve(data ? JSON.parse(data) : {}); } catch { resolve({}); }
        });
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

            if (action === 'host_sync') {
                const phase = (body.phase === 'reveal' || body.phase === 'lobby') ? body.phase : 'question';
                if (body.question && body.question.qid) {
                    const incoming = body.question;
                    const isNewQ = !state.question || state.question.qid !== incoming.qid;
                    if (isNewQ) {
                        state.answers = {};
                        state.question = {
                            qid: String(incoming.qid).slice(0, 64),
                            cat: String(incoming.cat || 'SPORTS').slice(0, 20),
                            diff: String(incoming.diff || 'MEDIUM').slice(0, 14),
                            pts: Math.max(50, Math.min(1000, Number(incoming.pts || 100))),
                            q: String(incoming.q || '').slice(0, 220),
                            opts: Array.isArray(incoming.opts) ? incoming.opts.slice(0, 4).map((o) => String(o || '').slice(0, 80)) : [],
                            ans: Math.max(0, Math.min(3, Number(incoming.ans || 0))),
                            fact: String(incoming.fact || '').slice(0, 240),
                            hint: String(incoming.hint || '').slice(0, 160),
                            logo: String(incoming.logo || '').slice(0, 240),
                            revealLogo: String(incoming.revealLogo || '').slice(0, 240),
                            logoLbl: String(incoming.logoLbl || '').slice(0, 24),
                            revealLbl: String(incoming.revealLbl || '').slice(0, 24),
                            startedAt: Number(incoming.startedAt || Date.now()),
                            durSec: Math.max(5, Math.min(30, Number(incoming.durSec || 10)))
                        };
                    }
                    state.round = Number(body.round || state.round || 1);
                }
                const prevPhase = state.phase;
                state.phase = phase;
                if (phase === 'reveal' && prevPhase !== 'reveal') {
                    scoreRound(state);
                }
                const storage = await saveRoom(roomCode, state);
                res.status(200).json(buildPublicPayload(state, storage, ''));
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
                        score: 0, streak: 0, bestStreak: 0, correct: 0, answered: 0,
                        joinedAt: Date.now(), prevRank: Object.keys(state.players).length + 1,
                        lastQid: null, lastChoice: null, lastCorrect: null, lastDelta: 0
                    };
                } else {
                    state.players[pid].name = name;
                    state.players[pid].avatar = avatar;
                }
                const storage = await saveRoom(roomCode, state);
                res.status(200).json(buildPublicPayload(state, storage, pid));
                return;
            }

            if (action === 'answer') {
                const pid = sanitizePlayerId(body.playerId);
                const qid = String(body.qid || '');
                const choice = Number(body.choice);
                if (!pid || !state.players[pid]) {
                    res.status(400).json({ ok: false, error: 'Join the room first' });
                    return;
                }
                if (state.phase !== 'question' || !state.question || state.question.qid !== qid) {
                    res.status(200).json({ ok: false, error: 'Question closed', ...buildPublicPayload(state, 'memory', pid) });
                    return;
                }
                if (!(choice >= 0 && choice <= 3)) {
                    res.status(400).json({ ok: false, error: 'Invalid choice' });
                    return;
                }
                if (!state.answers[pid] || state.answers[pid].qid !== qid) {
                    state.answers[pid] = {
                        qid,
                        choice,
                        answeredAt: Date.now()
                    };
                }
                const storage = await saveRoom(roomCode, state);
                res.status(200).json(buildPublicPayload(state, storage, pid));
                return;
            }

            if (action === 'reset') {
                state.players = {};
                state.answers = {};
                state.round = 0;
                state.phase = 'lobby';
                state.question = null;
                const storage = await saveRoom(roomCode, state);
                res.status(200).json(buildPublicPayload(state, storage, ''));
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
