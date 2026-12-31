// Vercel Serverless Function: MONKEY BAR Arcade Games Hub
// Supports: squares, pickem, ou, survivor, hilow, tune, keno, polls, derby, wheel
// Zero npm dependencies. Uses Upstash Redis / Vercel KV REST API automatically when
// KV_REST_API_URL+KV_REST_API_TOKEN (or UPSTASH_REDIS_REST_URL+TOKEN) are set,
// with warm in-memory fallback + TV hostPlayers backup recovery.

const ROOM_TTL_SEC = 86400;
const MAX_PLAYERS = 80;
const ALLOWED_GAMES = ['squares', 'pickem', 'ou', 'survivor', 'hilow', 'tune', 'keno', 'polls', 'derby', 'wheel'];
const ALLOWED_AVATARS = ['🏈', '🏀', '⚾', '🏒', '🍺', '🔥', '👑', '🐂', '🎯', '⚡', '🏆', '🦅', '🐺', '🎲', '⭐', '🥊'];

const HILOW_DECK = [
    { id: 'hr_sosa', cat: 'MLB CAREER HR', left: { name: 'Sammy Sosa', sub: 'CHC • 1989–2007', val: 609 }, right: { name: 'Ken Griffey Jr.', sub: 'SEA/CIN • 1989–2010', val: 630 } },
    { id: 'hr_ruth', cat: 'MLB CAREER HR', left: { name: 'Babe Ruth', sub: 'NYY • 1914–1935', val: 714 }, right: { name: 'Albert Pujols', sub: 'STL/LAA • 2001–2022', val: 703 } },
    { id: 'hr_thomas', cat: 'MLB CAREER HR', left: { name: 'Frank Thomas', sub: 'CWS • 1990–2008', val: 521 }, right: { name: 'David Ortiz', sub: 'BOS • 1997–2016', val: 541 } },
    { id: 'nba_mj', cat: 'NBA CAREER PTS', left: { name: 'Michael Jordan', sub: 'CHI • 15 Seasons', val: 32292 }, right: { name: 'Kobe Bryant', sub: 'LAL • 20 Seasons', val: 33643 } },
    { id: 'nba_pip', cat: 'NBA CAREER PTS', left: { name: 'Scottie Pippen', sub: 'CHI • 17 Seasons', val: 18940 }, right: { name: 'Charles Barkley', sub: 'PHI/PHX • 16 Seasons', val: 23757 } },
    { id: 'nba_curry', cat: 'NBA CAREER 3PM', left: { name: 'Ray Allen', sub: 'MIL/BOS/MIA', val: 2973 }, right: { name: 'Stephen Curry', sub: 'GSW • All-Time #1', val: 3900 } },
    { id: 'nfl_payton', cat: 'NFL RUSH YARDS', left: { name: 'Walter Payton', sub: 'CHI • 1975–1987', val: 16726 }, right: { name: 'Barry Sanders', sub: 'DET • 1989–1998', val: 15269 } },
    { id: 'nfl_brady', cat: 'NFL PASSING TD', left: { name: 'Peyton Manning', sub: 'IND/DEN', val: 539 }, right: { name: 'Tom Brady', sub: 'NE/TB', val: 649 } },
    { id: 'nfl_rice', cat: 'NFL RECEIVING YDS', left: { name: 'Randy Moss', sub: 'MIN/NE', val: 15292 }, right: { name: 'Larry Fitzgerald', sub: 'ARI', val: 17492 } },
    { id: 'nhl_gretz', cat: 'NHL CAREER GOALS', left: { name: 'Wayne Gretzky', sub: 'EDM/LA', val: 894 }, right: { name: 'Gordie Howe', sub: 'DET', val: 801 } },
    { id: 'nhl_kane', cat: 'NHL CAREER PTS', left: { name: 'Patrick Kane', sub: 'CHI/DET', val: 1300 }, right: { name: 'Jonathan Toews', sub: 'CHI', val: 883 } },
    { id: 'sb_wins', cat: 'SUPER BOWL WINS', left: { name: 'Pittsburgh Steelers', sub: 'Franchise Total', val: 6 }, right: { name: 'Dallas Cowboys', sub: 'Franchise Total', val: 5 } },
    { id: 'mlb_ws', cat: 'WORLD SERIES TITLES', left: { name: 'Chicago Cubs', sub: 'Franchise Total', val: 3 }, right: { name: 'Chicago White Sox', sub: 'Franchise Total', val: 3 } },
    { id: 'nba_rings', cat: 'NBA TITLES', left: { name: 'Chicago Bulls', sub: 'Franchise Total', val: 6 }, right: { name: 'San Antonio Spurs', sub: 'Franchise Total', val: 5 } }
];

const PICKEM_DECK = [
    { id: 'pk1', cat: 'NFL LIVE PROP', q: 'How does the NEXT scoring drive end?', opts: ['Touchdown', 'Field Goal', 'Turnover / Safety', 'Punt'] },
    { id: 'pk2', cat: 'FOOTBALL PROP', q: 'Which team scores NEXT?', opts: ['Away Team', 'Home Team', 'No Score This Qtr', 'Def / ST Score'] },
    { id: 'pk3', cat: 'NBA LIVE PROP', q: 'Next basket in the game?', opts: ['3-Pointer', 'Layup / Dunk', 'Mid-Range Jumper', 'Free Throw'] },
    { id: 'pk4', cat: 'MLB LIVE PROP', q: 'Result of the NEXT plate appearance?', opts: ['Strikeout', 'Base Hit', 'Walk / HBP', 'Out in Play'] },
    { id: 'pk5', cat: 'NHL LIVE PROP', q: 'What happens FIRST in this period?', opts: ['Power Play', 'Goal Scored', 'Icing Call', 'Timeout / Fight'] },
    { id: 'pk6', cat: 'GAME NIGHT PROP', q: 'Who wins the final quarter / period?', opts: ['Away by 5+', 'Away by 1–4', 'Home by 1–4', 'Home by 5+'] }
];

const OU_DECK = [
    { id: 'ou1', cat: 'NFL PASSING', label: 'QB Passing Yards', line: 249.5, note: 'Season avg: 238 yds' },
    { id: 'ou2', cat: 'NFL GAME TOTAL', label: 'Combined Points Scored', line: 44.5, note: 'Both teams combined' },
    { id: 'ou3', cat: 'NBA SCORING', label: 'Team Leading Scorer PTS', line: 27.5, note: 'Includes OT' },
    { id: 'ou4', cat: 'NBA GAME TOTAL', label: 'Combined Total Points', line: 221.5, note: 'Live pace: ~219' },
    { id: 'ou5', cat: 'NHL SHOTS', label: 'Total Goals Scored', line: 5.5, note: 'Regulation + OT' },
    { id: 'ou6', cat: 'MLB STRIKEOUTS', label: 'Starting Pitcher Ks', line: 6.5, note: 'Regular starter line' },
    { id: 'ou7', cat: 'CHICAGO CLASSIC', label: 'Bears TD Passes Today', line: 1.5, note: 'Passing TDs only' },
    { id: 'ou8', cat: 'HOOPS CLASSIC', label: 'Total Made 3-Pointers', line: 24.5, note: 'Both teams combined' }
];

const SURVIVOR_MATCHUPS = [
    { id: 'sv1', league: 'NFL', away: 'CHI', home: 'GB' },
    { id: 'sv2', league: 'NFL', away: 'KC', home: 'BUF' },
    { id: 'sv3', league: 'NFL', away: 'DET', home: 'MIN' },
    { id: 'sv4', league: 'NFL', away: 'PHI', home: 'DAL' },
    { id: 'sv5', league: 'NBA', away: 'CHI', home: 'MIL' },
    { id: 'sv6', league: 'NHL', away: 'CHI', home: 'STL' }
];

const TUNE_DECK = [
    { id: 'tn1', cat: 'HOCKEY GOAL SONG', clue: 'Famous Chicago arena goal horn anthem ("Da-da-da, da-da-da-da!")', opts: ['Chelsea Dagger', 'Zombie Nation', 'Brass Bonanza', 'Hey Baby'], ans: 0, tempo: 150, notes: [392, 392, 440, 392, 523, 494, 392, 440] },
    { id: 'tn2', cat: 'NBA INTRO CLASSIC', clue: 'Iconic United Center 90s laser-show player intro instrumental', opts: ['Sirius (Alan Parsons)', 'Rock & Roll Pt 2', 'Sandstorm', 'We Will Rock You'], ans: 0, tempo: 112, notes: [294, 294, 440, 294, 440, 392, 349, 330] },
    { id: 'tn3', cat: 'MLB 7TH INNING', clue: 'Sung by Harry Caray at Wrigley Field every 7th-inning stretch', opts: ['Take Me Out to the Ball Game', 'Sweet Caroline', 'Go Cubs Go', 'Centerfield'], ans: 0, tempo: 165, notes: [262, 523, 440, 392, 330, 392, 294, 262] },
    { id: 'tn4', cat: 'NFL FIGHT SONG', clue: '"Down the field for..." — played after every Bears touchdown', opts: ['Bear Down, Chicago Bears', 'Fly Eagles Fly', 'Hail to the Victors', 'Bang on the Drum'], ans: 0, tempo: 140, notes: [392, 440, 494, 523, 523, 392, 440, 494] },
    { id: 'tn5', cat: 'STADIUM HYPE', clue: 'Stomp-stomp-clap arena anthem by Queen', opts: ['We Will Rock You', 'Seven Nation Army', 'Crazy Train', 'Thunderstruck'], ans: 0, tempo: 100, notes: [196, 196, 392, 196, 196, 392, 330, 294] },
    { id: 'tn6', cat: 'ARENA RIFF', clue: 'Bass-line chant heard at every college football & soccer stadium', opts: ['Seven Nation Army', 'Welcome to the Jungle', 'Eye of the Tiger', 'Jump Around'], ans: 0, tempo: 120, notes: [330, 330, 392, 330, 294, 262, 247, 262] },
    { id: 'tn7', cat: 'SOX WALK-OUT', clue: 'AC/DC lightning-bolt intro blasted at Guaranteed Rate Field', opts: ['Thunderstruck', 'Back in Black', 'Enter Sandman', 'Iron Man'], ans: 0, tempo: 138, notes: [494, 330, 440, 330, 494, 330, 440, 330] },
    { id: 'tn8', cat: 'HOLIDAY ANTHEM', clue: 'Classic upbeat bell-ringing sleigh-ride crowd favorite', opts: ['Jingle Bells', 'Silent Night', 'Auld Lang Syne', 'Deck the Halls'], ans: 0, tempo: 150, notes: [330, 330, 330, 330, 330, 330, 330, 392] }
];

const POLL_DECK = [
    { id: 'pl1', q: 'Best stadium food at the game?', opts: ['Chicago Hot Dog', 'Loaded Nachos', 'Giant Soft Pretzel', 'Garlic Fries'] },
    { id: 'pl2', q: 'Greatest Chicago sports dynasty?', opts: ['90s Bulls', '2010s Blackhawks', '85 Bears', '2016 Cubs'] },
    { id: 'pl3', q: 'Best bar watch-party drink?', opts: ['Ice Cold Draft', 'Bloody Mary', 'Old Fashioned', 'Domestic Pitcher'] },
    { id: 'pl4', q: 'Most painful playoff heartbreak?', opts: ['Double Doink', 'Bartman Game', 'D-Rose Injury', 'OT Game 7 Loss'] },
    { id: 'pl5', q: 'Best sport to watch live at a bar?', opts: ['NFL Sundays', 'March Madness', 'Playoff Hockey', 'World Series'] }
];

const DERBY_HORSES = [
    { id: 0, name: 'WINDY CITY', color: '#dc2626', num: 1, odds: '3-1' },
    { id: 1, name: 'SOLDIER FIELD', color: '#ea580c', num: 2, odds: '4-1' },
    { id: 2, name: 'GOLD COAST', color: '#eab308', num: 3, odds: '5-1' },
    { id: 3, name: 'WRIGLEY IVY', color: '#16a34a', num: 4, odds: '6-1' },
    { id: 4, name: 'LAKEFRONT', color: '#0284c7', num: 5, odds: '7-1' },
    { id: 5, name: 'MADHOUSE', color: '#7c3aed', num: 6, odds: '8-1' },
    { id: 6, name: 'SOUTH SIDE', color: '#475569', num: 7, odds: '10-1' },
    { id: 7, name: 'MIDNIGHT BAR', color: '#db2777', num: 8, odds: '12-1' }
];

const DEFAULT_WHEEL_SLICES = [
    { label: 'FREE APP', color: '#dc2626' },
    { label: '$2 OFF DRAFT', color: '#15803d' },
    { label: 'HOUSE SHOT', color: '#ca8a04' },
    { label: 'SPIN AGAIN', color: '#2563eb' },
    { label: '50% OFF TAB', color: '#7c3aed' },
    { label: 'FREE WINGS', color: '#ea580c' },
    { label: 'BAR MERCH', color: '#0f766e' },
    { label: 'HIGH FIVE', color: '#475569' }
];

const ALLOWED_HOLIDAYS = ['', 'xmas', 'tgiv', 'nye', 'stpat', 'halloween', 'july4', 'patriotic', 'sb', 'worldseries', 'nbafinals', 'stanleycup', 'marchmadness', 'opening'];

function getKvConfig() {
    const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '';
    const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '';
    return (url && token) ? { url: url.replace(/\/+$/, ''), token } : null;
}

if (!globalThis.__mbGamesRooms) globalThis.__mbGamesRooms = new Map();

function sanitizeRoom(raw) { return String(raw || 'MB82').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) || 'MB82'; }
function sanitizeGame(raw) { const g = String(raw || 'squares').toLowerCase().trim(); return ALLOWED_GAMES.includes(g) ? g : 'squares'; }
function sanitizeName(raw) { return String(raw || '').replace(/[^\w\s\-'&.!]/g, '').replace(/\s+/g, ' ').trim().slice(0, 14) || 'PLAYER'; }
function sanitizePid(raw) { return String(raw || '').replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, 48); }
function sanitizeAva(raw) { const s = String(raw || '').trim(); return ALLOWED_AVATARS.includes(s) ? s : '🏈'; }
function sanitizeHol(raw) { const s = String(raw || '').toLowerCase().trim(); return s === 'finalfour' ? 'marchmadness' : (ALLOWED_HOLIDAYS.includes(s) ? s : ''); }

function shuffleDigits() {
    const a = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
    for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
}

function emptyRoom(code) {
    return {
        room: code,
        updatedAt: Date.now(),
        activeGame: 'squares',
        enabledGames: ['trivia', 'bingo', ...ALLOWED_GAMES],
        holidayTheme: '',
        round: 1,
        players: {},
        // Per-game live state
        squares: {
            awayLabel: 'AWAY', homeLabel: 'HOME', awayScore: 0, homeScore: 0,
            locked: false, cols: null, rows: null,
            cells: {}, // "r,c" -> { pid, name, avatar }
            winners: [] // [{ label: 'Q1', awayDigit, homeDigit, cell, name, avatar }]
        },
        pickem: { idx: 0, locked: false, revealed: false, answerIdx: -1, q: PICKEM_DECK[0], votes: {} },
        ou: { idx: 0, locked: false, revealed: false, outcome: '', item: OU_DECK[0], votes: {} },
        survivor: { round: 1, locked: false, revealed: false, matchups: SURVIVOR_MATCHUPS, picks: {}, eliminated: [], results: {} },
        hilow: { idx: 0, locked: false, revealed: false, card: HILOW_DECK[0], votes: {}, eliminated: [] },
        tune: { idx: 0, locked: false, revealed: false, q: TUNE_DECK[0], votes: {}, openedAt: Date.now() },
        keno: { round: 1, phase: 'picking', drawn: [], picks: {} },
        polls: { idx: 0, closed: false, q: POLL_DECK[0], votes: {} },
        derby: { round: 1, phase: 'betting', horses: DERBY_HORSES, bets: {}, order: [], winnerIdx: -1 },
        wheel: { slices: DEFAULT_WHEEL_SLICES, lastIdx: -1, spins: 0, targetAngle: 0 }
    };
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
            const j = await kvFetch(cfg, ['GET', `mbgames:${code}`]);
            if (j && typeof j.result === 'string' && j.result) return { state: JSON.parse(j.result), storage: 'redis' };
            return { state: emptyRoom(code), storage: 'redis' };
        } catch (_) {}
    }
    return { state: globalThis.__mbGamesRooms.get(code) || emptyRoom(code), storage: 'memory' };
}

async function saveRoom(code, state) {
    state.updatedAt = Date.now();
    for (const [k, v] of globalThis.__mbGamesRooms.entries()) {
        if (!v || (state.updatedAt - (v.updatedAt || 0)) > ROOM_TTL_SEC * 1000) globalThis.__mbGamesRooms.delete(k);
    }
    globalThis.__mbGamesRooms.set(code, state);
    const cfg = getKvConfig();
    if (cfg) {
        try {
            await kvFetch(cfg, ['SET', `mbgames:${code}`, JSON.stringify(state), 'EX', ROOM_TTL_SEC]);
            return 'redis';
        } catch (_) {}
    }
    return 'memory';
}

function getLeaderboard(state, game) {
    const list = Object.values(state.players || {}).map((p) => ({
        id: p.id, name: p.name, avatar: p.avatar || '🏈',
        score: Number((p.scores && p.scores[game]) || 0),
        streak: Number((p.streaks && p.streaks[game]) || 0),
        wins: Number(p.wins || 0),
        joinedAt: p.joinedAt || 0
    }));
    list.sort((a, b) => b.score - a.score || b.streak - a.streak || b.wins - a.wins || a.joinedAt - b.joinedAt);
    return list;
}

function buildPublicPayload(state, storage, pid, gameParam, includeHostPlayers = false) {
    const g = gameParam ? sanitizeGame(gameParam) : state.activeGame;
    const lbFull = getLeaderboard(state, g);
    let me = null;
    if (pid && state.players && state.players[pid]) {
        const p = state.players[pid];
        const mySq = Object.entries(state.squares.cells || {}).filter(([, v]) => v.pid === pid).map(([k]) => k);
        me = {
            name: p.name, avatar: p.avatar || '🏈', wins: p.wins || 0,
            score: Number((p.scores && p.scores[g]) || 0),
            streak: Number((p.streaks && p.streaks[g]) || 0),
            usedTeams: Array.isArray(p.usedTeams) ? p.usedTeams : [],
            eliminated: (g === 'survivor' && (state.survivor.eliminated || []).includes(pid)) || (g === 'hilow' && (state.hilow.eliminated || []).includes(pid)),
            mySquares: mySq,
            myPickem: state.pickem.votes[pid] ?? null,
            myOu: state.ou.votes[pid] ?? null,
            mySurvivor: state.survivor.picks[pid] ?? null,
            myHilow: state.hilow.votes[pid] ?? null,
            myTune: state.tune.votes[pid]?.idx ?? null,
            myKeno: state.keno.picks[pid] || [],
            myPoll: state.polls.votes[pid] ?? null,
            myDerby: state.derby.bets[pid] ?? null
        };
    }

    // Strip private player IDs from public payloads
    const pubCells = {};
    Object.entries(state.squares.cells || {}).forEach(([k, v]) => {
        pubCells[k] = { name: v.name, avatar: v.avatar, mine: !!(pid && v.pid === pid) };
    });
    const countVotes = (map, len) => {
        const counts = Array(len).fill(0);
        Object.values(map || {}).forEach((v) => {
            const idx = typeof v === 'object' ? Number(v.idx) : Number(v);
            if (idx >= 0 && idx < len) counts[idx]++;
        });
        return counts;
    };
    const kenoTop = Object.entries(state.keno.picks || {}).map(([k, nums]) => {
        const pl = state.players[k] || { name: 'PLAYER', avatar: '🎯' };
        const ds = new Set(state.keno.drawn || []);
        const hits = (nums || []).filter((n) => ds.has(n)).length;
        return { name: pl.name, avatar: pl.avatar, count: (nums || []).length, hits };
    }).sort((a, b) => b.hits - a.hits).slice(0, 8);

    const hlCard = state.hilow.card || HILOW_DECK[0];
    const tnQ = state.tune.q || TUNE_DECK[0];

    return {
        ok: true,
        room: state.room,
        storage,
        serverNow: Date.now(),
        activeGame: state.activeGame,
        enabledGames: Array.isArray(state.enabledGames) ? state.enabledGames : ['trivia', 'bingo', ...ALLOWED_GAMES],
        holidayTheme: sanitizeHol(state.holidayTheme),
        round: state.round || 1,
        playersCount: lbFull.length,
        leaderboard: lbFull.slice(0, 8).map(({ id, joinedAt, ...rest }) => rest),
        ...(includeHostPlayers ? { hostPlayers: Object.values(state.players || {}).slice(0, MAX_PLAYERS) } : {}),
        me,
        squares: {
            awayLabel: state.squares.awayLabel, homeLabel: state.squares.homeLabel,
            awayScore: state.squares.awayScore, homeScore: state.squares.homeScore,
            locked: state.squares.locked, cols: state.squares.cols, rows: state.squares.rows,
            cells: pubCells, winners: state.squares.winners || [],
            claimedCount: Object.keys(state.squares.cells || {}).length
        },
        pickem: {
            idx: state.pickem.idx, locked: state.pickem.locked, revealed: state.pickem.revealed,
            answerIdx: state.pickem.revealed ? state.pickem.answerIdx : -1,
            q: state.pickem.q,
            voteCounts: countVotes(state.pickem.votes, (state.pickem.q?.opts || []).length),
            totalVotes: Object.keys(state.pickem.votes || {}).length
        },
        ou: {
            idx: state.ou.idx, locked: state.ou.locked, revealed: state.ou.revealed,
            outcome: state.ou.revealed ? state.ou.outcome : '',
            item: state.ou.item,
            overCount: Object.values(state.ou.votes || {}).filter((v) => v === 'over').length,
            underCount: Object.values(state.ou.votes || {}).filter((v) => v === 'under').length,
            totalVotes: Object.keys(state.ou.votes || {}).length
        },
        survivor: {
            round: state.survivor.round, locked: state.survivor.locked, revealed: state.survivor.revealed,
            matchups: state.survivor.matchups, results: state.survivor.results,
            aliveCount: Math.max(0, lbFull.length - (state.survivor.eliminated || []).length),
            eliminatedNames: (state.survivor.eliminated || []).slice(0, 12).map((id) => state.players[id]?.name || 'OUT')
        },
        hilow: {
            idx: state.hilow.idx, locked: state.hilow.locked, revealed: state.hilow.revealed,
            cat: hlCard.cat, left: hlCard.left,
            right: { name: hlCard.right.name, sub: hlCard.right.sub, val: state.hilow.revealed ? hlCard.right.val : null },
            higherCount: Object.values(state.hilow.votes || {}).filter((v) => v === 'higher').length,
            lowerCount: Object.values(state.hilow.votes || {}).filter((v) => v === 'lower').length,
            totalVotes: Object.keys(state.hilow.votes || {}).length,
            aliveCount: Math.max(0, lbFull.length - (state.hilow.eliminated || []).length)
        },
        tune: {
            idx: state.tune.idx, locked: state.tune.locked, revealed: state.tune.revealed,
            cat: tnQ.cat, clue: tnQ.clue, opts: tnQ.opts, notes: tnQ.notes, tempo: tnQ.tempo,
            ans: state.tune.revealed ? tnQ.ans : -1,
            voteCounts: countVotes(state.tune.votes, (tnQ.opts || []).length),
            totalVotes: Object.keys(state.tune.votes || {}).length
        },
        keno: {
            round: state.keno.round, phase: state.keno.phase, drawn: state.keno.drawn || [],
            playersPicked: Object.keys(state.keno.picks || {}).length, top: kenoTop
        },
        polls: {
            idx: state.polls.idx, closed: state.polls.closed, q: state.polls.q,
            voteCounts: countVotes(state.polls.votes, (state.polls.q?.opts || []).length),
            totalVotes: Object.keys(state.polls.votes || {}).length
        },
        derby: {
            round: state.derby.round, phase: state.derby.phase, horses: state.derby.horses,
            order: state.derby.order || [], winnerIdx: state.derby.winnerIdx,
            betCounts: countVotes(state.derby.bets, DERBY_HORSES.length),
            totalBets: Object.keys(state.derby.bets || {}).length
        },
        wheel: {
            slices: state.wheel.slices || DEFAULT_WHEEL_SLICES,
            lastIdx: state.wheel.lastIdx, spins: state.wheel.spins || 0, targetAngle: state.wheel.targetAngle || 0
        }
    };
}

function bumpScore(state, pid, game, pts, resetStreak = false) {
    const p = state.players && state.players[pid];
    if (!p) return;
    if (!p.scores) p.scores = {};
    if (!p.streaks) p.streaks = {};
    if (resetStreak) {
        p.streaks[game] = 0;
    } else {
        p.scores[game] = Number(p.scores[game] || 0) + pts;
        p.streaks[game] = Number(p.streaks[game] || 0) + 1;
    }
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
            const room = sanitizeRoom(req.query && req.query.room);
            const pid = sanitizePid(req.query && req.query.playerId);
            const game = req.query && req.query.game ? sanitizeGame(req.query.game) : '';
            const { state, storage } = await loadRoom(room);
            res.status(200).json(buildPublicPayload(state, storage, pid, game));
            return;
        }

        if (req.method === 'POST') {
            const body = await readBody(req);
            const action = String(body.action || '').toLowerCase();
            const room = sanitizeRoom(body.room);
            const { state } = await loadRoom(room);

            if (Object.keys(state.players || {}).length === 0 && Array.isArray(body.knownPlayers) && body.knownPlayers.length) {
                body.knownPlayers.slice(0, MAX_PLAYERS).forEach((kp) => {
                    const id = sanitizePid(kp && kp.id);
                    if (id) state.players[id] = { id, name: sanitizeName(kp.name), avatar: sanitizeAva(kp.avatar), scores: kp.scores || {}, streaks: kp.streaks || {}, wins: Number(kp.wins || 0), usedTeams: kp.usedTeams || [], joinedAt: kp.joinedAt || Date.now() };
                });
            }

            if (action === 'host_sync') {
                if (body.activeGame) state.activeGame = sanitizeGame(body.activeGame);
                if (Array.isArray(body.enabledGames)) state.enabledGames = body.enabledGames.map((x) => String(x || '').toLowerCase()).slice(0, 16);
                if (typeof body.holidayTheme === 'string') state.holidayTheme = sanitizeHol(body.holidayTheme);
                if (body.awayLabel) state.squares.awayLabel = String(body.awayLabel).slice(0, 10).toUpperCase();
                if (body.homeLabel) state.squares.homeLabel = String(body.homeLabel).slice(0, 10).toUpperCase();
                if (Number.isFinite(Number(body.awayScore))) state.squares.awayScore = Number(body.awayScore);
                if (Number.isFinite(Number(body.homeScore))) state.squares.homeScore = Number(body.homeScore);
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', '', true));
                return;
            }

            if (action === 'join') {
                const pid = sanitizePid(body.playerId);
                if (!pid) { res.status(400).json({ ok: false, error: 'Missing playerId' }); return; }
                const name = sanitizeName(body.name);
                const avatar = sanitizeAva(body.avatar);
                if (!state.players[pid]) {
                    if (Object.keys(state.players).length >= MAX_PLAYERS) { res.status(400).json({ ok: false, error: 'Room is full' }); return; }
                    state.players[pid] = { id: pid, name, avatar, scores: {}, streaks: {}, wins: 0, usedTeams: [], joinedAt: Date.now() };
                } else {
                    state.players[pid].name = name;
                    state.players[pid].avatar = avatar;
                }
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, pid, body.game));
                return;
            }

            const pid = sanitizePid(body.playerId);

            // ---- SQUARES ----
            if (action === 'sq_claim') {
                const p = state.players[pid];
                if (!p) { res.status(400).json({ ok: false, error: 'Join first' }); return; }
                if (state.squares.locked) { res.status(200).json({ ...buildPublicPayload(state, 'memory', pid, 'squares'), ok: false, error: 'Board is locked!' }); return; }
                const r = Number(body.r), c = Number(body.c);
                if (r < 0 || r > 9 || c < 0 || c > 9) { res.status(400).json({ ok: false, error: 'Invalid square' }); return; }
                const key = `${r},${c}`;
                const cur = state.squares.cells[key];
                if (cur && cur.pid === pid) delete state.squares.cells[key];
                else if (cur) { res.status(200).json({ ...buildPublicPayload(state, 'memory', pid, 'squares'), ok: false, error: 'Square already claimed!' }); return; }
                else {
                    const mine = Object.values(state.squares.cells).filter((v) => v.pid === pid).length;
                    if (mine >= 5) { res.status(200).json({ ...buildPublicPayload(state, 'memory', pid, 'squares'), ok: false, error: 'Max 5 squares per player' }); return; }
                    state.squares.cells[key] = { pid, name: p.name, avatar: p.avatar };
                }
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, pid, 'squares'));
                return;
            }
            if (action === 'sq_lock') {
                state.squares.locked = true;
                if (!state.squares.cols) state.squares.cols = shuffleDigits();
                if (!state.squares.rows) state.squares.rows = shuffleDigits();
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'squares', true));
                return;
            }
            if (action === 'sq_score') {
                if (!state.squares.cols) { state.squares.cols = shuffleDigits(); state.squares.rows = shuffleDigits(); state.squares.locked = true; }
                const a = Math.max(0, Number(body.awayScore) || 0);
                const h = Math.max(0, Number(body.homeScore) || 0);
                state.squares.awayScore = a; state.squares.homeScore = h;
                const label = String(body.label || 'LIVE').slice(0, 10).toUpperCase();
                const ci = state.squares.cols.indexOf(a % 10);
                const ri = state.squares.rows.indexOf(h % 10);
                const holder = state.squares.cells[`${ri},${ci}`] || { name: 'OPEN SQUARE', avatar: '⬜' };
                state.squares.winners = [...(state.squares.winners || []).filter((w) => w.label !== label), { label, awayDigit: a % 10, homeDigit: h % 10, r: ri, c: ci, name: holder.name, avatar: holder.avatar }];
                if (holder.pid && state.players[holder.pid]) state.players[holder.pid].wins = (state.players[holder.pid].wins || 0) + 1;
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'squares', true));
                return;
            }
            if (action === 'sq_reset') {
                state.squares = { ...emptyRoom(room).squares, awayLabel: state.squares.awayLabel, homeLabel: state.squares.homeLabel };
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'squares', true));
                return;
            }

            // ---- PICK'EM LIVE ----
            if (action === 'pickem_vote') {
                const idx = Number(body.idx);
                if (!state.pickem.locked && idx >= 0 && idx < (state.pickem.q?.opts || []).length) state.pickem.votes[pid] = idx;
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, pid, 'pickem'));
                return;
            }
            if (action === 'pickem_resolve') {
                const ans = Number(body.answerIdx);
                state.pickem.locked = true; state.pickem.revealed = true; state.pickem.answerIdx = ans;
                Object.entries(state.pickem.votes || {}).forEach(([k, v]) => bumpScore(state, k, 'pickem', Number(v) === ans ? 100 : 0, Number(v) !== ans));
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'pickem', true));
                return;
            }
            if (action === 'pickem_next') {
                const nextIdx = (state.pickem.idx + 1) % PICKEM_DECK.length;
                state.pickem = { idx: nextIdx, locked: false, revealed: false, answerIdx: -1, q: PICKEM_DECK[nextIdx], votes: {} };
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'pickem', true));
                return;
            }

            // ---- OVER / UNDER ----
            if (action === 'ou_vote') {
                const pick = body.pick === 'over' ? 'over' : 'under';
                if (!state.ou.locked) state.ou.votes[pid] = pick;
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, pid, 'ou'));
                return;
            }
            if (action === 'ou_resolve') {
                const out = body.outcome === 'over' ? 'over' : 'under';
                state.ou.locked = true; state.ou.revealed = true; state.ou.outcome = out;
                Object.entries(state.ou.votes || {}).forEach(([k, v]) => bumpScore(state, k, 'ou', v === out ? 100 : 0, v !== out));
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'ou', true));
                return;
            }
            if (action === 'ou_next') {
                const nextIdx = (state.ou.idx + 1) % OU_DECK.length;
                state.ou = { idx: nextIdx, locked: false, revealed: false, outcome: '', item: OU_DECK[nextIdx], votes: {} };
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'ou', true));
                return;
            }

            // ---- SURVIVOR ----
            if (action === 'surv_pick') {
                const p = state.players[pid];
                if (!p) { res.status(400).json({ ok: false, error: 'Join first' }); return; }
                const team = String(body.team || '').toUpperCase().slice(0, 6);
                if (!state.survivor.locked && !state.survivor.eliminated.includes(pid) && !(p.usedTeams || []).includes(team)) {
                    state.survivor.picks[pid] = team;
                }
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, pid, 'survivor'));
                return;
            }
            if (action === 'surv_resolve') {
                const losers = new Set(Array.isArray(body.losers) ? body.losers.map((x) => String(x).toUpperCase()) : []);
                state.survivor.locked = true; state.survivor.revealed = true;
                Object.entries(state.survivor.picks || {}).forEach(([k, tm]) => {
                    const p = state.players[k]; if (!p) return;
                    p.usedTeams = Array.from(new Set([...(p.usedTeams || []), tm]));
                    if (losers.has(tm)) { if (!state.survivor.eliminated.includes(k)) state.survivor.eliminated.push(k); bumpScore(state, k, 'survivor', 0, true); }
                    else bumpScore(state, k, 'survivor', 100, false);
                });
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'survivor', true));
                return;
            }
            if (action === 'surv_next') {
                state.survivor.round = (state.survivor.round || 1) + 1;
                state.survivor.locked = false; state.survivor.revealed = false; state.survivor.picks = {};
                if (body.resetEliminated) { state.survivor.eliminated = []; Object.values(state.players).forEach((p) => { p.usedTeams = []; }); }
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'survivor', true));
                return;
            }

            // ---- HIGHER / LOWER ----
            if (action === 'hilow_vote') {
                const pick = body.pick === 'higher' ? 'higher' : 'lower';
                if (!state.hilow.locked && !state.hilow.eliminated.includes(pid)) state.hilow.votes[pid] = pick;
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, pid, 'hilow'));
                return;
            }
            if (action === 'hilow_reveal') {
                const card = state.hilow.card || HILOW_DECK[0];
                const correct = card.right.val >= card.left.val ? 'higher' : 'lower';
                state.hilow.locked = true; state.hilow.revealed = true;
                Object.entries(state.hilow.votes || {}).forEach(([k, v]) => {
                    if (v === correct) bumpScore(state, k, 'hilow', 100, false);
                    else { bumpScore(state, k, 'hilow', 0, true); }
                });
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'hilow', true));
                return;
            }
            if (action === 'hilow_next') {
                const nextIdx = (state.hilow.idx + 1) % HILOW_DECK.length;
                state.hilow = { idx: nextIdx, locked: false, revealed: false, card: HILOW_DECK[nextIdx], votes: {}, eliminated: [] };
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'hilow', true));
                return;
            }

            // ---- NAME THAT TUNE ----
            if (action === 'tune_vote') {
                const idx = Number(body.idx);
                if (!state.tune.locked && idx >= 0 && idx < (state.tune.q?.opts || []).length) {
                    state.tune.votes[pid] = { idx, at: Date.now() };
                }
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, pid, 'tune'));
                return;
            }
            if (action === 'tune_reveal') {
                const q = state.tune.q || TUNE_DECK[0];
                state.tune.locked = true; state.tune.revealed = true;
                Object.entries(state.tune.votes || {}).forEach(([k, v]) => {
                    const ok = Number(v.idx) === q.ans;
                    const sec = Math.max(0, (Number(v.at || 0) - Number(state.tune.openedAt || 0)) / 1000);
                    const speedBonus = Math.max(0, Math.round(50 - sec * 3));
                    bumpScore(state, k, 'tune', ok ? (100 + speedBonus) : 0, !ok);
                });
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'tune', true));
                return;
            }
            if (action === 'tune_next') {
                const nextIdx = (state.tune.idx + 1) % TUNE_DECK.length;
                state.tune = { idx: nextIdx, locked: false, revealed: false, q: TUNE_DECK[nextIdx], votes: {}, openedAt: Date.now() };
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'tune', true));
                return;
            }

            // ---- LUCKY KENO ----
            if (action === 'keno_pick') {
                const nums = Array.isArray(body.nums) ? Array.from(new Set(body.nums.map(Number).filter((n) => n >= 1 && n <= 80))).slice(0, 10) : [];
                if (state.keno.phase === 'picking') state.keno.picks[pid] = nums;
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, pid, 'keno'));
                return;
            }
            if (action === 'keno_draw') {
                state.keno.phase = 'drawing';
                if ((state.keno.drawn || []).length < 20) {
                    const used = new Set(state.keno.drawn || []);
                    const avail = [];
                    for (let n = 1; n <= 80; n++) if (!used.has(n)) avail.push(n);
                    const count = Math.min(avail.length, Math.max(1, Number(body.count) || 20 - used.size));
                    for (let i = 0; i < count; i++) {
                        const j = Math.floor(Math.random() * avail.length);
                        state.keno.drawn.push(avail.splice(j, 1)[0]);
                    }
                    if (state.keno.drawn.length >= 20) {
                        state.keno.phase = 'done';
                        const ds = new Set(state.keno.drawn);
                        Object.entries(state.keno.picks || {}).forEach(([k, nums]) => {
                            const hits = (nums || []).filter((n) => ds.has(n)).length;
                            bumpScore(state, k, 'keno', hits * 25, hits === 0);
                        });
                    }
                }
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'keno', true));
                return;
            }
            if (action === 'keno_next') {
                state.keno = { round: (state.keno.round || 1) + 1, phase: 'picking', drawn: [], picks: {} };
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'keno', true));
                return;
            }

            // ---- BAR POLLS ----
            if (action === 'poll_vote') {
                const idx = Number(body.idx);
                if (!state.polls.closed && idx >= 0 && idx < (state.polls.q?.opts || []).length) state.polls.votes[pid] = idx;
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, pid, 'polls'));
                return;
            }
            if (action === 'poll_next') {
                if (body.customQ && Array.isArray(body.customOpts) && body.customOpts.length >= 2) {
                    state.polls = { idx: state.polls.idx + 1, closed: false, q: { id: 'custom', q: String(body.customQ).slice(0, 90), opts: body.customOpts.slice(0, 4).map((o) => String(o).slice(0, 32)) }, votes: {} };
                } else {
                    const nextIdx = (state.polls.idx + 1) % POLL_DECK.length;
                    state.polls = { idx: nextIdx, closed: false, q: POLL_DECK[nextIdx], votes: {} };
                }
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'polls', true));
                return;
            }
            if (action === 'poll_close') {
                state.polls.closed = !state.polls.closed;
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'polls', true));
                return;
            }

            // ---- DERBY HORSE RACE ----
            if (action === 'derby_bet') {
                const idx = Number(body.horseIdx);
                if (state.derby.phase === 'betting' && idx >= 0 && idx < DERBY_HORSES.length) state.derby.bets[pid] = idx;
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, pid, 'derby'));
                return;
            }
            if (action === 'derby_race') {
                const order = Array.from({ length: DERBY_HORSES.length }, (_, i) => i);
                for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
                state.derby.phase = 'finished';
                state.derby.order = order;
                state.derby.winnerIdx = order[0];
                Object.entries(state.derby.bets || {}).forEach(([k, h]) => bumpScore(state, k, 'derby', Number(h) === order[0] ? 150 : 0, Number(h) !== order[0]));
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'derby', true));
                return;
            }
            if (action === 'derby_next') {
                state.derby = { round: (state.derby.round || 1) + 1, phase: 'betting', horses: DERBY_HORSES, bets: {}, order: [], winnerIdx: -1 };
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'derby', true));
                return;
            }

            // ---- PRIZE WHEEL ----
            if (action === 'wheel_spin') {
                const slices = state.wheel.slices || DEFAULT_WHEEL_SLICES;
                const pick = Math.floor(Math.random() * slices.length);
                const seg = 360 / slices.length;
                const spins = (state.wheel.spins || 0) + 1;
                state.wheel.lastIdx = pick;
                state.wheel.spins = spins;
                state.wheel.targetAngle = spins * 1800 + (360 - (pick * seg + seg / 2));
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'wheel', true));
                return;
            }
            if (action === 'wheel_slices' && Array.isArray(body.slices) && body.slices.length >= 2) {
                state.wheel.slices = body.slices.slice(0, 10).map((s, i) => ({
                    label: String(s.label || s).slice(0, 18).toUpperCase(),
                    color: s.color || DEFAULT_WHEEL_SLICES[i % DEFAULT_WHEEL_SLICES.length].color
                }));
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'wheel', true));
                return;
            }

            res.status(400).json({ ok: false, error: 'Unknown action: ' + action });
            return;
        }

        res.status(405).json({ ok: false, error: 'Method not allowed' });
    } catch (err) {
        res.status(500).json({ ok: false, error: String(err && err.message ? err.message : err) });
    }
};
