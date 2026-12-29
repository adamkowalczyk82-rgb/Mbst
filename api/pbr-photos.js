// Vercel Serverless Function: scrapes active PBR UTB rider cutout/headshot URLs
// from pbr.com/athletes/riders/standings/ and caches at the edge for 6 hours.
// Returns JSON: { photos: { [riderId]: { hero?: string, hs?: string } }, updatedAt: string }
module.exports = async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
    }
    res.setHeader('Cache-Control', 'public, s-maxage=21600, stale-while-revalidate=86400');
    try {
        const upstream = await fetch('https://www.pbr.com/athletes/riders/standings/', {
            headers: {
                'User-Agent': 'Mozilla/5.0 (compatible; MonkeyBarTicker/1.0)',
                'Accept': 'text/html'
            }
        });
        if (!upstream.ok) {
            res.status(200).json({ photos: {}, updatedAt: new Date().toISOString(), status: upstream.status });
            return;
        }
        const html = await upstream.text();
        const photos = {};
        const re = /href="\/athletes\/riders\/profile\/(\d+)\/[^"]*"[^>]*>([\s\S]*?)<\/a>/g;
        let m;
        while ((m = re.exec(html)) !== null) {
            const rid = m[1];
            const inner = m[2];
            const im = /<img[^>]+src="(\/media\/[^"?]+)[^"]*"/i.exec(inner);
            if (!im) continue;
            const path = im[1];
            if (/logo|sponsor|icon/i.test(path)) continue;
            if (!photos[rid]) photos[rid] = {};
            const isHero = /standingsTop3/i.test(inner);
            if (isHero && !photos[rid].hero) {
                photos[rid].hero = `https://www.pbr.com${path}`;
            } else if (!photos[rid].hs) {
                photos[rid].hs = `https://www.pbr.com${path}`;
            }
        }
        res.status(200).json({ photos, count: Object.keys(photos).length, updatedAt: new Date().toISOString() });
    } catch (err) {
        res.status(200).json({ photos: {}, updatedAt: new Date().toISOString(), error: String(err && err.message ? err.message : err) });
    }
};
