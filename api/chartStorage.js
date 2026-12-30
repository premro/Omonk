'use strict';

const fs = require('fs');
const path = require('path');
const https = require('https');
const http = require('http');

const TMP_CHARTS_PATH = '/tmp/chartsData.json';
const BUNDLED_CHARTS_PATH = path.join(__dirname, 'chartsData.json');
const DEFAULT_KV_KEY = process.env.OMONK_CHARTS_KV_KEY || 'omonk:charts:snapshot:v1';
const DEFAULT_BLOB_PATH = process.env.OMONK_CHARTS_BLOB_PATH || 'omonk-charts-snapshot-v1.json';

let _ephemeralWarned = false;

function getKvConfig() {
    const url = (process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '').trim().replace(/\/+$/, '');
    const token = (process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '').trim();
    if (url && token) return { url, token, key: DEFAULT_KV_KEY };
    return null;
}

function getBlobConfig() {
    const token = (process.env.BLOB_READ_WRITE_TOKEN || '').trim();
    const readUrl = (process.env.OMONK_CHARTS_BLOB_URL || '').trim();
    if (token) return { token, readUrl, pathname: DEFAULT_BLOB_PATH };
    return null;
}

function httpJsonRequest(targetUrl, { method = 'GET', headers = {}, body = null, timeoutMs = 6000 } = {}) {
    return new Promise((resolve, reject) => {
        try {
            const parsed = new URL(targetUrl);
            const mod = parsed.protocol === 'http:' ? http : https;
            const req = mod.request({
                protocol: parsed.protocol,
                hostname: parsed.hostname,
                port: parsed.port || undefined,
                path: parsed.pathname + parsed.search,
                method,
                headers
            }, (res) => {
                const chunks = [];
                res.on('data', c => chunks.push(c));
                res.on('end', () => {
                    resolve({
                        status: res.statusCode || 200,
                        body: Buffer.concat(chunks).toString('utf8')
                    });
                });
            });
            req.on('error', reject);
            req.setTimeout(timeoutMs, () => req.destroy(new Error('Storage request timed out')));
            if (body) req.write(body);
            req.end();
        } catch (err) {
            reject(err);
        }
    });
}

function inferTruthfulQualityFromUrl(streamUrl = '', fallbackQuality = '320 kbps AAC Hi-Fi') {
    const lower = String(streamUrl || '').toLowerCase();
    if (!lower) return fallbackQuality;
    if (lower.includes('.flac')) return 'FLAC Lossless';
    if (lower.includes('.wav')) return 'WAV PCM Lossless';
    if (lower.includes('.alac')) return 'ALAC Lossless';
    if (lower.includes('_320.mp4') || lower.includes('_320.m4a')) return '320 kbps AAC Hi-Fi';
    if (lower.includes('_160.mp4') || lower.includes('_160.m4a')) return '160 kbps AAC';
    if (lower.includes('_96.mp4') || lower.includes('_96.m4a')) return '96 kbps AAC';
    if (lower.includes('.mp3')) return 'MP3 Stream';
    if (lower.includes('.mp4') || lower.includes('.m4a') || lower.includes('aac')) return '320 kbps AAC Hi-Fi';
    return fallbackQuality;
}

function inferTruthfulBitrateFromUrl(streamUrl = '') {
    const lower = String(streamUrl || '').toLowerCase();
    if (lower.includes('.flac')) return '16-bit/44.1 kHz FLAC (Source)';
    if (lower.includes('.wav')) return '24-bit/48 kHz WAV PCM';
    if (lower.includes('_320.mp4') || lower.includes('_320.m4a') || lower.includes('saavncdn')) {
        return '320 kbps AAC • Studio DSP';
    }
    if (lower.includes('_160.')) return '160 kbps AAC • Studio DSP';
    if (lower.includes('_96.')) return '96 kbps AAC • Studio DSP';
    return 'AAC Hi-Fi • Studio DSP';
}

function mergeChartSnapshot(targetChartsData, snapshot) {
    if (!snapshot || typeof snapshot !== 'object' || !snapshot.charts || typeof snapshot.charts !== 'object') {
        return false;
    }
    if (!targetChartsData.charts) targetChartsData.charts = {};
    let mergedAny = false;
    for (const lang of Object.keys(snapshot.charts)) {
        if (!targetChartsData.charts[lang]) targetChartsData.charts[lang] = {};
        for (const tf of Object.keys(snapshot.charts[lang] || {})) {
            const list = snapshot.charts[lang][tf];
            if (Array.isArray(list) && list.length > 0) {
                targetChartsData.charts[lang][tf] = list;
                mergedAny = true;
            }
        }
    }
    return mergedAny;
}

function hydrateSyncMetaFromTmp(chartsData, syncMap) {
    let lastSyncAt = 0;
    try {
        if (fs.existsSync(TMP_CHARTS_PATH)) {
            const parsed = JSON.parse(fs.readFileSync(TMP_CHARTS_PATH, 'utf8'));
            mergeChartSnapshot(chartsData, parsed);
            if (typeof parsed?._lastSyncAt === 'number' && parsed._lastSyncAt > 0) {
                lastSyncAt = parsed._lastSyncAt;
            }
            if (parsed?._syncMap && typeof parsed._syncMap === 'object' && syncMap) {
                for (const [k, ts] of Object.entries(parsed._syncMap)) {
                    if (typeof ts === 'number' && ts > 0) syncMap.set(k, ts);
                }
            }
        }
    } catch (e) {}
    return lastSyncAt;
}

let _durableHydrated = false;
let _durableHydratePromise = null;

async function hydrateFromDurableStoreIfConfigured(chartsData, syncMap, onLastSyncAt) {
    if (_durableHydrated) return true;
    const kv = getKvConfig();
    const blob = getBlobConfig();
    if (!kv && !blob) {
        _durableHydrated = true;
        return false;
    }
    if (_durableHydratePromise) return _durableHydratePromise;

    _durableHydratePromise = (async () => {
        try {
            let snapshot = null;
            if (kv) {
                const res = await httpJsonRequest(`${kv.url}/get/${encodeURIComponent(kv.key)}`, {
                    headers: { Authorization: `Bearer ${kv.token}` }
                });
                if (res.status >= 200 && res.status < 300) {
                    const wrapper = JSON.parse(res.body || '{}');
                    if (wrapper && wrapper.result) {
                        snapshot = typeof wrapper.result === 'string' ? JSON.parse(wrapper.result) : wrapper.result;
                    }
                }
            } else if (blob && blob.readUrl) {
                const res = await httpJsonRequest(blob.readUrl, { timeoutMs: 6000 });
                if (res.status >= 200 && res.status < 300) {
                    snapshot = JSON.parse(res.body || '{}');
                }
            }
            if (snapshot) {
                mergeChartSnapshot(chartsData, snapshot);
                if (typeof snapshot._lastSyncAt === 'number' && snapshot._lastSyncAt > 0 && typeof onLastSyncAt === 'function') {
                    onLastSyncAt(snapshot._lastSyncAt);
                }
                if (snapshot._syncMap && typeof snapshot._syncMap === 'object' && syncMap) {
                    for (const [k, ts] of Object.entries(snapshot._syncMap)) {
                        if (typeof ts === 'number' && ts > 0) syncMap.set(k, ts);
                    }
                }
                _durableHydrated = true;
                return true;
            }
        } catch (err) {
            console.warn('[chartStorage] Durable store hydration failed:', err.message);
        } finally {
            _durableHydrated = true;
            _durableHydratePromise = null;
        }
        return false;
    })();
    return _durableHydratePromise;
}

async function persistChartsSnapshot(chartsData, lastSyncAt, syncMap) {
    const payload = {
        charts: chartsData.charts,
        _lastSyncAt: lastSyncAt || Date.now(),
        _syncMap: syncMap ? Object.fromEntries(syncMap.entries()) : {}
    };
    const serialized = JSON.stringify(payload);
    const status = { tmp: false, bundled: false, durable: null };

    try {
        fs.writeFileSync(TMP_CHARTS_PATH, serialized, 'utf8');
        status.tmp = true;
    } catch (e) {}

    // Only write bundled repo JSON when running outside read-only serverless environments
    if (!process.env.VERCEL && !process.env.AWS_LAMBDA_FUNCTION_NAME) {
        try {
            fs.writeFileSync(BUNDLED_CHARTS_PATH, JSON.stringify(chartsData, null, 2), 'utf8');
            status.bundled = true;
        } catch (e) {}
    }

    const kv = getKvConfig();
    const blob = getBlobConfig();
    if (kv) {
        try {
            const res = await httpJsonRequest(`${kv.url}/set/${encodeURIComponent(kv.key)}`, {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${kv.token}`,
                    'Content-Type': 'application/json'
                },
                body: serialized,
                timeoutMs: 6000
            });
            status.durable = res.status >= 200 && res.status < 300 ? 'kv' : 'kv_failed';
        } catch (err) {
            status.durable = 'kv_failed';
            console.warn('[chartStorage] KV persistence failed:', err.message);
        }
    } else if (blob) {
        try {
            const res = await httpJsonRequest(`https://blob.vercel-storage.com/${encodeURIComponent(blob.pathname)}`, {
                method: 'PUT',
                headers: {
                    Authorization: `Bearer ${blob.token}`,
                    'Content-Type': 'application/json',
                    'x-api-version': '7',
                    'x-add-random-suffix': 'false'
                },
                body: serialized,
                timeoutMs: 6000
            });
            status.durable = res.status >= 200 && res.status < 300 ? 'blob' : 'blob_failed';
        } catch (err) {
            status.durable = 'blob_failed';
            console.warn('[chartStorage] Blob persistence failed:', err.message);
        }
    } else {
        status.durable = 'none';
        if ((process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME) && !_ephemeralWarned) {
            _ephemeralWarned = true;
            console.warn('[chartStorage] Durable storage not configured (set KV_REST_API_URL + KV_REST_API_TOKEN or BLOB_READ_WRITE_TOKEN). Falling back to ephemeral /tmp.');
        }
    }
    return status;
}

function getStorageBackendInfo() {
    if (getKvConfig()) return { durable: true, backend: 'kv' };
    if (getBlobConfig()) return { durable: true, backend: 'blob' };
    if (process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME) {
        return { durable: false, backend: 'tmp_ephemeral' };
    }
    return { durable: true, backend: 'local_fs' };
}

module.exports = {
    TMP_CHARTS_PATH,
    inferTruthfulQualityFromUrl,
    inferTruthfulBitrateFromUrl,
    hydrateSyncMetaFromTmp,
    hydrateFromDurableStoreIfConfigured,
    persistChartsSnapshot,
    getStorageBackendInfo
};
