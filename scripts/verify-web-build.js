const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const requiredFiles = [
    'client/index.html',
    'client/styles.css',
    'client/app.js',
    'client/player.js',
    'client/media-session-service.js',
    'client/artwork-resolver.js',
    'client/algorithm.js',
    'client/vibeEngine.js',
    'client/recommender.js',
    'client/offline.js',
    'client/lyrics.js',
    'client/importer.js',
    'client/miniplayer.js',
    'client/pianoRoll.js',
    'client/profile.js',
    'client/chartsData.json',
    'client/version.json',
    'client/manifest.json',
    'client/sw.js',
    'api/index.js',
    'api/security.js',
    'api/chartStorage.js',
    'vercel.json',
    'capacitor.config.json'
];

for (const relativePath of requiredFiles) {
    const filePath = path.join(root, relativePath);
    if (!fs.existsSync(filePath)) {
        throw new Error('Missing required deployment file: ' + relativePath);
    }
}

const manifest = JSON.parse(fs.readFileSync(path.join(root, 'client/manifest.json'), 'utf8'));
for (const icon of manifest.icons || []) {
    const iconPath = path.join(root, 'client', icon.src.split('?')[0]);
    if (!fs.existsSync(iconPath)) {
        throw new Error('Missing PWA icon: ' + icon.src);
    }
}

const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const clientVersion = JSON.parse(fs.readFileSync(path.join(root, 'client/version.json'), 'utf8'));
if (pkg.version !== clientVersion.version) {
    throw new Error(`Version mismatch: package.json=${pkg.version} vs client/version.json=${clientVersion.version}`);
}

const html = fs.readFileSync(path.join(root, 'client/index.html'), 'utf8');
const clientRoot = path.join(root, 'client');
const scriptSources = [...html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/g)]
    .map(match => match[1])
    .filter(src => !/^(?:https?:)?\/\//i.test(src) && !src.startsWith('/_vercel/'));
if (scriptSources.length === 0) {
    throw new Error('No local application scripts were found in client/index.html');
}
for (const src of scriptSources) {
    const relative = decodeURIComponent(src.split('?')[0]).replace(/^\//, '');
    const target = path.resolve(clientRoot, relative);
    if (!target.startsWith(clientRoot + path.sep) || !fs.existsSync(target) || !fs.statSync(target).isFile()) {
        throw new Error('Missing or invalid application script: ' + src);
    }
    const queryVersion = new URLSearchParams(src.split('?')[1] || '').get('v');
    if (queryVersion && queryVersion !== pkg.version) {
        throw new Error(`Script version mismatch for ${src}: expected ${pkg.version}`);
    }
}

const serviceWorker = fs.readFileSync(path.join(clientRoot, 'sw.js'), 'utf8');
const cacheMatch = serviceWorker.match(/const CACHE_NAME = ['"]lossless-studio-v([^'"]+)['"]/);
if (!cacheMatch || cacheMatch[1] !== pkg.version) {
    throw new Error(`Service Worker cache version mismatch: expected ${pkg.version}, found ${cacheMatch ? cacheMatch[1] : 'missing'}`);
}
const assetsMatch = serviceWorker.match(/const ASSETS\s*=\s*\[([\s\S]*?)\];/);
if (!assetsMatch) throw new Error('Service Worker ASSETS list is missing');
const precacheAssets = [...assetsMatch[1].matchAll(/['"]([^'"]+)['"]/g)].map(match => match[1]);
for (const asset of precacheAssets) {
    const relative = decodeURIComponent(asset.split('?')[0]).replace(/^\.\//, '');
    const target = path.resolve(clientRoot, relative || '.');
    if (target !== clientRoot && !target.startsWith(clientRoot + path.sep)) {
        throw new Error('Service Worker asset escapes the client directory: ' + asset);
    }
    if (!fs.existsSync(target)) {
        throw new Error('Missing Service Worker precache asset: ' + asset);
    }
}


if (manifest.version && manifest.version !== pkg.version) {
    throw new Error(`Manifest version mismatch: package.json=${pkg.version} vs client/manifest.json=${manifest.version}`);
}
for (const icon of manifest.icons || []) {
    const iconQ = new URLSearchParams((icon.src || '').split('?')[1] || '').get('v');
    if (iconQ && iconQ !== pkg.version) {
        throw new Error(`Manifest icon version mismatch for ${icon.src}: expected ${pkg.version}`);
    }
}
const apiIndexSrc = fs.readFileSync(path.join(root, 'api/index.js'), 'utf8');
if (!apiIndexSrc.includes(`version: '${pkg.version}'`)) {
    throw new Error(`api/index.js version mismatch: expected ${pkg.version}`);
}
for (const match of html.matchAll(/(?:href|src)=["']([^"']+\?v=([^"'&]+))["']/g)) {
    const refUrl = match[1];
    const refVer = match[2];
    if (refVer !== pkg.version) {
        throw new Error(`index.html asset version mismatch for ${refUrl}: expected ${pkg.version}`);
    }
}

JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'));
JSON.parse(fs.readFileSync(path.join(root, 'capacitor.config.json'), 'utf8'));
console.log(`Omonk v${pkg.version} web deployment assets, script graph and service worker precache verified.`);
