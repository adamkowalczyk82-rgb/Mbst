// Vercel Serverless Function: /api/odds
// Fetches live sportsbook odds & player props from The Odds API (optional ODDS_API_KEY env var).
// Gracefully reports configured:false when no key is set so the TV falls back to free ESPN game odds.

const ODDS_BASE = 'https://api.the-odds-api.com/v4';

const SPORT_MAP = [
    { id: 'nfl', label: 'NFL', key: 'americanfootball_nfl', props: 'player_pass_yds,player_rush_yds,player_reception_yds,player_pass_tds' },
    { id: 'cfb', label: 'CFB', key: 'americanfootball_ncaaf', props: 'player_pass_yds,player_rush_yds,player_reception_yds' },
    { id: 'nba', label: 'NBA', key: 'basketball_nba', props: 'player_points,player_rebounds,player_assists,player_threes' },
    { id: 'cbb', label: 'CBB', key: 'basketball_ncaab', props: 'player_points,player_rebounds,player_assists' },
    { id: 'mlb', label: 'MLB', key: 'baseball_mlb', props: 'batter_hits,batter_total_bases,pitcher_strikeouts' },
    { id: 'nhl', label: 'NHL', key: 'icehockey_nhl', props: 'player_shots_on_goal,player_points,player_assists' },
    { id: 'ufc', label: 'UFC / MMA', key: 'mma_mixed_martial_arts', props: '' },
    { id: 'soccer', label: 'Soccer (EPL)', key: 'soccer_epl', props: '' }
];

const MARKET_LABELS = {
    player_pass_yds: 'Passing Yards',
    player_rush_yds: 'Rushing Yards',
    player_reception_yds: 'Receiving Yards',
    player_pass_tds: 'Passing TDs',
    player_receptions: 'Receptions',
    player_anytime_td: 'Anytime TD',
    player_points: 'Points',
    player_rebounds: 'Rebounds',
    player_assists: 'Assists',
    player_threes: '3-Pointers Made',
    player_shots_on_goal: 'Shots on Goal',
    batter_hits: 'Hits',
    batter_total_bases: 'Total Bases',
    pitcher_strikeouts: 'Strikeouts'
};

const BOOK_PRIORITY = ['draftkings', 'fanduel', 'betmgm', 'caesars', 'espnbet', 'betrivers', 'bovada'];

// Short in-memory cache to protect free-tier quota (500 req/mo)
const _cache = new Map();
let _lastQuota = { remaining: null, used: null, updatedAt: 0 };

function cacheGet(k) {
    const e = _cache.get(k);
    if (!e || Date.now() > e.exp) { _cache.delete(k); return null; }
    return e.val;
}
function cacheSet(k, val, ttlMs) {
    if (_cache.size > 80) {
        const first = _cache.keys().next().value;
        if (first) _cache.delete(first);
    }
    _cache.set(k, { val, exp: Date.now() + ttlMs });
}

function getApiKey() {
    return String(process.env.ODDS_API_KEY || process.env.THE_ODDS_API_KEY || '').trim();
}

function findSport(id) {
    const norm = String(id || 'nfl').toLowerCase().trim();
    return SPORT_MAP.find((s) => s.id === norm || s.key === norm) || SPORT_MAP[0];
}

function pickBookmaker(bookmakers) {
    if (!Array.isArray(bookmakers) || !bookmakers.length) return null;
    for (const k of BOOK_PRIORITY) {
        const hit = bookmakers.find((b) => String(b.key || '').toLowerCase() === k);
        if (hit) return hit;
    }
    return bookmakers[0];
}

function fmtAmerican(n) {
    const v = Number(n);
    if (!Number.isFinite(v)) return '';
    return v > 0 ? `+${v}` : String(v);
}

async function fetchJson(url) {
    const resp = await fetch(url, { headers: { accept: 'application/json' } });
    const rem = resp.headers.get('x-requests-remaining');
    const used = resp.headers.get('x-requests-used');
    if (rem !== null || used !== null) {
        _lastQuota = {
            remaining: rem !== null ? Number(rem) : _lastQuota.remaining,
            used: used !== null ? Number(used) : _lastQuota.used,
            updatedAt: Date.now()
        };
    }
    const text = await resp.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* ignore */ }
    if (!resp.ok) {
        const msg = (json && (json.message || json.error)) || `Odds API HTTP ${resp.status}`;
        const err = new Error(msg);
        err.status = resp.status;
        throw err;
    }
    return json;
}

function normalizeEvents(raw, sport) {
    if (!Array.isArray(raw)) return [];
    return raw.slice(0, 30).map((ev) => ({
        id: String(ev.id || ''),
        sport: sport.id,
        sportLabel: sport.label,
        awayTeam: String(ev.away_team || ''),
        homeTeam: String(ev.home_team || ''),
        commenceTime: ev.commence_time || ''
    })).filter((e) => e.id && e.awayTeam && e.homeTeam);
}

function normalizeGameOdds(raw, sport) {
    if (!Array.isArray(raw)) return [];
    const out = [];
    for (const ev of raw.slice(0, 24)) {
        const bk = pickBookmaker(ev.bookmakers);
        if (!bk || !Array.isArray(bk.markets)) continue;
        const h2h = bk.markets.find((m) => m.key === 'h2h');
        const sp = bk.markets.find((m) => m.key === 'spreads');
        const tot = bk.markets.find((m) => m.key === 'totals');

        const away = String(ev.away_team || '');
        const home = String(ev.home_team || '');

        let awayMl = null, homeMl = null;
        if (h2h && Array.isArray(h2h.outcomes)) {
            const ao = h2h.outcomes.find((o) => o.name === away);
            const ho = h2h.outcomes.find((o) => o.name === home);
            if (ao && Number.isFinite(Number(ao.price))) awayMl = Number(ao.price);
            if (ho && Number.isFinite(Number(ho.price))) homeMl = Number(ho.price);
        }

        let awaySpread = null, homeSpread = null, awaySpreadOdds = null, homeSpreadOdds = null;
        if (sp && Array.isArray(sp.outcomes)) {
            const ao = sp.outcomes.find((o) => o.name === away);
            const ho = sp.outcomes.find((o) => o.name === home);
            if (ao && Number.isFinite(Number(ao.point))) { awaySpread = Number(ao.point); awaySpreadOdds = Number(ao.price); }
            if (ho && Number.isFinite(Number(ho.point))) { homeSpread = Number(ho.point); homeSpreadOdds = Number(ho.price); }
        }

        let total = null, overOdds = null, underOdds = null;
        if (tot && Array.isArray(tot.outcomes)) {
            const ov = tot.outcomes.find((o) => String(o.name || '').toLowerCase() === 'over');
            const un = tot.outcomes.find((o) => String(o.name || '').toLowerCase() === 'under');
            if (ov && Number.isFinite(Number(ov.point))) { total = Number(ov.point); overOdds = Number(ov.price); }
            if (un && Number.isFinite(Number(un.price))) underOdds = Number(un.price);
        }

        out.push({
            id: String(ev.id || ''),
            sport: sport.id,
            sportLabel: sport.label,
            awayTeam: away,
            homeTeam: home,
            commenceTime: ev.commence_time || '',
            book: String(bk.title || bk.key || 'Sportsbook'),
            awayMl,
            homeMl,
            awaySpread,
            homeSpread,
            awaySpreadOdds,
            homeSpreadOdds,
            total,
            overOdds,
            underOdds
        });
    }
    return out;
}

function normalizePlayerProps(raw, sport) {
    if (!raw || !Array.isArray(raw.bookmakers)) return [];
    const bk = pickBookmaker(raw.bookmakers);
    if (!bk || !Array.isArray(bk.markets)) return [];
    const bookName = String(bk.title || bk.key || 'Sportsbook');
    const props = [];

    for (const mk of bk.markets) {
        const mKey = String(mk.key || '');
        const mLabel = MARKET_LABELS[mKey] || mKey.replace(/^player_|^batter_|^pitcher_/, '').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
        const byPlayer = new Map();
        for (const o of (mk.outcomes || [])) {
            const player = String(o.description || o.name || '').trim();
            const side = String(o.name || '').toLowerCase();
            const point = Number(o.point);
            const price = Number(o.price);
            if (!player || !Number.isFinite(point)) continue;
            const k = `${player}__${point}`;
            if (!byPlayer.has(k)) {
                byPlayer.set(k, {
                    id: `odds_${mKey}_${player.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_${point}`,
                    market: mKey,
                    marketLabel: mLabel,
                    sport: sport.id,
                    cat: `${sport.label} ${mLabel.toUpperCase()}`,
                    player,
                    label: `${player} ${mLabel}`,
                    line: point,
                    overOdds: null,
                    underOdds: null,
                    book: bookName
                });
            }
            const item = byPlayer.get(k);
            if (side === 'over') item.overOdds = Number.isFinite(price) ? price : null;
            if (side === 'under') item.underOdds = Number.isFinite(price) ? price : null;
        }
        for (const item of byPlayer.values()) {
            const oTxt = item.overOdds !== null ? `O ${fmtAmerican(item.overOdds)}` : '';
            const uTxt = item.underOdds !== null ? `U ${fmtAmerican(item.underOdds)}` : '';
            const oddsPair = [oTxt, uTxt].filter(Boolean).join(' / ');
            item.note = oddsPair ? `${bookName} • ${oddsPair}` : bookName;
            props.push(item);
        }
    }

    return props.slice(0, 60);
}

module.exports = async function handler(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') { res.status(200).end(); return; }
    if (req.method !== 'GET') {
        res.status(405).json({ ok: false, error: 'Method not allowed' });
        return;
    }

    const q = req.query || {};
    const action = String(q.action || 'status').toLowerCase();
    const apiKey = getApiKey();
    const sportsMeta = SPORT_MAP.map(({ id, label, props }) => ({ id, label, hasProps: !!props }));

    if (action === 'status') {
        res.status(200).json({
            ok: true,
            configured: !!apiKey,
            provider: 'The Odds API',
            envVar: 'ODDS_API_KEY',
            sports: sportsMeta,
            quota: _lastQuota
        });
        return;
    }

    if (!apiKey) {
        res.status(200).json({
            ok: true,
            configured: false,
            envVar: 'ODDS_API_KEY',
            sports: sportsMeta,
            events: [],
            games: [],
            props: [],
            message: 'Add ODDS_API_KEY to Vercel Environment Variables to enable live sportsbook player props.'
        });
        return;
    }

    const sport = findSport(q.sport);

    try {
        if (action === 'events') {
            const ck = `ev:${sport.key}`;
            let events = cacheGet(ck);
            if (!events) {
                const raw = await fetchJson(`${ODDS_BASE}/sports/${encodeURIComponent(sport.key)}/events?apiKey=${encodeURIComponent(apiKey)}`);
                events = normalizeEvents(raw, sport);
                cacheSet(ck, events, 180_000);
            }
            res.status(200).json({ ok: true, configured: true, sport: sport.id, events, quota: _lastQuota });
            return;
        }

        if (action === 'odds') {
            const ck = `odds:${sport.key}`;
            let games = cacheGet(ck);
            if (!games) {
                const raw = await fetchJson(`${ODDS_BASE}/sports/${encodeURIComponent(sport.key)}/odds?apiKey=${encodeURIComponent(apiKey)}&regions=us&markets=h2h,spreads,totals&oddsFormat=american`);
                games = normalizeGameOdds(raw, sport);
                cacheSet(ck, games, 60_000);
            }
            res.status(200).json({ ok: true, configured: true, sport: sport.id, games, quota: _lastQuota });
            return;
        }

        if (action === 'props') {
            const eventId = String(q.eventId || '').trim();
            if (!eventId) {
                res.status(400).json({ ok: false, error: 'Missing eventId parameter' });
                return;
            }
            if (!sport.props) {
                res.status(200).json({ ok: true, configured: true, sport: sport.id, eventId, props: [], message: `Player props are not enabled for ${sport.label} — use Game Odds tab instead.`, quota: _lastQuota });
                return;
            }
            const markets = String(q.markets || sport.props).replace(/[^a-z0-9_,]/gi, '');
            const ck = `props:${sport.key}:${eventId}:${markets}`;
            let data = cacheGet(ck);
            if (!data) {
                const raw = await fetchJson(`${ODDS_BASE}/sports/${encodeURIComponent(sport.key)}/events/${encodeURIComponent(eventId)}/odds?apiKey=${encodeURIComponent(apiKey)}&regions=us&markets=${encodeURIComponent(markets)}&oddsFormat=american`);
                data = {
                    awayTeam: String(raw?.away_team || ''),
                    homeTeam: String(raw?.home_team || ''),
                    props: normalizePlayerProps(raw, sport)
                };
                cacheSet(ck, data, 60_000);
            }
            res.status(200).json({ ok: true, configured: true, sport: sport.id, eventId, ...data, quota: _lastQuota });
            return;
        }

        res.status(400).json({ ok: false, error: `Unknown action: ${action}` });
    } catch (err) {
        const status = err && err.status === 401 ? 401 : 502;
        res.status(status).json({
            ok: false,
            configured: true,
            error: err?.message || 'Failed to fetch live odds',
            quota: _lastQuota
        });
    }
};
