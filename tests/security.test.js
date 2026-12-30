'use strict';

const assert = require('assert');
const http = require('http');
const fs = require('fs');
const path = require('path');
const security = require('../api/security');
const apiHandler = require('../api/index');
const webServer = require('../server');

async function runSecurityTests() {
    let passed = 0;
    let failed = 0;

    async function test(name, fn) {
        try {
            await fn();
            console.log(`  [PASS] ${name}`);
            passed++;
        } catch (err) {
            console.error(`  [FAIL] ${name}:`, err.message);
            failed++;
        }
    }

    console.log('--- Security Hardening Tests ---');

    await test('isPrivateOrBlockedIp blocks loopback, RFC1918, link-local, and IPv4-mapped IPv6', () => {
        const blocked = [
            '127.0.0.1',
            '10.0.0.5',
            '172.16.10.2',
            '192.168.1.50',
            '169.254.169.254',
            '0.0.0.0',
            '::1',
            '::ffff:127.0.0.1',
            '::ffff:7f00:1',
            'fc00::1',
            'fe80::1'
        ];
        for (const ip of blocked) {
            assert.strictEqual(security.isPrivateOrBlockedIp(ip), true, `Expected blocked IP: ${ip}`);
        }
        assert.strictEqual(security.isPrivateOrBlockedIp('1.1.1.1'), false);
        assert.strictEqual(security.isPrivateOrBlockedIp('8.8.8.8'), false);
    });

    await test('isSafeExternalHttpUrl rejects non-HTTP, localhost, octal/hex IP bypasses, and credentials', () => {
        const bad = [
            'javascript:alert(1)',
            'file:///etc/passwd',
            'http://localhost:3000/api/version',
            'http://0x7f000001/',
            'http://0177.0.0.1/',
            'https://user:pass@open.spotify.com/track/123'
        ];
        for (const url of bad) {
            assert.strictEqual(security.isSafeExternalHttpUrl(url), false, `Expected unsafe URL rejected: ${url}`);
        }
        assert.strictEqual(security.isSafeExternalHttpUrl('https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M'), true);
        assert.strictEqual(security.isSafeExternalHttpUrl('http://[::ffff:127.0.0.1]/'), false);
        assert.strictEqual(security.isSafeExternalHttpUrl('http://[::ffff:169.254.169.254]/'), false);
        assert.strictEqual(security.isSafeExternalHttpUrl('http://localhost./'), false);
        assert.strictEqual(security.isSafeExternalHttpUrl('https://127.0.0.1.nip.io/', { allowedHosts: ['open.spotify.com'] }), false);
        assert.strictEqual(security.isSafeExternalHttpUrl('https://redirect.example/path', { allowedHosts: ['open.spotify.com'] }), false);
        assert.strictEqual(security.isSafeExternalHttpUrl('https://open.spotify.com/path', { allowedHosts: ['open.spotify.com'] }), true);
    });

    await test('safeRequestRaw enforces exact request host allowlists before DNS', async () => {
        await assert.rejects(
            security.safeRequestRaw('https://untrusted.example/path', {
                allowedHosts: ['open.spotify.com'],
                timeoutMs: 100
            }),
            /Blocked unsafe or disallowed external URL/
        );
    });

    await test('DNS resolution blocks public-looking hostnames that resolve to private IPs', async () => {
        const dns = require('dns');
        const originalLookup = dns.promises.lookup;
        dns.promises.lookup = async () => [{ address: '127.0.0.1', family: 4 }];
        try {
            await assert.rejects(
                security.resolveAndVerifyPublicIp('127.0.0.1.nip.io'),
                /private or blocked IP/
            );
        } finally {
            dns.promises.lookup = originalLookup;
        }
    });

    await test('audio proxy rejects missing and executable upstream content types', () => {
        assert.strictEqual(security.isAudioContentTypeAllowed('audio/mpeg'), true);
        assert.strictEqual(security.isAudioContentTypeAllowed('video/mp4'), true);
        assert.strictEqual(security.isAudioContentTypeAllowed('text/html'), false);
        assert.strictEqual(security.isAudioContentTypeAllowed('application/javascript'), false);
        assert.strictEqual(security.isAudioContentTypeAllowed(''), false);
        assert.strictEqual(security.isAudioContentTypeAllowed(undefined), false);
    });

    await test('isAllowedAudioStreamUrl enforces host allowlist and supports dynamic registration', () => {
        assert.strictEqual(security.isAllowedAudioStreamUrl('https://aac.saavncdn.com/015/sample_320.mp4'), true);
        assert.strictEqual(security.isAllowedAudioStreamUrl('https://untrusted-host.invalid/audio.mp3'), false);
        assert.strictEqual(security.isAllowedAudioStreamUrl('http://127.0.0.1:8080/track.mp3'), false);
        security.registerTrustedMediaHost('https://cdn.example-podcast.org/show.mp3');
        assert.strictEqual(security.isAllowedAudioStreamUrl('https://cdn.example-podcast.org/show.mp3'), true);
    });

    await test('Vercel scheduled chart sync explicitly requests forced sync authentication', () => {
        const configPath = path.join(__dirname, '..', 'vercel.json');
        const vercelConfig = JSON.parse(fs.readFileSync(configPath, 'utf8'));
        const cron = (vercelConfig.crons || []).find(job => String(job.path || '').includes('/api/sync-charts'));
        assert(cron, 'Expected a scheduled chart synchronization job');
        const url = new URL(cron.path, 'https://omonk.test');
        assert.strictEqual(url.searchParams.get('force'), 'true', 'Scheduled chart sync must enter the CRON_SECRET protected path');
    });

    await test('isAuthorizedWithEnv validates CRON_SECRET timing-safely', () => {
        const prev = process.env.CRON_SECRET;
        process.env.CRON_SECRET = 'super_secret_test_token_123';
        try {
            const okBearer = security.isAuthorizedWithEnv({ headers: { authorization: 'Bearer super_secret_test_token_123' } }, ['CRON_SECRET']);
            assert.strictEqual(okBearer.authorized, true);

            const okHeader = security.isAuthorizedWithEnv({ headers: { 'x-cron-secret': 'super_secret_test_token_123' } }, ['CRON_SECRET']);
            assert.strictEqual(okHeader.authorized, true);

            const bad = security.isAuthorizedWithEnv({ headers: { authorization: 'Bearer wrong' } }, ['CRON_SECRET']);
            assert.strictEqual(bad.authorized, false);
        } finally {
            if (prev === undefined) delete process.env.CRON_SECRET;
            else process.env.CRON_SECRET = prev;
        }
    });

    await test('RateLimiter enforces max window quota cleanly via check() and allow()', () => {
        const rl = new security.RateLimiter({ windowMs: 5000, max: 2, maxEntries: 10 });
        const req = { headers: { 'x-forwarded-for': '203.0.113.10' } };
        assert.strictEqual(rl.check(req, 'test').allowed, true);
        assert.strictEqual(rl.check(req, 'test').allowed, true);
        assert.strictEqual(rl.check(req, 'test').allowed, false);
        assert.strictEqual(rl.allow('sync:203.0.113.11'), true);
        assert.strictEqual(rl.allow('sync:203.0.113.11'), true);
        assert.strictEqual(rl.allow('sync:203.0.113.11'), false);
        assert.strictEqual(security.getClientIp(req), '203.0.113.10');
    });

    await test('safeErrorMessage redacts local filesystem paths & applySecurityHeaders sets sandbox CSP', () => {
        assert.strictEqual(
            security.safeErrorMessage(new Error('ENOENT: open /Users/secret/path/file.json')),
            'Internal server error'
        );
        const h = security.applySecurityHeaders({}, { isMediaProxy: true });
        assert.strictEqual(h['X-Content-Type-Options'], 'nosniff');
        assert(String(h['Content-Security-Policy']).includes('sandbox'));
    });

    await test('HTTP API endpoints enforce stream SSRF block & force-sync auth', async () => {
        const prevCron = process.env.CRON_SECRET;
        process.env.CRON_SECRET = 'ci_cron_secret_xyz';
        const server = http.createServer(apiHandler);
        await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
        try {
            const port = server.address().port;

            const syncUnauth = await fetch(`http://127.0.0.1:${port}/api/sync-charts?force=true`);
            assert.strictEqual(syncUnauth.status, 401);

            const streamBlocked = await fetch(`http://127.0.0.1:${port}/api/stream?url=${encodeURIComponent('http://127.0.0.1:8080/internal')}`);
            assert.strictEqual(streamBlocked.status, 403);

            const verResp = await fetch(`http://127.0.0.1:${port}/api/version`);
            assert.strictEqual(verResp.status, 200);
            const verJson = await verResp.json();
            assert.strictEqual(verJson.version, '9.3.7');
        } finally {
            server.close();
            if (prevCron === undefined) delete process.env.CRON_SECRET;
            else process.env.CRON_SECRET = prevCron;
        }
    });

    await test('Static server blocks path traversal attempts', async () => {
        await new Promise(resolve => webServer.listen(0, '127.0.0.1', resolve));
        try {
            const port = webServer.address().port;
            const res = await new Promise((resolve, reject) => {
                http.get({ host: '127.0.0.1', port, path: '/../package.json' }, resolve).on('error', reject);
            });
            res.resume();
            assert.strictEqual(res.statusCode, 403);
        } finally {
            webServer.close();
        }
    });

    return { passed, failed };
}

if (require.main === module) {
    runSecurityTests().then(({ passed, failed }) => {
        console.log(`Security suite: ${passed} passed, ${failed} failed`);
        if (failed > 0) process.exit(1);
    });
}

module.exports = runSecurityTests;
