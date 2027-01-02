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

function sanitizeTeam(raw) {
    const s = String(raw || '').replace(/[^\w\s\-'&]/g, '').replace(/\s+/g, ' ').trim().toUpperCase().slice(0, 14);
    return s;
}

function emptyRoom(code) {
    return {
        room: code,
        updatedAt: Date.now(),
        phase: 'lobby', // 'lobby' | 'question' | 'reveal' | 'intermission' | 'podium'
        round: 0,
        totalRounds: 10,
        roundTheme: '',
        isDouble: false,
        isFinalWager: false,
        paused: false,
        pausedRemMs: 0,
        intermissionEndsAt: 0,
        gameId: 'g_' + Date.now().toString(36),
        hofRecordedForGame: '',
        fastestFinger: null,
        biggestMover: null,
        champion: null,
        question: null, // { qid, cat, diff, pts, q, opts, ans, fact, hint, logo, revealLogo, logoLbl, revealLbl, startedAt, durSec, isDouble, isFinalWager, roundTheme }
        players: {},    // { [id]: { id, name, avatar, team, score, streak, bestStreak, correct, answered, joinedAt, prevRank, used5050, lifeline5050Qid, hiddenOpts, lastQid, lastChoice, lastCorrect, lastDelta, lastBase, lastSpeed, lastStreakBonus, lastWager } }
        answers: {},    // { [playerId]: { qid, choice, answeredAt, changes } }
        wagers: {},     // { [playerId]: { qid, amount, lockedAt } }
        hallOfFame: []  // [{ name, avatar, team, wins, bestScore, lastWinAt }]
    };
}

function getHofListFromState(state) {
    return Array.isArray(state && state.hallOfFame) ? state.hallOfFame : [];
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

async function loadHof(code, fallbackArr) {
    const cfg = getKvConfig();
    if (cfg) {
        try {
            const j = await kvFetch(cfg, ['GET', `mbtrv:hof:${code}`]);
            if (j && typeof j.result === 'string' && j.result) {
                const parsed = JSON.parse(j.result);
                if (Array.isArray(parsed)) return parsed;
            }
        } catch (err) {}
    }
    if (!globalThis.__mbTriviaHof) globalThis.__mbTriviaHof = new Map();
    return globalThis.__mbTriviaHof.get(code) || (Array.isArray(fallbackArr) ? fallbackArr : []);
}

async function saveHof(code, list) {
    const clean = Array.isArray(list) ? list.slice(0, 12) : [];
    if (!globalThis.__mbTriviaHof) globalThis.__mbTriviaHof = new Map();
    globalThis.__mbTriviaHof.set(code, clean);
    const cfg = getKvConfig();
    if (cfg) {
        try {
            await kvFetch(cfg, ['SET', `mbtrv:hof:${code}`, JSON.stringify(clean)]);
        } catch (err) {}
    }
    return clean;
}

async function loadRoom(code) {
    const cfg = getKvConfig();
    if (cfg) {
        try {
            const j = await kvFetch(cfg, ['GET', `mbtrv:${code}`]);
            if (j && typeof j.result === 'string' && j.result) {
                const st = JSON.parse(j.result);
                if (!st.wagers) st.wagers = {};
                if (!Array.isArray(st.hallOfFame)) st.hallOfFame = await loadHof(code, []);
                return { state: st, storage: 'redis' };
            }
            const empty = emptyRoom(code);
            empty.hallOfFame = await loadHof(code, []);
            return { state: empty, storage: 'redis' };
        } catch (err) {
            // Fall through to memory cleanly if KV transiently fails
        }
    }
    const existing = globalThis.__mbTriviaRooms.get(code);
    if (existing) {
        if (!existing.wagers) existing.wagers = {};
        if (!Array.isArray(existing.hallOfFame)) existing.hallOfFame = await loadHof(code, []);
        return { state: existing, storage: 'memory' };
    }
    const empty = emptyRoom(code);
    empty.hallOfFame = await loadHof(code, []);
    return { state: empty, storage: 'memory' };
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
        team: p.team || '',
        score: p.score || 0,
        streak: p.streak || 0,
        bestStreak: p.bestStreak || 0,
        correct: p.correct || 0,
        answered: p.answered || 0,
        prevRank: p.prevRank || (idx + 1),
        lastDelta: p.lastDelta || 0,
        lastCorrect: p.lastCorrect === true ? true : (p.lastCorrect === false ? false : null),
        used5050: !!p.used5050,
        joinedAt: p.joinedAt || 0,
        lastQid: p.lastQid || null
    }));
}

function buildTeamsLeaderboard(fullLb) {
    const map = new Map();
    for (const p of fullLb) {
        const t = sanitizeTeam(p.team);
        if (!t) continue;
        let row = map.get(t);
        if (!row) {
            row = { team: t, score: 0, members: 0, correct: 0, answered: 0, lastDelta: 0 };
            map.set(t, row);
        }
        row.score += Number(p.score || 0);
        row.members += 1;
        row.correct += Number(p.correct || 0);
        row.answered += Number(p.answered || 0);
        row.lastDelta += Number(p.lastDelta || 0);
    }
    const out = Array.from(map.values()).map((r) => ({
        ...r,
        avgScore: r.members ? Math.round(r.score / r.members) : 0
    }));
    out.sort((a, b) => b.score - a.score || b.avgScore - a.avgScore || b.correct - a.correct);
    return out.map((r, i) => ({ rank: i + 1, ...r }));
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
    const isDouble = !!(q.isDouble || state.isDouble);
    const isFinalWager = !!(q.isFinalWager || state.isFinalWager);
    const mult = isDouble ? 2 : 1;
    const correctIdx = Number(q.ans);

    let fastest = null; // { name, avatar, delta, sec, ms }

    Object.values(state.players || {}).forEach((p) => {
        if (p.lastQid === q.qid) return; // Already scored this round
        p.prevRank = prevRankMap[p.id] || 0;
        const a = state.answers && state.answers[p.id];
        const wObj = state.wagers && state.wagers[p.id] && state.wagers[p.id].qid === q.qid ? state.wagers[p.id] : null;
        const used5050Here = p.lifeline5050Qid === q.qid;

        if (a && a.qid === q.qid) {
            p.answered = (p.answered || 0) + 1;
            p.lastChoice = a.choice;
            p.lastQid = q.qid;
            const elapsedMs = Math.max(0, Math.min(durMs, Number(a.answeredAt || (startedAt + durMs)) - startedAt));
            if (isFinalWager) {
                const maxW = Math.max(0, Number(p.score || 0));
                const rawW = wObj ? Number(wObj.amount || 0) : 0;
                const wager = Math.max(0, Math.min(maxW, Math.round(rawW)));
                p.lastWager = wager;
                if (Number(a.choice) === correctIdx) {
                    const gain = maxW === 0 ? basePts : wager;
                    p.score = maxW + gain;
                    p.correct = (p.correct || 0) + 1;
                    p.streak = (p.streak || 0) + 1;
                    p.bestStreak = Math.max(p.bestStreak || 0, p.streak);
                    p.lastCorrect = true;
                    p.lastDelta = gain;
                    p.lastBase = maxW === 0 ? basePts : wager;
                    p.lastSpeed = 0;
                    p.lastStreakBonus = 0;
                    if (!fastest || elapsedMs < fastest.ms) {
                        fastest = { name: p.name, avatar: p.avatar || '🏈', delta: gain, sec: Number((elapsedMs / 1000).toFixed(1)), ms: elapsedMs };
                    }
                } else {
                    p.score = Math.max(0, maxW - wager);
                    p.streak = 0;
                    p.lastCorrect = false;
                    p.lastDelta = -wager;
                    p.lastBase = 0;
                    p.lastSpeed = 0;
                    p.lastStreakBonus = 0;
                }
            } else if (Number(a.choice) === correctIdx) {
                const speedFrac = Math.max(0, Math.min(1, 1 - (elapsedMs / durMs)));
                const rawSpeed = Math.round((basePts * speedFrac) / 5) * 5;
                const speedAdj = used5050Here ? Math.round((rawSpeed * 0.5) / 5) * 5 : rawSpeed;
                const newStreak = (p.streak || 0) + 1;
                const streakBonus = newStreak >= 2 ? Math.min(250, (newStreak - 1) * 50) : 0;
                const effBase = basePts * mult;
                const effSpeed = speedAdj * mult;
                const delta = effBase + effSpeed + streakBonus;
                p.score = (p.score || 0) + delta;
                p.correct = (p.correct || 0) + 1;
                p.streak = newStreak;
                p.bestStreak = Math.max(p.bestStreak || 0, newStreak);
                p.lastCorrect = true;
                p.lastDelta = delta;
                p.lastBase = effBase;
                p.lastSpeed = effSpeed;
                p.lastStreakBonus = streakBonus;
                p.lastWager = 0;
                if (!fastest || elapsedMs < fastest.ms) {
                    fastest = { name: p.name, avatar: p.avatar || '🏈', delta, sec: Number((elapsedMs / 1000).toFixed(1)), ms: elapsedMs };
                }
            } else {
                p.streak = 0;
                p.lastCorrect = false;
                p.lastDelta = 0;
                p.lastBase = 0;
                p.lastSpeed = 0;
                p.lastStreakBonus = 0;
                p.lastWager = 0;
            }
        } else {
            // Did not answer this round — keep score (final wager forfeits wager only if locked)
            p.lastQid = q.qid;
            p.lastChoice = null;
            p.lastCorrect = null;
            p.lastBase = 0;
            p.lastSpeed = 0;
            p.lastStreakBonus = 0;
            if (isFinalWager && wObj && Number(wObj.amount || 0) > 0) {
                const maxW = Math.max(0, Number(p.score || 0));
                const wager = Math.max(0, Math.min(maxW, Math.round(Number(wObj.amount || 0))));
                p.score = Math.max(0, maxW - wager);
                p.lastDelta = -wager;
                p.lastWager = wager;
                p.lastCorrect = false;
                p.streak = 0;
            } else {
                p.lastDelta = 0;
                p.lastWager = 0;
            }
        }
    });

    // Compute Biggest Mover from rank changes
    const newLb = sortedLeaderboard(state);
    let mover = null;
    newLb.forEach((r) => {
        const gain = (r.prevRank || r.rank) - r.rank;
        if (gain > 0 && (!mover || gain > mover.gain || (gain === mover.gain && r.lastDelta > mover.delta))) {
            mover = { name: r.name, avatar: r.avatar || '🏈', gain, rank: r.rank, delta: r.lastDelta || 0 };
        }
    });
    state.fastestFinger = fastest ? { name: fastest.name, avatar: fastest.avatar, delta: fastest.delta, sec: fastest.sec } : null;
    state.biggestMover = mover ? { name: mover.name, avatar: mover.avatar, gain: mover.gain, rank: mover.rank } : null;
}

async function recordChampionToHof(roomCode, state) {
    const lb = sortedLeaderboard(state);
    if (!lb.length) return null;
    const champ = lb[0];
    if (!champ || (champ.score || 0) <= 0) return null;
    const gameId = String(state.gameId || 'default');
    if (state.hofRecordedForGame === gameId) return state.champion || champ;
    state.hofRecordedForGame = gameId;
    state.champion = { name: champ.name, avatar: champ.avatar, team: champ.team || '', score: champ.score, correct: champ.correct, bestStreak: champ.bestStreak };
    const hof = getHofListFromState(state).slice();
    const key = champ.name.toUpperCase();
    const existing = hof.find((e) => String(e.name || '').toUpperCase() === key);
    if (existing) {
        existing.wins = Number(existing.wins || 0) + 1;
        existing.bestScore = Math.max(Number(existing.bestScore || 0), Number(champ.score || 0));
        existing.avatar = champ.avatar || existing.avatar;
        if (champ.team) existing.team = champ.team;
        existing.lastWinAt = Date.now();
    } else {
        hof.push({
            name: champ.name,
            avatar: champ.avatar || '👑',
            team: champ.team || '',
            wins: 1,
            bestScore: Number(champ.score || 0),
            lastWinAt: Date.now()
        });
    }
    hof.sort((a, b) => (b.wins || 0) - (a.wins || 0) || (b.bestScore || 0) - (a.bestScore || 0) || (b.lastWinAt || 0) - (a.lastWinAt || 0));
    state.hallOfFame = await saveHof(roomCode, hof);
    return state.champion;
}

function buildPublicPayload(state, storage, playerId, includeHostPlayers = false) {
    const q = state.question;
    const now = Date.now();
    const isReveal = state.phase === 'reveal';
    const isQuestion = state.phase === 'question';
    const durMs = q ? Math.max(4000, Number(q.durSec || 10) * 1000) : 10000;
    const remainingMs = (q && isQuestion)
        ? (state.paused ? Math.max(0, Number(state.pausedRemMs || 0)) : Math.max(0, (Number(q.startedAt || now) + durMs) - now))
        : 0;
    const intermissionRemMs = (state.phase === 'intermission' && state.intermissionEndsAt)
        ? Math.max(0, Number(state.intermissionEndsAt) - now)
        : 0;

    let pubQ = null;
    const voteCounts = [0, 0, 0, 0];
    let answeredCount = 0;
    let wagersCount = 0;
    if (q) {
        Object.values(state.answers || {}).forEach((a) => {
            if (a && a.qid === q.qid) {
                answeredCount += 1;
                const c = Number(a.choice);
                if (c >= 0 && c <= 3) voteCounts[c] += 1;
            }
        });
        Object.values(state.wagers || {}).forEach((w) => {
            if (w && w.qid === q.qid) wagersCount += 1;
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
            durSec: q.durSec,
            isDouble: !!(q.isDouble || state.isDouble),
            isFinalWager: !!(q.isFinalWager || state.isFinalWager),
            roundTheme: q.roundTheme || state.roundTheme || ''
        };
        if (isReveal) {
            pubQ.ans = q.ans;
            pubQ.fact = q.fact || '';
            pubQ.revealLogo = q.revealLogo || q.logo || '';
            pubQ.revealLbl = q.revealLbl || q.logoLbl || '';
        }
    }

    const fullLb = sortedLeaderboard(state);
    const teamsLeaderboard = buildTeamsLeaderboard(fullLb);
    const votesPct = voteCounts.map((c) => answeredCount > 0 ? Math.round((c / answeredCount) * 100) : 0);
    const playersCount = fullLb.length;
    const allAnswered = isQuestion && playersCount > 0 && answeredCount >= playersCount;

    let me = null;
    if (playerId && state.players && state.players[playerId]) {
        const p = state.players[playerId];
        const lbEntry = fullLb.find((x) => x.id === playerId);
        const curAns = state.answers && state.answers[playerId];
        const myChoice = (q && curAns && curAns.qid === q.qid) ? curAns.choice : null;
        const curW = state.wagers && state.wagers[playerId];
        const myWager = (q && curW && curW.qid === q.qid) ? Number(curW.amount || 0) : null;
        const hiddenOpts = (q && p.lifeline5050Qid === q.qid && Array.isArray(p.hiddenOpts)) ? p.hiddenOpts : [];
        me = {
            id: p.id,
            name: p.name,
            avatar: p.avatar || '🏈',
            team: p.team || '',
            rank: lbEntry ? lbEntry.rank : fullLb.length,
            score: p.score || 0,
            streak: p.streak || 0,
            correct: p.correct || 0,
            answered: p.answered || 0,
            choice: myChoice,
            wager: myWager,
            used5050: !!p.used5050,
            used5050ThisQ: !!(q && p.lifeline5050Qid === q.qid),
            hiddenOpts,
            lastCorrect: isReveal ? (p.lastQid === q?.qid ? p.lastCorrect : null) : null,
            lastDelta: isReveal ? (p.lastQid === q?.qid ? (p.lastDelta || 0) : 0) : 0,
            lastBase: isReveal ? (p.lastBase || 0) : 0,
            lastSpeed: isReveal ? (p.lastSpeed || 0) : 0,
            lastStreakBonus: isReveal ? (p.lastStreakBonus || 0) : 0,
            lastWager: isReveal ? (p.lastWager || 0) : 0,
            changed: !!(curAns && q && curAns.qid === q.qid && (curAns.changes || 0) > 0),
            changes: (curAns && q && curAns.qid === q.qid) ? (curAns.changes || 0) : 0
        };
    }

    return {
        ok: true,
        room: state.room,
        storage,
        serverNow: now,
        phase: state.phase,
        round: state.round || 0,
        totalRounds: state.totalRounds || 10,
        roundTheme: state.roundTheme || '',
        isDouble: !!state.isDouble,
        isFinalWager: !!state.isFinalWager,
        paused: !!state.paused,
        pausedRemMs: state.paused ? Math.max(0, Number(state.pausedRemMs || 0)) : 0,
        intermissionEndsAt: state.intermissionEndsAt || 0,
        intermissionRemMs,
        remainingMs,
        playersCount,
        answeredCount,
        wagersCount,
        allAnswered,
        fastestFinger: isReveal ? (state.fastestFinger || null) : null,
        biggestMover: isReveal ? (state.biggestMover || null) : null,
        champion: state.champion || null,
        votes: isReveal ? votesPct : null,
        voteCounts: isReveal ? voteCounts : null,
        question: pubQ,
        leaderboard: fullLb.slice(0, 10).map(({ id, ...rest }) => rest),
        teamsLeaderboard: teamsLeaderboard.slice(0, 8),
        hallOfFame: getHofListFromState(state).slice(0, 10),
        ...(includeHostPlayers ? { hostPlayers: fullLb.slice(0, MAX_PLAYERS) } : {}),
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

const BAD_TRIVIA_TAG_RE = /video[-_]?games?|board[-_]?games?|card[-_]?games?|esports?|chess|tabletop|nintendo|pokemon|minecraft|film|movies|music|literature|comics|dnd|roleplaying/i;
const BAD_TRIVIA_TEXT_RE = /\b(video game|goomba|mario|zelda|pokemon|minecraft|fortnite|board game|monopoly|scrabble|chess|poker|blackjack|casino|card game|console|playstation|xbox|nintendo)\b/i;

const TRIVIA_CAT_MAP = {
    sports:      { api: 'sport_and_leisure',  label: 'SPORTS' },
    movies:      { api: 'film_and_tv',        label: 'MOVIES & TV' },
    music:       { api: 'music',              label: 'MUSIC' },
    pop_culture: { api: 'society_and_culture',label: 'POP CULTURE' },
    history:     { api: 'history',            label: 'HISTORY' },
    geography:   { api: 'geography',          label: 'GEOGRAPHY' },
    science:     { api: 'science',            label: 'SCIENCE' },
    food_drink:  { api: 'food_and_drink',     label: 'FOOD & DRINK' },
    general:     { api: 'general_knowledge',  label: 'GENERAL' }
};

function mapTriviaCat(tags, text, apiCat) {
    if (apiCat === 'film_and_tv') return 'MOVIES & TV';
    if (apiCat === 'music') return 'MUSIC';
    if (apiCat === 'society_and_culture') return 'POP CULTURE';
    if (apiCat === 'history') return 'HISTORY';
    if (apiCat === 'geography') return 'GEOGRAPHY';
    if (apiCat === 'science') return 'SCIENCE';
    if (apiCat === 'food_and_drink') return 'FOOD & DRINK';
    if (apiCat === 'general_knowledge') return 'GENERAL';
    const hay = `${(tags || []).join(' ')} ${text || ''}`.toLowerCase();
    if (/american[-_ ]football|\bnfl\b|super bowl|quarterback|touchdown/.test(hay)) return 'NFL';
    if (/\bbasketball\b|\bnba\b|\bwnba\b|slam dunk|three[- ]point/.test(hay)) return 'NBA';
    if (/\bbaseball\b|\bmlb\b|world series|home run|inning/.test(hay)) return 'MLB';
    if (/ice[-_ ]hockey|\bnhl\b|stanley cup/.test(hay)) return 'NHL';
    if (/\bgolf\b|\bpga\b|masters|birdie|albatross/.test(hay)) return 'GOLF';
    if (/\btennis\b|wimbledon|roland garros|grand slam/.test(hay)) return 'TENNIS';
    if (/motorsport|nascar|formula[-_ ]?1|\bf1\b|daytona|indy/.test(hay)) return 'NASCAR';
    if (/\bsoccer\b|premier league|fifa|world cup|uefa|champions league/.test(hay)) return 'SOCCER';
    if (/\bmma\b|\bufc\b|\bboxing\b|heavyweight/.test(hay)) return 'UFC';
    return 'SPORTS';
}

function shuffleArr(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
}

if (!globalThis.__mbCloudTriviaCacheByKey) globalThis.__mbCloudTriviaCacheByKey = {};

async function fetchCloudTriviaQuestions(limit = 30, rawCats = '') {
    const requestedKeys = String(rawCats || 'sports')
        .split(',')
        .map((x) => x.trim().toLowerCase())
        .filter((k) => !!TRIVIA_CAT_MAP[k]);
    const keys = requestedKeys.length ? Array.from(new Set(requestedKeys)).sort() : ['sports'];
    const cacheKey = keys.join(',');
    const sportsOnly = keys.length === 1 && keys[0] === 'sports';
    const apiCats = keys.map((k) => TRIVIA_CAT_MAP[k].api).join(',');

    const cache = globalThis.__mbCloudTriviaCacheByKey[cacheKey];
    if (cache && cache.questions.length >= 16 && (Date.now() - cache.t) < 15 * 60000) {
        return shuffleArr(cache.questions).slice(0, limit);
    }
    const want = Math.max(15, Math.min(40, Number(limit || 25)));
    const seen = new Set();
    const clean = [];
    const lgMap = {
        NFL: 'https://a.espncdn.com/i/teamlogos/leagues/500/nfl.png',
        NBA: 'https://a.espncdn.com/i/teamlogos/leagues/500/nba.png',
        MLB: 'https://a.espncdn.com/i/teamlogos/leagues/500/mlb.png',
        NHL: 'https://a.espncdn.com/i/teamlogos/leagues/500/nhl.png',
        UFC: 'https://a.espncdn.com/i/teamlogos/leagues/500/ufc.png'
    };
    for (let attempt = 0; attempt < 3 && clean.length < want; attempt++) {
        const r = await fetch(`https://the-trivia-api.com/v2/questions?categories=${encodeURIComponent(apiCats)}&limit=40`, {
            headers: { 'User-Agent': 'MonkeyBarTicker/1.0' }
        });
        if (!r.ok) break;
        const arr = await r.json();
        if (!Array.isArray(arr)) break;
        for (const item of arr) {
            if (clean.length >= 45) break;
            const qText = String(item?.question?.text || '').trim();
            const correct = String(item?.correctAnswer || '').trim();
            const wrong = Array.isArray(item?.incorrectAnswers) ? item.incorrectAnswers.map((x) => String(x || '').trim()).filter(Boolean) : [];
            const tags = Array.isArray(item?.tags) ? item.tags : [];
            const apiCat = String(item?.category || '').toLowerCase();
            if (!qText || !correct || wrong.length < 3 || qText.length > 145) continue;
            if (sportsOnly || apiCat === 'sport_and_leisure') {
                if (tags.some((t) => BAD_TRIVIA_TAG_RE.test(String(t)))) continue;
                if (BAD_TRIVIA_TEXT_RE.test(qText) || BAD_TRIVIA_TEXT_RE.test(correct)) continue;
            }
            const k = qText.toLowerCase();
            if (seen.has(k)) continue;
            seen.add(k);
            const opts = shuffleArr([correct, wrong[0], wrong[1], wrong[2]]);
            const ans = opts.indexOf(correct);
            const diffRaw = String(item?.difficulty || 'medium').toUpperCase();
            const diff = (diffRaw === 'EASY' || diffRaw === 'HARD') ? diffRaw : 'MEDIUM';
            const pts = diff === 'HARD' ? 500 : (diff === 'MEDIUM' ? 250 : 100);
            const cat = mapTriviaCat(tags, `${qText} ${correct}`, apiCat);
            const apiHint = String(item?.hint || '').trim();
            const apiFact = String(item?.explanation || '').trim();
            const words = correct.split(/\s+/).filter(Boolean).length;
            const firstCh = correct.replace(/[^A-Za-z0-9]/g, '').charAt(0).toUpperCase();
            const tagClue = tags
                .map((t) => String(t || ''))
                .filter((t) => /^(topic|region|decade|era|work):/i.test(t))
                .map((t) => t.replace(/^[^:]+:/, '').replace(/[-_]+/g, ' ').trim())
                .filter((t) => t && !correct.toLowerCase().includes(t.toLowerCase()))[0];
            const fallbackHint = tagClue
                ? `Clue: related to ${tagClue} (${firstCh ? `starts with "${firstCh}"` : `${words} word${words === 1 ? '' : 's'}`}).`
                : `${firstCh ? `Starts with "${firstCh}" • ` : ''}${words} word${words === 1 ? '' : 's'}.`;
            const hint = (apiHint || fallbackHint).slice(0, 200);
            const fact = (apiFact || `Correct answer: ${correct}.`).slice(0, 280);
            clean.push({
                id: `api:${String(item.id || clean.length)}`,
                cat,
                diff,
                pts,
                q: qText,
                opts,
                ans,
                hint,
                logo: lgMap[cat] || '',
                revealLogo: lgMap[cat] || '',
                logoLbl: cat,
                fact,
                source: 'the-trivia-api'
            });
        }
    }
    if (clean.length) {
        globalThis.__mbCloudTriviaCacheByKey[cacheKey] = { t: Date.now(), questions: clean };
    }
    return shuffleArr(clean).slice(0, limit);
}

module.exports = async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    if (req.method === 'OPTIONS') { res.status(204).end(); return; }

    try {
        if (req.method === 'GET') {
            const action = String((req.query && req.query.action) || 'state').toLowerCase();
            if (action === 'questions') {
                const lim = Math.max(5, Math.min(50, Number((req.query && req.query.limit) || 30)));
                const cats = String((req.query && req.query.categories) || 'sports');
                try {
                    const questions = await fetchCloudTriviaQuestions(lim, cats);
                    res.status(200).json({ ok: true, count: questions.length, categories: cats, questions });
                } catch (err) {
                    res.status(200).json({ ok: false, count: 0, questions: [], error: String(err && err.message ? err.message : err) });
                }
                return;
            }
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
                const validPhases = ['lobby', 'question', 'reveal', 'intermission', 'podium'];
                const phase = validPhases.includes(body.phase) ? body.phase : 'question';
                if (body.totalRounds !== undefined) {
                    const tr = Number(body.totalRounds);
                    state.totalRounds = (tr === 0 || (tr >= 3 && tr <= 30)) ? tr : 10;
                }
                if (body.roundTheme !== undefined) state.roundTheme = String(body.roundTheme || '').slice(0, 32);
                if (body.isDouble !== undefined) state.isDouble = !!body.isDouble;
                if (body.isFinalWager !== undefined) state.isFinalWager = !!body.isFinalWager;
                if (body.intermissionEndsAt !== undefined) state.intermissionEndsAt = Number(body.intermissionEndsAt || 0);
                if (body.paused !== undefined) state.paused = !!body.paused;
                if (body.pausedRemMs !== undefined) state.pausedRemMs = Math.max(0, Number(body.pausedRemMs || 0));

                if (body.question && body.question.qid) {
                    const incoming = body.question;
                    const isNewQ = !state.question || state.question.qid !== incoming.qid;
                    if (isNewQ) {
                        state.answers = {};
                        state.wagers = {};
                        state.fastestFinger = null;
                        state.biggestMover = null;
                        state.paused = false;
                        state.pausedRemMs = 0;
                        state.question = {
                            qid: String(incoming.qid).slice(0, 64),
                            cat: String(incoming.cat || 'SPORTS').slice(0, 20),
                            diff: String(incoming.diff || 'MEDIUM').slice(0, 14),
                            pts: Math.max(50, Math.min(1000, Number(incoming.pts || 100))),
                            q: String(incoming.q || '').slice(0, 220),
                            opts: Array.isArray(incoming.opts) ? incoming.opts.slice(0, 4).map((o) => String(o || '').slice(0, 80)) : [],
                            ans: Math.max(0, Math.min(3, Number(incoming.ans || 0))),
                            fact: String(incoming.fact || '').slice(0, 280),
                            hint: String(incoming.hint || '').slice(0, 200),
                            logo: String(incoming.logo || '').slice(0, 240),
                            revealLogo: String(incoming.revealLogo || '').slice(0, 240),
                            logoLbl: String(incoming.logoLbl || '').slice(0, 24),
                            revealLbl: String(incoming.revealLbl || '').slice(0, 24),
                            startedAt: Number(incoming.startedAt || Date.now()),
                            durSec: Math.max(5, Math.min(45, Number(incoming.durSec || 10))),
                            isDouble: !!(incoming.isDouble || body.isDouble),
                            isFinalWager: !!(incoming.isFinalWager || body.isFinalWager),
                            roundTheme: String(incoming.roundTheme || body.roundTheme || '').slice(0, 32)
                        };
                        state.isDouble = !!state.question.isDouble;
                        state.isFinalWager = !!state.question.isFinalWager;
                        state.roundTheme = state.question.roundTheme;
                    } else if (incoming.startedAt && !state.paused) {
                        state.question.startedAt = Number(incoming.startedAt);
                    }
                    state.round = Number(body.round || state.round || 1);
                } else if (phase === 'intermission' || phase === 'podium') {
                    if (body.round) state.round = Number(body.round);
                }
                // Restore players from TV host backup only if serverless instance cold-started empty
                if (Object.keys(state.players || {}).length === 0 && Array.isArray(body.knownPlayers) && body.knownPlayers.length) {
                    body.knownPlayers.slice(0, MAX_PLAYERS).forEach((kp) => {
                        const pid = sanitizePlayerId(kp && kp.id);
                        if (!pid) return;
                        state.players[pid] = {
                            id: pid,
                            name: sanitizeName(kp.name),
                            avatar: sanitizeAvatar(kp.avatar),
                            team: sanitizeTeam(kp.team),
                            score: Math.max(0, Number(kp.score || 0)),
                            streak: Math.max(0, Number(kp.streak || 0)),
                            bestStreak: Math.max(0, Number(kp.bestStreak || 0)),
                            correct: Math.max(0, Number(kp.correct || 0)),
                            answered: Math.max(0, Number(kp.answered || 0)),
                            joinedAt: Number(kp.joinedAt || Date.now()),
                            prevRank: Math.max(1, Number(kp.prevRank || 1)),
                            used5050: !!kp.used5050,
                            lifeline5050Qid: null,
                            hiddenOpts: [],
                            lastQid: kp.lastQid || null,
                            lastChoice: null,
                            lastCorrect: kp.lastCorrect === true ? true : (kp.lastCorrect === false ? false : null),
                            lastDelta: Number(kp.lastDelta || 0),
                            lastBase: 0, lastSpeed: 0, lastStreakBonus: 0, lastWager: 0
                        };
                    });
                }
                const prevPhase = state.phase;
                state.phase = phase;
                if (phase === 'reveal' && prevPhase !== 'reveal') {
                    state.paused = false;
                    state.pausedRemMs = 0;
                    scoreRound(state);
                }
                if (phase === 'podium' && prevPhase !== 'podium') {
                    await recordChampionToHof(roomCode, state);
                    try {
                        const { recordLoyaltyPoints } = require('./loyalty.js');
                        if (typeof recordLoyaltyPoints === 'function') {
                            const ranked = Object.values(state.players || {}).sort((a, b) => (b.score || 0) - (a.score || 0)).slice(0, 10);
                            for (let i = 0; i < ranked.length; i++) {
                                const pl = ranked[i];
                                if ((pl.score || 0) > 0) {
                                    await recordLoyaltyPoints({ room: roomCode, name: pl.name, avatar: pl.avatar, game: 'trivia', points: Math.min(5000, Math.round(pl.score)), isWin: i === 0 });
                                }
                            }
                        }
                    } catch (_) {}
                }
                const storage = await saveRoom(roomCode, state);
                res.status(200).json(buildPublicPayload(state, storage, '', true));
                return;
            }

            if (action === 'join') {
                const pid = sanitizePlayerId(body.playerId);
                if (!pid) { res.status(400).json({ ok: false, error: 'Missing playerId' }); return; }
                const name = sanitizeName(body.name);
                const avatar = sanitizeAvatar(body.avatar);
                const team = body.team !== undefined ? sanitizeTeam(body.team) : '';
                if (!state.players[pid]) {
                    if (Object.keys(state.players).length >= MAX_PLAYERS) {
                        res.status(400).json({ ok: false, error: 'Room is full' });
                        return;
                    }
                    state.players[pid] = {
                        id: pid, name, avatar, team,
                        score: 0, streak: 0, bestStreak: 0, correct: 0, answered: 0,
                        joinedAt: Date.now(), prevRank: Object.keys(state.players).length + 1,
                        used5050: false, lifeline5050Qid: null, hiddenOpts: [],
                        lastQid: null, lastChoice: null, lastCorrect: null, lastDelta: 0, lastWager: 0
                    };
                } else {
                    state.players[pid].name = name;
                    state.players[pid].avatar = avatar;
                    if (body.team !== undefined) state.players[pid].team = team;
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
                    res.status(200).json({ ...buildPublicPayload(state, 'memory', pid), ok: false, error: 'Question closed' });
                    return;
                }
                if (!(choice >= 0 && choice <= 3)) {
                    res.status(400).json({ ok: false, error: 'Invalid choice' });
                    return;
                }
                const p = state.players[pid];
                if (p.lifeline5050Qid === qid && Array.isArray(p.hiddenOpts) && p.hiddenOpts.includes(choice)) {
                    res.status(400).json({ ok: false, error: 'Choice eliminated by 50/50' });
                    return;
                }
                const prevAns = (state.answers[pid] && state.answers[pid].qid === qid) ? state.answers[pid] : null;
                if (!prevAns || Number(prevAns.choice) !== choice) {
                    state.answers[pid] = {
                        qid,
                        choice,
                        answeredAt: state.paused && state.question.durSec
                            ? (Number(state.question.startedAt || Date.now()) + Math.max(0, Number(state.question.durSec) * 1000 - Number(state.pausedRemMs || 0)))
                            : Date.now(),
                        changes: prevAns ? ((prevAns.changes || 0) + 1) : 0
                    };
                }
                const storage = await saveRoom(roomCode, state);
                res.status(200).json(buildPublicPayload(state, storage, pid));
                return;
            }

            if (action === 'wager') {
                const pid = sanitizePlayerId(body.playerId);
                const qid = String(body.qid || '');
                if (!pid || !state.players[pid]) {
                    res.status(400).json({ ok: false, error: 'Join the room first' });
                    return;
                }
                if (state.phase !== 'question' || !state.question || state.question.qid !== qid || !state.isFinalWager) {
                    res.status(200).json({ ...buildPublicPayload(state, 'memory', pid), ok: false, error: 'Wager closed' });
                    return;
                }
                const maxW = Math.max(0, Number(state.players[pid].score || 0));
                const amount = Math.max(0, Math.min(maxW, Math.round(Number(body.amount || 0))));
                if (!state.wagers) state.wagers = {};
                state.wagers[pid] = { qid, amount, lockedAt: Date.now() };
                const storage = await saveRoom(roomCode, state);
                res.status(200).json(buildPublicPayload(state, storage, pid));
                return;
            }

            if (action === 'lifeline') {
                const pid = sanitizePlayerId(body.playerId);
                const qid = String(body.qid || '');
                if (!pid || !state.players[pid]) {
                    res.status(400).json({ ok: false, error: 'Join the room first' });
                    return;
                }
                const p = state.players[pid];
                if (state.phase !== 'question' || !state.question || state.question.qid !== qid) {
                    res.status(200).json({ ...buildPublicPayload(state, 'memory', pid), ok: false, error: 'Question closed' });
                    return;
                }
                if (p.used5050 && p.lifeline5050Qid !== qid) {
                    res.status(200).json({ ...buildPublicPayload(state, 'memory', pid), ok: false, error: '50/50 already used this game' });
                    return;
                }
                if (p.lifeline5050Qid !== qid) {
                    const correctIdx = Number(state.question.ans);
                    const wrongs = [0, 1, 2, 3].filter((i) => i !== correctIdx);
                    // Deterministic pick so retries return the same 2 eliminated choices
                    const hash = (pid.length * 7 + qid.length * 13 + correctIdx) % wrongs.length;
                    const keepWrong = wrongs[hash];
                    p.hiddenOpts = wrongs.filter((i) => i !== keepWrong).slice(0, 2);
                    p.used5050 = true;
                    p.lifeline5050Qid = qid;
                }
                const storage = await saveRoom(roomCode, state);
                res.status(200).json(buildPublicPayload(state, storage, pid));
                return;
            }

            if (action === 'pause') {
                if (state.phase === 'question' && state.question && !state.paused) {
                    const durMs = Math.max(4000, Number(state.question.durSec || 10) * 1000);
                    state.pausedRemMs = Math.max(0, (Number(state.question.startedAt || Date.now()) + durMs) - Date.now());
                    state.paused = true;
                }
                const storage = await saveRoom(roomCode, state);
                res.status(200).json(buildPublicPayload(state, storage, '', true));
                return;
            }

            if (action === 'resume') {
                if (state.phase === 'question' && state.question && state.paused) {
                    const durMs = Math.max(4000, Number(state.question.durSec || 10) * 1000);
                    const rem = Math.max(0, Math.min(durMs, Number(state.pausedRemMs || 0)));
                    state.question.startedAt = Date.now() - (durMs - rem);
                    state.paused = false;
                    state.pausedRemMs = 0;
                }
                const storage = await saveRoom(roomCode, state);
                res.status(200).json(buildPublicPayload(state, storage, '', true));
                return;
            }

            if (action === 'end_game') {
                state.paused = false;
                state.pausedRemMs = 0;
                if (state.phase === 'question' && state.question) {
                    scoreRound(state);
                }
                state.phase = 'podium';
                await recordChampionToHof(roomCode, state);
                const storage = await saveRoom(roomCode, state);
                res.status(200).json(buildPublicPayload(state, storage, '', true));
                return;
            }

            if (action === 'reset') {
                const keptHof = getHofListFromState(state);
                state.players = {};
                state.answers = {};
                state.wagers = {};
                state.round = 0;
                state.roundTheme = '';
                state.isDouble = false;
                state.isFinalWager = false;
                state.paused = false;
                state.pausedRemMs = 0;
                state.intermissionEndsAt = 0;
                state.fastestFinger = null;
                state.biggestMover = null;
                state.champion = null;
                state.gameId = 'g_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
                state.hofRecordedForGame = '';
                state.phase = 'lobby';
                state.question = null;
                state.hallOfFame = keptHof;
                const storage = await saveRoom(roomCode, state);
                res.status(200).json(buildPublicPayload(state, storage, ''));
                return;
            }

            if (action === 'reset_hof') {
                state.hallOfFame = await saveHof(roomCode, []);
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
