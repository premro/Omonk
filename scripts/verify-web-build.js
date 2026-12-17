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
    'client/chartsData.json',
    'client/manifest.json',
    'client/sw.js',
    'api/index.js',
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

const html = fs.readFileSync(path.join(root, 'client/index.html'), 'utf8');
const localScripts = [...html.matchAll(/<script[^>]*src=["']([^"']+)["']/g)]
    .map(match => match[1])
    .filter(src => !src.startsWith('http://') && !src.startsWith('https://') && !src.startsWith('//') && !src.startsWith('/_vercel/'));
for (const src of localScripts) {
    let pathname = src.split('?')[0];
    while (pathname.startsWith('./')) pathname = pathname.slice(2);
    while (pathname.startsWith('/')) pathname = pathname.slice(1);
    const scriptPath = path.join(root, 'client', pathname);
    if (!fs.existsSync(scriptPath)) {
        throw new Error('Missing client script referenced by index.html: ' + src);
    }
}

const serviceWorker = fs.readFileSync(path.join(root, 'client/sw.js'), 'utf8');
if (!serviceWorker.includes("'./pianoRoll.js'")) {
    throw new Error('Piano roll script must be included in the service worker precache list.');
}

JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'));
JSON.parse(fs.readFileSync(path.join(root, 'capacitor.config.json'), 'utf8'));
console.log('Omonk web deployment assets and configuration are present.');
