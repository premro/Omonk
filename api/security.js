'use strict';

const dns = require('dns');
const net = require('net');
const http = require('http');
const https = require('https');
const crypto = require('crypto');

const AUDIO_STREAM_ALLOWED_SUFFIXES = [
    'saavncdn.com',
    'jiosaavn.com',
    'cdnsrv.jio.com',
    'jio.com',
    'scdn.co',
    'spotifycdn.com',
    'mzstatic.com',
    'itunes.apple.com',
    'megaphone.fm',
    'anchor.fm',
    'libsyn.com',
    'podbean.com',
    'acast.com',
    'simplecast.com',
    'transistor.fm',
    'omnycontent.com',
    'audioboom.com',
    'buzzsprout.com',
    'spreaker.com',
    'soundcloud.com',
    'sndcdn.com',
    'podtrac.com',
    'pdst.fm',
    'chrt.fm',
    'prx.org',
    'bbc.co.uk',
    'bbci.co.uk',
    'npr.org',
    'art19.com',
    'captivate.fm',
    'redcircle.com',
    'pinecast.com',
    'podigee.com',
    'blubrry.com',
    'cloudfront.net',
    'akamaized.net',
    'fastly.net',
    'googleapis.com',
    'googlevideo.com',
    'amazonaws.com',
    'spotify.com',
    'ivoox.com',
    'subtitles.fm',
    'streamguys1.com',
    'audio-ssl.itunes.apple.com'
];

const envExtraHosts = String(process.env.OMONK_ALLOWED_STREAM_HOSTS || '')
    .split(',')
    .map(s => s.trim().toLowerCase().replace(/^\*\./, '').replace(/\.+$/, ''))
    .filter(Boolean);

const STATIC_ALLOWED_MEDIA_SUFFIXES = new Set([
    ...AUDIO_STREAM_ALLOWED_SUFFIXES,
    ...envExtraHosts
]);

const DYNAMIC_MEDIA_HOST_LIMIT = 600;
const dynamicTrustedMediaHosts = new Set();

function normalizeHostname(rawHost) {
    if (typeof rawHost !== 'string') return '';
    return rawHost.trim().replace(/^\[|\]$/g, '').replace(/\.+$/, '').toLowerCase();
}

function hostMatchesSuffix(host, suffix) {
    if (!host || !suffix) return false;
    return host === suffix || host.endsWith('.' + suffix);
}

function isNonStandardIpLiteral(host) {
    if (!host) return true;
    // Reject single-integer IPs, hex IPs (0x7f000001), or octal dotted quads (0177.0.0.1)
    if (/^(0x[0-9a-f]+|\d+)$/i.test(host)) return true;
    const parts = host.split('.');
    if (parts.length >= 2 && parts.length <= 4 && parts.every(p => /^(0x[0-9a-f]+|0[0-7]+|\d+)$/i.test(p))) {
        if (parts.length !== 4) return true;
        if (parts.some(p => /^0x/i.test(p) || (p.length > 1 && p.startsWith('0')))) return true;
    }
    return false;
}

function parseIpv4MappedIpv6ToIpv4(lowerIp) {
    // Handles both ::ffff:127.0.0.1 and expanded/compressed hex ::ffff:7f00:1 / 0:0:0:0:0:ffff:7f00:0001
    if (!lowerIp.includes('ffff:')) return null;
    const dotted = lowerIp.match(/(?:^|:)ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/i);
    if (dotted) return dotted[1];
    const hexMatch = lowerIp.match(/(?:^|:)ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i);
    if (hexMatch) {
        const hi = parseInt(hexMatch[1], 16);
        const lo = parseInt(hexMatch[2], 16);
        return `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
    }
    return null;
}

function isPrivateOrBlockedIp(ip) {
    if (!ip) return true;
    let lower = String(ip).trim().replace(/^\[|\]$/g, '').toLowerCase();
    const zoneIdx = lower.indexOf('%');
    if (zoneIdx !== -1) lower = lower.slice(0, zoneIdx);
    if (!lower) return true;

    if (lower === '::' || lower === '::1' || lower === '0.0.0.0' || lower === '0:0:0:0:0:0:0:0' || lower === '0:0:0:0:0:0:0:1') {
        return true;
    }

    const mappedV4 = parseIpv4MappedIpv6ToIpv4(lower);
    if (mappedV4) {
        return isPrivateOrBlockedIp(mappedV4);
    }

    // 6to4 (2002::/16) or Teredo (2001:0000::/32) or NAT64 (64:ff9b::/96) can embed internal IPv4
    if (lower.startsWith('64:ff9b:') || lower.startsWith('2002:') || lower.startsWith('100::')) {
        return true;
    }

    const ipv4Match = lower.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (ipv4Match) {
        const a = Number(ipv4Match[1]);
        const b = Number(ipv4Match[2]);
        const c = Number(ipv4Match[3]);
        const d = Number(ipv4Match[4]);
        if ([a, b, c, d].some(n => n < 0 || n > 255)) return true;

        if (a === 0 || a === 10 || a === 127) return true;
        if (a === 100 && b >= 64 && b <= 127) return true;      // CGNAT 100.64.0.0/10
        if (a === 169 && b === 254) return true;                 // Link-local / cloud metadata
        if (a === 172 && b >= 16 && b <= 31) return true;        // RFC1918
        if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
        if (a === 192 && b === 168) return true;                 // RFC1918
        if (a === 198 && (b === 18 || b === 19)) return true;    // Benchmarking
        if (a === 198 && b === 51 && c === 100) return true;     // TEST-NET-2
        if (a === 203 && b === 0 && c === 113) return true;      // TEST-NET-3
        if (a >= 224) return true;                               // Multicast & Reserved
        return false;
    }

    // IPv6 private, link-local, unique-local, multicast, loopback ranges
    if (
        lower.startsWith('fe8') || lower.startsWith('fe9') ||
        lower.startsWith('fea') || lower.startsWith('feb') ||
        lower.startsWith('fc') || lower.startsWith('fd') ||
        lower.startsWith('ff') || lower.startsWith('0:')
    ) {
        return true;
    }

    return !net.isIPv6(lower);
}

function isSafeExternalHttpUrl(rawUrl, options = {}) {
    try {
        const allowHttp = options.allowHttp !== false;
        const parsed = new URL(String(rawUrl || '').trim());
        if (parsed.protocol !== 'https:' && !(allowHttp && parsed.protocol === 'http:')) {
            return false;
        }
        if (parsed.username || parsed.password) {
            return false;
        }
        const host = normalizeHostname(parsed.hostname);
        if (
            !host ||
            host === 'localhost' ||
            host.endsWith('.localhost') ||
            host.endsWith('.local') ||
            host.endsWith('.internal') ||
            host.endsWith('.arpa') ||
            host.endsWith('.lan')
        ) {
            return false;
        }
        if (isNonStandardIpLiteral(host)) {
            return false;
        }
        if (net.isIP(host) && isPrivateOrBlockedIp(host)) {
            return false;
        }
        if (Array.isArray(options.allowedHosts)) {
            const exactHosts = options.allowedHosts.map(normalizeHostname).filter(Boolean);
            if (!exactHosts.includes(host)) return false;
        }
        if (options.allowedSuffixes && Array.isArray(options.allowedSuffixes)) {
            const matched = options.allowedSuffixes.some(s => hostMatchesSuffix(host, normalizeHostname(s)));
            if (!matched) return false;
        }
        return true;
    } catch (e) {
        return false;
    }
}

function registerTrustedMediaHost(rawUrl) {
    try {
        if (!isSafeExternalHttpUrl(rawUrl)) return false;
        const parsed = new URL(String(rawUrl).trim());
        const host = normalizeHostname(parsed.hostname);
        if (!host || net.isIP(host)) return false;
        if (dynamicTrustedMediaHosts.has(host)) {
            dynamicTrustedMediaHosts.delete(host);
        } else if (dynamicTrustedMediaHosts.size >= DYNAMIC_MEDIA_HOST_LIMIT) {
            const oldest = dynamicTrustedMediaHosts.values().next().value;
            if (oldest) dynamicTrustedMediaHosts.delete(oldest);
        }
        dynamicTrustedMediaHosts.add(host);
        return true;
    } catch (e) {
        return false;
    }
}

function isAllowedAudioStreamUrl(rawUrl, options = {}) {
    if (!isSafeExternalHttpUrl(rawUrl, { allowHttp: options.allowHttp !== false })) {
        return false;
    }
    try {
        const parsed = new URL(String(rawUrl).trim());
        const host = normalizeHostname(parsed.hostname);
        if (!host || net.isIP(host)) return false;
        for (const suffix of STATIC_ALLOWED_MEDIA_SUFFIXES) {
            if (hostMatchesSuffix(host, suffix)) return true;
        }
        if (dynamicTrustedMediaHosts.has(host)) return true;
        return false;
    } catch (e) {
        return false;
    }
}

async function resolveAndVerifyPublicIp(hostname) {
    const host = normalizeHostname(hostname);
    if (!host || isNonStandardIpLiteral(host)) {
        throw new Error('Blocked invalid host');
    }
    if (net.isIP(host)) {
        if (isPrivateOrBlockedIp(host)) {
            throw new Error('Blocked private or loopback IP');
        }
        return [{ address: host, family: net.isIPv6(host) ? 6 : 4 }];
    }
    const records = await dns.promises.lookup(host, { all: true, verbatim: true });
    if (!Array.isArray(records) || records.length === 0) {
        throw new Error('DNS lookup returned no addresses');
    }
    for (const rec of records) {
        if (!rec || !rec.address || isPrivateOrBlockedIp(rec.address)) {
            throw new Error('DNS resolved to a private or blocked IP address');
        }
    }
    return records;
}

function createPinnedLookup(records) {
    return function pinnedLookup(_hostname, options, callback) {
        const cb = typeof options === 'function' ? options : callback;
        const opts = typeof options === 'object' && options ? options : {};
        const wantedFamily = opts.family === 4 || opts.family === 6 ? opts.family : 0;
        const filtered = wantedFamily ? records.filter(r => r.family === wantedFamily) : records;
        const pool = filtered.length > 0 ? filtered : records;
        if (opts.all) {
            return cb(null, pool.map(r => ({ address: r.address, family: r.family })));
        }
        const first = pool[0];
        return cb(null, first.address, first.family);
    };
}

function isAudioContentTypeAllowed(contentType) {
    if (typeof contentType !== 'string' || !contentType.trim()) return false;
    const base = contentType.split(';')[0].trim().toLowerCase();
    if (!base) return false;
    const blocked = [
        'text/html',
        'application/xhtml+xml',
        'image/svg+xml',
        'application/javascript',
        'text/javascript',
        'application/ecmascript',
        'text/xml',
        'application/xml'
    ];
    if (blocked.includes(base)) return false;
    return (
        base.startsWith('audio/') ||
        base === 'application/ogg' ||
        base === 'application/octet-stream' ||
        base === 'binary/octet-stream' ||
        base === 'video/mp4' ||
        base === 'application/mp4' ||
        base === 'application/vnd.apple.mpegurl' ||
        base === 'application/x-mpegurl'
    );
}

async function safeRequestRaw(rawUrl, options = {}) {
    const maxRedirects = Number.isFinite(options.maxRedirects) ? options.maxRedirects : 5;
    const timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : 8000;
    const maxBytes = Number.isFinite(options.maxBytes) ? options.maxBytes : 8 * 1024 * 1024;
    const method = (options.method || 'GET').toUpperCase();
    const allowHttp = options.allowHttp !== false;
    const validateUrlFn = options.validateUrlFn || ((u) => isSafeExternalHttpUrl(u, {
        allowHttp,
        allowedHosts: options.allowedHosts,
        allowedSuffixes: options.allowedSuffixes
    }));

    let currentUrl = String(rawUrl || '').trim();
    for (let hop = 0; hop <= maxRedirects; hop++) {
        if (!validateUrlFn(currentUrl)) {
            throw new Error('Blocked unsafe or disallowed external URL');
        }
        const parsed = new URL(currentUrl);
        const records = await resolveAndVerifyPublicIp(parsed.hostname);
        const client = parsed.protocol === 'https:' ? https : http;
        const headers = Object.assign({
            'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
        }, options.headers || {});

        const result = await new Promise((resolve, reject) => {
            const req = client.request({
                protocol: parsed.protocol,
                hostname: parsed.hostname,
                port: parsed.port || undefined,
                path: parsed.pathname + parsed.search,
                method,
                headers,
                lookup: createPinnedLookup(records)
            }, (res) => {
                if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
                    res.resume();
                    let nextUrl = '';
                    try {
                        nextUrl = new URL(res.headers.location, currentUrl).href;
                    } catch (e) {
                        return reject(new Error('Invalid redirect URL'));
                    }
                    return resolve({ redirect: nextUrl, status: res.statusCode });
                }

                const chunks = [];
                let total = 0;
                res.on('data', (chunk) => {
                    total += chunk.length;
                    if (total > maxBytes) {
                        res.destroy(new Error('Upstream response exceeded size limit'));
                        return;
                    }
                    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
                });
                res.on('end', () => {
                    resolve({
                        status: res.statusCode || 200,
                        headers: res.headers || {},
                        body: Buffer.concat(chunks).toString('utf8'),
                        finalUrl: currentUrl
                    });
                });
                res.on('error', reject);
            });
            req.on('error', reject);
            req.setTimeout(timeoutMs, () => {
                req.destroy(new Error('Upstream request timed out'));
            });
            if (options.body) {
                req.write(options.body);
            }
            req.end();
        });

        if (result.redirect) {
            currentUrl = result.redirect;
            continue;
        }
        return result;
    }
    throw new Error('Too many redirects');
}

function getClientIp(req) {
    const fwd = String(req?.headers?.['x-forwarded-for'] || '').split(',')[0].trim();
    return fwd || req?.socket?.remoteAddress || 'unknown';
}

function readJsonBody(req, maxBytes = 128 * 1024) {
    return new Promise((resolve, reject) => {
        if (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) {
            return resolve(req.body);
        }
        const chunks = [];
        let total = 0;
        let settled = false;
        const fail = (statusCode, message) => {
            if (settled) return;
            settled = true;
            const err = new Error(message);
            err.statusCode = statusCode;
            reject(err);
        };
        const succeed = (data) => {
            if (settled) return;
            settled = true;
            resolve(data);
        };
        req.on('data', (chunk) => {
            if (settled) return;
            const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
            total += buf.length;
            if (total > maxBytes) {
                try { req.destroy(); } catch (e) {}
                fail(413, 'Request payload too large');
                return;
            }
            chunks.push(buf);
        });
        req.on('end', () => {
            if (settled) return;
            const raw = Buffer.concat(chunks).toString('utf8').trim();
            if (!raw) return succeed({});
            try {
                const parsed = JSON.parse(raw);
                if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
                    return fail(400, 'JSON object body required');
                }
                return succeed(parsed);
            } catch (e) {
                return fail(400, 'Invalid JSON body');
            }
        });
        req.on('error', () => fail(400, 'Malformed request stream'));
    });
}

function timingSafeSecretEquals(provided, expected) {
    if (typeof provided !== 'string' || typeof expected !== 'string') return false;
    if (!provided || !expected) return false;
    const hA = crypto.createHash('sha256').update(provided).digest();
    const hB = crypto.createHash('sha256').update(expected).digest();
    return crypto.timingSafeEqual(hA, hB);
}

function extractBearerOrHeaderSecret(req, headerNames = []) {
    const headers = (req && req.headers) || {};
    const auth = String(headers.authorization || headers.Authorization || '').trim();
    if (auth.toLowerCase().startsWith('bearer ')) {
        return auth.slice(7).trim();
    }
    for (const h of headerNames) {
        const val = headers[h.toLowerCase()];
        if (typeof val === 'string' && val.trim()) {
            return val.trim();
        }
    }
    return '';
}

function isAuthorizedWithEnv(req, envKeys = ['CRON_SECRET']) {
    const keys = Array.isArray(envKeys) ? envKeys : [envKeys];
    const provided = extractBearerOrHeaderSecret(req, ['x-cron-secret', 'x-omonk-secret', 'x-admin-secret']);
    if (!provided) return { configured: false, authorized: false };
    let anyConfigured = false;
    for (const key of keys) {
        const expected = String(process.env[key] || '').trim();
        if (expected) {
            anyConfigured = true;
            if (timingSafeSecretEquals(provided, expected)) {
                return { configured: true, authorized: true };
            }
        }
    }
    return { configured: anyConfigured, authorized: false };
}

function hasAnyEnvSecret(envKeys = ['CRON_SECRET']) {
    const keys = Array.isArray(envKeys) ? envKeys : [envKeys];
    return keys.some(k => Boolean(String(process.env[k] || '').trim()));
}

class RateLimiter {
    constructor({ windowMs = 60 * 1000, max = 30, maxEntries = 2000 } = {}) {
        this.windowMs = windowMs;
        this.max = max;
        this.maxEntries = maxEntries;
        this.buckets = new Map();
    }

    getClientKey(req, suffix = '') {
        return `${getClientIp(req)}:${suffix}`;
    }

    _checkBucketKey(key) {
        const now = Date.now();
        let entry = this.buckets.get(key);
        if (!entry || (now - entry.windowStart) >= this.windowMs) {
            entry = { windowStart: now, count: 0 };
        }
        entry.count += 1;
        if (this.buckets.has(key)) {
            this.buckets.delete(key);
        } else if (this.buckets.size >= this.maxEntries) {
            const oldest = this.buckets.keys().next().value;
            if (oldest) this.buckets.delete(oldest);
        }
        this.buckets.set(key, entry);
        return {
            allowed: entry.count <= this.max,
            remaining: Math.max(0, this.max - entry.count),
            resetAt: entry.windowStart + this.windowMs
        };
    }

    check(req, suffix = '') {
        const key = typeof req === 'string' ? req : this.getClientKey(req, suffix);
        return this._checkBucketKey(key);
    }

    allow(keyOrReq, suffix = '') {
        return this.check(keyOrReq, suffix).allowed;
    }
}

function applySecurityHeaders(target = {}, { isMediaProxy = false } = {}) {
    const isRes = Boolean(target && typeof target.setHeader === 'function');
    const out = isRes ? {} : Object.assign({}, target);
    out['X-Content-Type-Options'] = 'nosniff';
    out['Referrer-Policy'] = 'strict-origin-when-cross-origin';
    if (isMediaProxy) {
        out['Content-Security-Policy'] = "default-src 'none'; sandbox";
        out['X-Frame-Options'] = 'DENY';
    }
    if (isRes) {
        for (const [k, v] of Object.entries(out)) {
            try { target.setHeader(k, v); } catch (e) {}
        }
        return target;
    }
    return out;
}

function safeErrorMessage(err, fallback = 'Internal server error') {
    if (!err || !err.message) return fallback;
    const msg = String(err.message);
    if (/\/[^\s]+|\\[^\s]+|ECONNREFUSED|EACCES|ENOENT|stack/i.test(msg)) {
        return fallback;
    }
    return msg.slice(0, 180);
}

module.exports = {
    AUDIO_STREAM_ALLOWED_SUFFIXES,
    STATIC_ALLOWED_MEDIA_SUFFIXES,
    normalizeHostname,
    isPrivateOrBlockedIp,
    isSafeExternalHttpUrl,
    registerTrustedMediaHost,
    isAllowedAudioStreamUrl,
    resolveAndVerifyPublicIp,
    createPinnedLookup,
    isAudioContentTypeAllowed,
    safeRequestRaw,
    getClientIp,
    readJsonBody,
    timingSafeSecretEquals,
    isAuthorizedWithEnv,
    hasAnyEnvSecret,
    RateLimiter,
    applySecurityHeaders,
    safeErrorMessage
};
