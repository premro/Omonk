const http = require('http');
const fs = require('fs');
const path = require('path');
const apiHandler = require('./api/index');

const PORT = process.env.PORT || 3000;
const CLIENT_DIR = path.resolve(__dirname, 'client');

const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon',
    '.mp3': 'audio/mpeg',
    '.mp4': 'video/mp4',
    '.m4a': 'audio/mp4',
    '.flac': 'audio/flac',
    '.wav': 'audio/wav',
    '.woff2': 'font/woff2'
};

const server = http.createServer((req, res) => {
    const rawReqPath = String(req.url || '/').split('?')[0];
    let decodedRawPath = rawReqPath;
    try { decodedRawPath = decodeURIComponent(rawReqPath); } catch (_) {}
    if (
        /(?:^|[\\/])\.\.(?:[\\/]|$)/.test(rawReqPath) ||
        /(?:^|[\\/])\.\.(?:[\\/]|$)/.test(decodedRawPath) ||
        rawReqPath.includes('\0') ||
        decodedRawPath.includes('\0')
    ) {
        res.writeHead(403, { 'Content-Type': 'text/plain' });
        return res.end('403 Forbidden');
    }

    const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = parsedUrl.pathname;

    // API Routes (Vercel serverless proxy)
    if (pathname.startsWith('/api/') || pathname.startsWith('/server/music_api/')) {
        return apiHandler(req, res);
    }

    // Vercel Edge Analytics / Speed Insights scripts are injected by Vercel in production;
    // return an empty no-op script locally instead of falling back to index.html.
    if (pathname.startsWith('/_vercel/')) {
        res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
        return res.end('');
    }

    // Serve static client files with path-traversal guard
    let relPath = pathname === '/' || pathname === '/app' || pathname === '/app/' ? 'index.html' : pathname;
    if (relPath.startsWith('/app/')) relPath = relPath.slice(5);
    if (relPath.startsWith('/client/')) relPath = relPath.slice(8);
    if (relPath.startsWith('/')) relPath = relPath.slice(1);

    let decodedRel = relPath;
    try { decodedRel = decodeURIComponent(relPath); } catch (_) {}
    const safePath = path.normalize(decodedRel).replace(/^(\.\.[\/\\])+/, '');
    let filePath = path.resolve(CLIENT_DIR, safePath);
    if (!filePath.startsWith(CLIENT_DIR + path.sep) && filePath !== CLIENT_DIR) {
        res.writeHead(403, { 'Content-Type': 'text/plain' });
        return res.end('403 Forbidden');
    }

    fs.stat(filePath, (err, stats) => {
        if (err || !stats.isFile()) {
            // Fallback to index.html for SPA client navigation
            filePath = path.join(CLIENT_DIR, 'index.html');
        }

        const ext = path.extname(filePath).toLowerCase();
        const contentType = MIME_TYPES[ext] || 'application/octet-stream';

        fs.readFile(filePath, (readErr, content) => {
            if (readErr) {
                res.writeHead(404, { 'Content-Type': 'text/plain' });
                return res.end('404 Not Found');
            }
            res.writeHead(200, {
                'Content-Type': contentType,
                'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600',
                'X-Content-Type-Options': 'nosniff',
                'X-Frame-Options': 'SAMEORIGIN',
                'Referrer-Policy': 'strict-origin-when-cross-origin'
            });
            res.end(content);
        });
    });
});

if (require.main === module) {
    server.listen(PORT, () => {
        console.log(`🎵 OMonk Music Streaming Server running at: http://localhost:${PORT}`);
        console.log(`🚀 Ready for Vercel and GitHub deployment (Zero Catalyst dependency)`);
    });
}

module.exports = server;
