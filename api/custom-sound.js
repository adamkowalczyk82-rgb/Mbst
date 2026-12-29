// Vercel Serverless Function: streams a private custom score audio file (e.g. MP3)
// to Smart TV / browser <audio> elements without committing audio into the public repo.
//
// Required Vercel Environment Variables:
//   CUSTOM_AUDIO_KEY    = secret query string key (?k=...)
//
// Plus EITHER a private GitHub repo source:
//   GITHUB_AUDIO_TOKEN  = fine-grained GitHub PAT with Contents: Read-only on the private repo
//   GITHUB_AUDIO_REPO   = owner/repo (e.g. adamkowalczyk82-rgb/mbst-private-audio)
//   GITHUB_AUDIO_PATH   = path inside repo (e.g. bears-fight-song.mp3)
//   GITHUB_AUDIO_REF    = optional branch/tag/commit (default: main)
//
// OR a private direct HTTPS audio URL source:
//   CUSTOM_AUDIO_URL    = https://...
//
// Usage in ticker Settings -> Alerts -> Custom Score Sound -> Direct Audio URL:
//   https://monkey-bar-sports-ticker.vercel.app/api/custom-sound?k=<CUSTOM_AUDIO_KEY>

const crypto = require('crypto');

const MAX_BYTES = 12 * 1024 * 1024; // 12 MB limit matching client IndexedDB cap

function safeEqual(a, b) {
    const ab = Buffer.from(String(a || ''), 'utf8');
    const bb = Buffer.from(String(b || ''), 'utf8');
    if (ab.length !== bb.length || ab.length === 0) return false;
    return crypto.timingSafeEqual(ab, bb);
}

function inferContentType(pathOrUrl, upstreamType) {
    const clean = String(pathOrUrl || '').split('?')[0].toLowerCase();
    if (clean.endsWith('.mp3')) return 'audio/mpeg';
    if (clean.endsWith('.m4a') || clean.endsWith('.mp4')) return 'audio/mp4';
    if (clean.endsWith('.wav')) return 'audio/wav';
    if (clean.endsWith('.ogg')) return 'audio/ogg';
    if (clean.endsWith('.aac')) return 'audio/aac';
    if (clean.endsWith('.webm')) return 'audio/webm';
    if (upstreamType && /^audio\//i.test(upstreamType)) return upstreamType.split(';')[0].trim();
    return 'audio/mpeg';
}

function parseRange(rangeHeader, totalLength) {
    const m = /^bytes=(\d*)-(\d*)$/i.exec(String(rangeHeader || '').trim());
    if (!m || totalLength <= 0) return null;
    let start = m[1] === '' ? null : parseInt(m[1], 10);
    let end = m[2] === '' ? null : parseInt(m[2], 10);
    if (start === null && end === null) return null;
    if (start === null) {
        const suffix = Math.max(0, end);
        if (suffix === 0) return null;
        start = Math.max(0, totalLength - suffix);
        end = totalLength - 1;
    } else if (end === null || end >= totalLength) {
        end = totalLength - 1;
    }
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start > end || start >= totalLength) {
        return 'invalid';
    }
    return { start, end };
}

function sendAudioBuffer(req, res, buf, contentType) {
    const total = buf.length;
    res.setHeader('Content-Type', contentType);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    const range = parseRange(req.headers.range, total);
    if (range === 'invalid') {
        res.setHeader('Content-Range', `bytes */${total}`);
        res.status(416).end();
        return;
    }
    if (range) {
        const slice = buf.subarray(range.start, range.end + 1);
        res.setHeader('Content-Range', `bytes ${range.start}-${range.end}/${total}`);
        res.setHeader('Content-Length', String(slice.length));
        res.status(206);
        if (req.method === 'HEAD') {
            res.end();
            return;
        }
        res.end(slice);
        return;
    }

    res.setHeader('Content-Length', String(total));
    res.status(200);
    if (req.method === 'HEAD') {
        res.end();
        return;
    }
    res.end(buf);
}

module.exports = async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Range');
    res.setHeader('Access-Control-Expose-Headers', 'Accept-Ranges, Content-Length, Content-Range, Content-Type');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');

    if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.status(405).json({ error: 'Method not allowed' });
        return;
    }

    const expectedKey = String(process.env.CUSTOM_AUDIO_KEY || '').trim();
    if (!expectedKey) {
        res.status(503).json({
            error: 'Custom audio proxy is not configured yet.',
            missing: ['CUSTOM_AUDIO_KEY']
        });
        return;
    }

    const urlObj = new URL(req.url || '/', 'http://localhost');
    const providedKey = (req.query && req.query.k) || urlObj.searchParams.get('k') || '';
    if (!safeEqual(providedKey, expectedKey)) {
        res.status(403).json({ error: 'Forbidden' });
        return;
    }

    const ghToken = String(process.env.GITHUB_AUDIO_TOKEN || '').trim();
    const ghRepo = String(process.env.GITHUB_AUDIO_REPO || '').trim().replace(/^\/+|\/+$/g, '');
    const ghPath = String(process.env.GITHUB_AUDIO_PATH || '').trim().replace(/^\/+/, '');
    const ghRef = String(process.env.GITHUB_AUDIO_REF || 'main').trim() || 'main';
    const directUrl = String(process.env.CUSTOM_AUDIO_URL || '').trim();

    let upstreamUrl = '';
    let headers = { 'User-Agent': 'MonkeyBarTicker/1.0' };
    let hintName = '';

    if (ghToken && ghRepo && ghPath) {
        if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(ghRepo)) {
            res.status(500).json({ error: 'Invalid GITHUB_AUDIO_REPO format (expected owner/repo).' });
            return;
        }
        const encPath = ghPath.split('/').filter(Boolean).map(encodeURIComponent).join('/');
        upstreamUrl = `https://api.github.com/repos/${ghRepo}/contents/${encPath}?ref=${encodeURIComponent(ghRef)}`;
        headers = {
            'User-Agent': 'MonkeyBarTicker/1.0',
            'Authorization': `Bearer ${ghToken}`,
            'Accept': 'application/vnd.github.raw+json',
            'X-GitHub-Api-Version': '2022-11-28'
        };
        hintName = ghPath;
    } else if (directUrl) {
        if (!/^https:\/\//i.test(directUrl)) {
            res.status(500).json({ error: 'CUSTOM_AUDIO_URL must start with https://' });
            return;
        }
        upstreamUrl = directUrl;
        hintName = directUrl;
    } else {
        res.status(503).json({
            error: 'No private audio source configured.',
            hint: 'Set GITHUB_AUDIO_TOKEN + GITHUB_AUDIO_REPO + GITHUB_AUDIO_PATH, OR set CUSTOM_AUDIO_URL in Vercel.'
        });
        return;
    }

    try {
        const upstream = await fetch(upstreamUrl, { headers });
        if (!upstream.ok) {
            res.status(upstream.status === 404 ? 404 : 502).json({
                error: 'Upstream audio fetch failed',
                status: upstream.status
            });
            return;
        }

        const contentLen = Number(upstream.headers.get('content-length') || 0);
        if (contentLen > MAX_BYTES) {
            res.status(413).json({ error: 'Audio file exceeds 12 MB limit.' });
            return;
        }

        const arrBuf = await upstream.arrayBuffer();
        const buf = Buffer.from(arrBuf);
        if (buf.length > MAX_BYTES) {
            res.status(413).json({ error: 'Audio file exceeds 12 MB limit.' });
            return;
        }

        const contentType = inferContentType(hintName, upstream.headers.get('content-type'));
        sendAudioBuffer(req, res, buf, contentType);
    } catch (err) {
        res.status(502).json({
            error: 'Failed to stream custom audio',
            detail: String(err && err.message ? err.message : err)
        });
    }
};
