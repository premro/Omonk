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

JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'));
JSON.parse(fs.readFileSync(path.join(root, 'capacitor.config.json'), 'utf8'));
console.log('Omonk web deployment assets and configuration are present.');
