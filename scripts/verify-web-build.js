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

JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'));
JSON.parse(fs.readFileSync(path.join(root, 'capacitor.config.json'), 'utf8'));
console.log(`Omonk v${pkg.version} web deployment assets and configuration verified.`);
