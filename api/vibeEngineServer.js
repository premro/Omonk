'use strict';

const security = require('./security');
const chartStorage = require('./chartStorage');
const searchEngine = require('./searchEngine');
const resolveEngine = require('./resolveEngine');
const chartsData = require('./chartsData.json');

const VIBE_UPSTREAM_HOSTS = ['itunes.apple.com', 'api.deezer.com', 'www.youtube.com'];
const CACHE_TTL_MS = 30 * 60 * 1000;
const radioCache = new Map();
const itunesCache = new Map();
const deezerCache = new Map();
const ytMixCache = new Map();
const ytResolveCache = new Map();

function getCached(map, key) {
    const entry = map.get(key);
    if (!entry) return null;
    if (Date.now() - entry.at > CACHE_TTL_MS) {
        map.delete(key);
        return null;
    }
    // Refresh insertion order for LRU behavior
    map.delete(key);
    map.set(key, entry);
    return entry.val;
}

function setCached(map, key, val, maxSize = 250) {
    if (map.has(key)) map.delete(key);
    while (map.size >= maxSize) {
        const oldestKey = map.keys().next().value;
        if (oldestKey === undefined) break;
        map.delete(oldestKey);
    }
    map.set(key, { at: Date.now(), val });
}

async function httpsJsonRequest(urlString, options = {}) {
    const { method = 'GET', headers = {}, body = null, timeoutMs = 2200 } = options;
    try {
        const parsed = new URL(String(urlString || ''));
        if (parsed.protocol !== 'https:') return null;
        const payload = body
            ? (typeof body === 'string' ? body : JSON.stringify(body))
            : null;
        const res = await security.safeRequestRaw(urlString, {
            method,
            headers: {
                'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
                'Accept': 'application/json',
                ...headers
            },
            body: payload,
            timeoutMs,
            maxRedirects: 2,
            maxBytes: 2 * 1024 * 1024,
            allowHttp: false,
            allowedHosts: VIBE_UPSTREAM_HOSTS
        });
        if (!res || res.statusCode < 200 || res.statusCode >= 300 || !res.body) {
            return null;
        }
        return JSON.parse(res.body.toString('utf8'));
    } catch (e) {
        return null;
    }
}

function normalizeCanonicalTitle(title) {
    if (!title) return '';
    return String(title)
        .toLowerCase()
        .replace(/\(from\s+["']?.*?["']?\)/gi, '')
        .replace(/[\(\[].*?[\)\]]/g, '')
        .replace(/\b(remastered|re-mastered|original motion picture soundtrack|full video|lyrical|lyrics|audio|video song|version|reprise|male|female|duet|explicit|album version|radio edit)\b/gi, '')
        .replace(/[^a-z0-9\u0B80-\u0BFF\u0900-\u097F\u0C00-\u0C7F\u0D00-\u0D7F\u0C80-\u0CFF\u0A00-\u0A7F]/g, '')
        .trim();
}

function normalizeCanonicalWords(title) {
    if (!title) return '';
    return String(title)
        .toLowerCase()
        .replace(/\(from\s+["']?.*?["']?\)/gi, ' ')
        .replace(/[\(\[].*?[\)\]]/g, ' ')
        .replace(/\b(remastered|re-mastered|original motion picture soundtrack|ost|full video|lyrical|lyrics|audio|video song|version|reprise|male|female|duet|explicit|album version|radio edit|unplugged|acoustic|slowed|reverb|lofi|lo-fi)\b/gi, ' ')
        .replace(/[^a-z0-9\u0B80-\u0BFF\u0900-\u097F\u0C00-\u0C7F\u0D00-\u0D7F\u0A00-\u0A7F\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function isSameSongOrReprise(candTitle, seedTitle) {
    if (!candTitle || !seedTitle) return false;
    const sc = normalizeCanonicalTitle(candTitle);
    const ss = normalizeCanonicalTitle(seedTitle);
    if (!sc || !ss) return false;
    if (sc === ss) return true;
    const sw = normalizeCanonicalWords(candTitle);
    const rw = normalizeCanonicalWords(seedTitle);
    if (!sw || !rw) return false;
    if (sw === rw) return true;
    // Prevent numbered titles like "Vibe Song 1" vs "Vibe Song 10" from colliding
    const sNum = sw.match(/(\d+)$/);
    const rNum = rw.match(/(\d+)$/);
    if (sNum && rNum && sNum[1] !== rNum[1]) return false;
    if (rw.length >= 6 && (sw.startsWith(rw + ' ') || sw.endsWith(' ' + rw) || sw.includes(' ' + rw + ' '))) return true;
    if (sw.length >= 6 && (rw.startsWith(sw + ' ') || rw.endsWith(' ' + sw) || rw.includes(' ' + sw + ' '))) return true;
    return false;
}

const KNOWN_COMPOSERS = [
    'yuvan shankar raja', 'a.r. rahman', 'ar rahman', 'anirudh ravichander', 'anirudh',
    'harris jayaraj', 'ilaiyaraaja', 'ilayaraja', 'santhosh narayanan', 'g.v. prakash',
    'gv prakash', 'vidyasagar', 'deva', 'd. imman', 'imman', 'hiphop tamizha',
    'sai abhyankkar', 'sean roldan', 'sam c.s.', 'thaman', 'devi sri prasad',
    'pritam', 'vishal-shekhar', 'amit trivedi', 'shankar-ehsaan-loy', 'sushin shyam',
    'm.m. keeravani', 'mani sharma'
];

function pickComposerOrPrimaryArtist(artStr) {
    if (!artStr) return '';
    const parts = String(artStr).split(/[,&]/).map(p => p.replace(/[.\-_]/g, ' ').trim()).filter(Boolean);
    for (const p of parts) {
        const low = p.toLowerCase();
        if (KNOWN_COMPOSERS.some(c => low.includes(c.replace(/\./g, '')) || c.replace(/\./g, '').includes(low))) {
            return p;
        }
    }
    return parts[0] || '';
}

function cleanArtistKey(art) {
    if (!art) return '';
    const picked = pickComposerOrPrimaryArtist(art);
    return (picked || String(art).split(/[,&]/)[0]).replace(/[.\-_]/g, ' ').trim().toLowerCase();
}

function cleanAlbumKey(alb) {
    if (!alb) return '';
    return String(alb)
        .replace(/\(.*?\)/g, '')
        .replace(/original motion picture soundtrack|soundtrack|single|ost|ep|theme|deluxe|edition/gi, '')
        .trim()
        .toLowerCase();
}

const TRIBUTE_OR_JUNK_RE = /\b(karaoke|instrumental|minus\s*one|party\s*tyme|prosource|ameritz|serene\s*songs|made\s*pop|made\s*famous\s*by|in\s*the\s*style\s*of|type\s*beat|style\s*\)|soundalike|tribute\s*version|tribute\s*to|cover\s*version|backing\s*version|kidz\s*bop|music\s*box|lullaby\s*version|piano\s*tribute|string\s*quartet|hello\s*i'?m|thirukkural|thirupathigam|namasivaya|kolaru|sloka|stotram|mantra|discourse|audiobook|dialogue|slowed|reverb|8d\s*audio|sped\s*up|spedup|nightcore|mashup|jukebox|non\s*stop|megamix|ringtone|8-?bit|chiptune|midi\s*version|a\s*cappella|acapella)\b/i;

const SAD_VIBE_RE = /\b(sad|pathos|heartbreak|valikudhu|valiye|pirinthathu|pirivu|thanimai|azhugai|kanave|uyirin|kanmani|cheemayi|thenpaandi|thenpandi|thendral vandhu|amma endru|aarariraro|kanne kalaimane|poove sempoove|pogadhe|oru kal|yaen ennai|channa mereya|agar tum saath ho|tujhe bhula diya|kabira|bekhayali|judai|luka chuppi|ae dil hai|kal ho na|someone like you|hello adele|when we were young|easy on me|all i ask|fix you|the scientist|the night we met|all too well|lovely|arcade|drivers license|grief|tears|cry|pain|alone|lonely|broken|hurt|goodbye|miss you|empty|soga|sogam|glimpse of us|die with a smile|let her go|skinny love|stay with me)\b/i;
const DANCE_VIBE_RE = /\b(kuthu|dance|party|club|edm|disco|dappan|item|dj|thara local|jala jala|arabic kuthu|halamithi habibo|jimikki|dhol|nacho|fast|gym|power|alappara|bottle|machi|tasmac|sarakku|vethalaiya|vethala|potendi|billa|mankatha|baila|bailaa|thiruvizha|dappankuthu|aaluma|doluma|marana mass|vaathi coming|naa ready|jalabulanjangu|jalabulajangu|sodakku|otha sollaala|chinna machan|appadi podu|apdi podu|o podu|nakka mukka|jithu jilladi|danga maari|donu donu|why this kolaveri|saroja|jalsa|manmadha raasa|taxi taxi|urvasi|mukkala|chikku bukku|rowdy baby|selfie pulla|kaavaalaa|kaavaala|chill bro|verithanam|pathala|guleba|kutti story|dandanakka|whistle podu|manasilaayo|golden sparrow|matta|sawadeeka|kanimaa|chikitu|monica|jinguchaa|ranjithame|dippam dappam|adhaaru|karuthavanlaam|galeejaam|tasakku|kasu panam|local boys|kalasala|kurchi madathapetti|peelings|oo antava|naatu naatu|makkamishi|og sambavam|jolly o gymkhana|private party|kalyana vayasu|takkaru|senjitaley|pakkam vanthu|palanadhu|theri baby|adangaatha asuran|hunter vantaar|katchi sera|aasa kooda|illuminati|peppy|upbeat|funk|bhangra|lungi dance|badtameez|kar gayi chull|kala chashma|blinding lights|starboy|save your tears|after hours|levitating|don'?t start now|physical|espresso|uptown funk|can'?t stop the feeling|titanium|wake me up|closer|hips don'?t lie|dynamite|butter|gangnam|electronic|synthwave|synthpop|house|techno|trap|hip-hop|hip hop|r&b\/soul|pop|rhythm|groove|banger)\b/i;
const MASS_VIBE_RE = /\b(mass|anthem|brass|hero|intro|whistle|thala|badass|hukum|tiger|jailer|master|leo|beast|vikram|roar|bgm|theme|veera|veezha veera|hunter|raavana|god mode|powerhouse|bloody sweet|kaththi|mersal|theri|kabali|neruppu da|aalaporan|petta|teaser|believer|thunder|natural|enemy|bones|starboy|humble|sicko mode|goosebumps|rap|drill)\b/i;
const CHILL_VIBE_RE = /\b(chill|lofi|lo-fi|relax|peace|calm|coffee|midnight|breeze|ambient|aesthetic|unplugged|lullaby|midnight city|ocean eyes|vienna|put your head on my shoulder|golden hour|dandelions|snowfall|sweater weather|night changes|sunflower|circles|acoustic|indie)\b/i;
const DEVOTIONAL_VIBE_RE = /\b(devotional|bhajan|carnatic|classical|raga|temple|flute|violin|nadaswaram|sloka|stotram|om|shiva|krishna|murugan|ayyappa|bakthi|bhakti|suprabhatam|gospel|worship|choral)\b/i;
const ROMANTIC_VIBE_RE = /\b(kadhal|kaadhal|love|romance|romantic|anbe|nenjam|vizhi|heart|soft|sweet|duet|priya|prema|ishq|pyaar|pyar|mohabbat|tum hi ho|kesariya|perfect|ennavale|munbe vaa|vaseegara|poongatrile|uyire|suttrum vizhi|new york nagaram|moongil thottam|thalli pogathey|pookkale|nenjukkul|ennodu nee|hosanna|vinnaithaandi|venmathiye|all of me|thinking out loud|until i found you|blue yung kai|die with a smile|lover|a thousand years|can'?t help falling|aashiqui|sanam|humnava|kaun tujhe|chahun main|apna bana le|raataan lambiyan|raabta|khairiyat|shayad|gerua|tum mile|zaalima|tere sang yaara|janam janam|pehle bhi main|sahiba|chand sifarish|bheegi si|pal|enna solla|kannaana kanney|vennilave|malargale)\b/i;
const KUTHU_VOCALIST_RE = /\b(anthony\s*daasan|velmurugan|gana\s*bala|gaana\s*bala|gaana\s*ulaganathan|rokesh|baba\s*sehgal|t\.?\s*rajendar|premgi\s*amaren|l\.?\s*r\.?\s*eswari|sukhbir|daler\s*mehndi|mika\s*singh|yo\s*yo\s*honey\s*singh|badshah|diljit\s*dosanjh|karan\s*aujla|nakash\s*aziz|benny\s*dayal)\b/i;

const CLASSIC_ARTIST_RE = /\b(t\.?\s*m\.?\s*soundararajan|l\.?\s*r\.?\s*eswari|p\.?\s*susheela|m\.?\s*s\.?\s*viswanathan|k\.?\s*v\.?\s*mahadevan|a\.?\s*m\.?\s*rajah|ghantasala|p\.?\s*b\.?\s*srinivas|malaysia\s*vasudevan|lata\s*mangeshkar|kishore\s*kumar|mohammed\s*rafi|asha\s*bhosle|mukesh|manna\s*dey|elvis|frank\s*sinatra|beatles|queen|michael\s*jackson|abba|bee\s*gees)\b/i;

function normalizeLanguageTag(value) {
    const tag = String(value || '').toLowerCase().trim().replace(/_/g, '-').split('-')[0];
    const aliases = {
        ta: 'tamil', tam: 'tamil', tamil: 'tamil', en: 'english', eng: 'english', english: 'english',
        hi: 'hindi', hin: 'hindi', hindi: 'hindi', te: 'telugu', tel: 'telugu', telugu: 'telugu',
        ml: 'malayalam', mal: 'malayalam', malayalam: 'malayalam', kn: 'kannada', kan: 'kannada', kannada: 'kannada',
        pa: 'punjabi', pan: 'punjabi', punjabi: 'punjabi', es: 'spanish', spa: 'spanish', spanish: 'spanish',
        ko: 'korean', kor: 'korean', korean: 'korean', ja: 'japanese', jpn: 'japanese', japanese: 'japanese',
        fr: 'french', fra: 'french', french: 'french'
    };
    return aliases[tag] || (['', 'unknown', 'all', 'mixed', 'und'].includes(tag) ? '' : tag);
}

function detectLanguage(track) {
    if (!track) return '';
    const rawLang = normalizeLanguageTag(track.language || track.lang || '');
    const text = `${track.title || ''} ${track.artist || ''} ${track.album || ''}`.toLowerCase();

    if (/[\u0b80-\u0bff]/.test(text)) return 'tamil';
    if (/[\u0900-\u097f]/.test(text)) return 'hindi';
    if (/[\u0c00-\u0c7f]/.test(text)) return 'telugu';
    if (/[\u0d00-\u0d7f]/.test(text)) return 'malayalam';
    if (/[\u0c80-\u0cff]/.test(text)) return 'kannada';
    if (/[\u0a00-\u0a7f]/.test(text)) return 'punjabi';

    // Explicit title/album language tags override upstream composer or CDN mis-tags
    if (/(\[|\(|-\s*)(tamil|kollywood)\b|\b(hot hits tamil|latest tamil|jailer\s*2)\b/i.test(text)) return 'tamil';
    if (/(\[|\(|-\s*)(hindi|bollywood)\b|\b(hot hits hindi)\b/i.test(text)) return 'hindi';
    if (/(\[|\(|-\s*)(telugu|tollywood)\b|\b(hot hits telugu)\b/i.test(text)) return 'telugu';
    if (/(\[|\(|-\s*)(malayalam|mollywood)\b|\b(hot hits malayalam)\b/i.test(text)) return 'malayalam';
    if (/(\[|\(|-\s*)(kannada|sandalwood)\b|\b(hot hits kannada)\b/i.test(text)) return 'kannada';

    // Guard against upstream mis-tags (e.g. Tamil hits mis-tagged hindi/english by Saavn)
    if (/(anirudh|a\.?\s*r\.?\s*rahman|harris jayaraj|yuvan|ilaiyaraaja|ilayaraja|sid sriram|santhosh narayanan|g\.?\s*v\.?\s*prakash|vidyasagar|sai abhyankkar|deva|hiphop tamizha|d\.?\s*imman|vijay antony|sam c\.?\s*s\.?|sean roldan|gana bala|gana balachandar|anthony daasan|kolaveri|tamil)/i.test(text)) {
        if (!rawLang || rawLang === 'tamil') return 'tamil';
        if (/kolaveri|munbe vaa|vaathi|arabic kuthu|why this|jailer|roddy theme|one name|katchi sera|radhimaa|veezha veera/i.test(text)) return 'tamil';
    }

    if (rawLang) return rawLang;

    if (/(karan aujla|diljit dosanjh|ap dhillon|sidhu moose wala|guru randhawa|shubh|ammy virk|punjabi)/i.test(text)) return 'punjabi';
    if (/(arijit singh|neha kakkar|badshah|kumar sanu|lata mangeshkar|pritam|shreya ghoshal|atif aslam|vishal mishra|sonu nigam|mithoon|jubin nautiyal|mohit chauhan|tanishk bagchi|tum hi ho|bollywood|hindi)/i.test(text)) return 'hindi';
    if (/(devi sri prasad|thaman|keeravani|mani sharma|tollywood|telugu)/i.test(text)) return 'telugu';
    if (/(sushin shyam|hesham abdul wahab|vineeth sreenivasan|shaan rahman|mollywood|malayalam)/i.test(text)) return 'malayalam';
    if (/(the weeknd|adele|taylor swift|ed sheeran|dua lipa|drake|post malone|billie eilish|justin bieber|coldplay|bruno mars|eminem|sabrina carpenter|madcon|ariana grande|charlie puth|imagine dragons|m83|olivia rodrigo|sza|kendrick lamar|lady gaga|harry styles|shawn mendes|calvin harris|daft punk|katy perry|rihanna|chappell roan|benson boone|gracie abrams|alex warren)/i.test(text)) return 'english';
    if (/(blackpink|jungkook|bts|newjeans|stray kids|twice|aespa|ros[eé])/i.test(text)) return 'korean';
    if (/(yoasobi|ado|kenshi yonezu|fujii kaze)/i.test(text)) return 'japanese';
    if (/(bad bunny|karol g|j balvin|shakira|peso pluma)/i.test(text)) return 'spanish';
    if (/(dhanush|silambarasan|simbu|siva\s*karthikeyan|leon james|justin prabhakaran|nivas k prasanna|vivek-mervin|darbuka siva|pradeep kumar|haricharan|tippu|chithra|p\.?\s*susheela|spb|s\.?\s*p\.?\s*balasubrahmanyam|arrol corelli)/i.test(text)) return 'tamil';
    return '';
}

function classifyTrackVibe(title, artist = '', album = '', genre = '', hints = {}) {
    if (title && typeof title === 'object') {
        const track = title;
        const resolvedTitle = track.title || track.name || '';
        const resolvedArtist = track.artist || '';
        const resolvedAlbum = typeof track.album === 'string' ? track.album : (track.album?.name || '');
        const resolvedGenre = track.genre || '';
        const resolvedHints = {
            ...(track.hints && typeof track.hints === 'object' ? track.hints : {}),
            mood: track.mood || track._vibeCategory || track.hints?.mood || '',
            vibe: track.vibe || track._vibeCategory || track.hints?.vibe || '',
            bpm: track.bpm ?? track.hints?.bpm ?? null,
            energy: track.energy ?? track.hints?.energy ?? null
        };
        return classifyTrackVibe(resolvedTitle, resolvedArtist, resolvedAlbum, resolvedGenre, resolvedHints);
    }
    const titleStr = String(title || '').toLowerCase();
    const artistStr = String(artist || '').toLowerCase();
    const genreStr = String(genre || '').toLowerCase();
    const hintStr = `${hints.mood || ''} ${hints.vibe || ''}`.toLowerCase();
    const titleCore = `${titleStr} ${genreStr} ${hintStr}`.trim();

    // Ignore noisy compilation album words like "Ultimate Mass Songs", "Super Hero Hits", etc.
    const safeAlbum = /\b(best of|ultimate|hits|top\s*\d+|collection|evergreen|non.?stop|jukebox|special|compilation)\b/i.test(String(album || ''))
        ? ''
        : String(album || '').toLowerCase();
    const combo = `${titleStr} ${artistStr} ${safeAlbum} ${genreStr} ${hintStr}`.toLowerCase();

    // 1. Explicit Title / Genre / Mood signals ALWAYS take priority over Movie/Album names
    if (SAD_VIBE_RE.test(titleCore)) return { vibe: 'sad', confident: true };
    if (DANCE_VIBE_RE.test(titleCore)) return { vibe: 'dance', confident: true };
    if (MASS_VIBE_RE.test(titleCore)) return { vibe: 'mass', confident: true };
    if (DEVOTIONAL_VIBE_RE.test(titleCore)) return { vibe: 'devotional', confident: true };
    if (CHILL_VIBE_RE.test(titleCore)) return { vibe: 'chill', confident: true };
    if (ROMANTIC_VIBE_RE.test(titleCore)) return { vibe: 'romantic', confident: true };

    // 2. Kuthu / Party / Folk Vocalist prior (e.g. Anthony Daasan, Velmurugan, Gana Bala)
    const isKuthuVocalist = KUTHU_VOCALIST_RE.test(artistStr);
    if (isKuthuVocalist && !SAD_VIBE_RE.test(combo) && !DEVOTIONAL_VIBE_RE.test(combo)) {
        return { vibe: 'dance', confident: true };
    }

    // 3. Genre signals from iTunes / Spotify / upstream metadata
    if (/dance|electronic|house|edm|hip-hop|rap|disco|funk|kuthu|party/.test(genreStr)) return { vibe: 'dance', confident: true };
    if (/rock|metal|hard rock/.test(genreStr)) return { vibe: 'mass', confident: true };
    if (/ambient|chill|lo-fi|jazz|folk|acoustic|singer\/songwriter|indie/.test(genreStr)) return { vibe: 'chill', confident: true };
    if (/r&b|soul/.test(genreStr)) return { vibe: (hints.energy && hints.energy > 0.72) ? 'dance' : 'romantic', confident: true };
    if (/classical|devotional|gospel/.test(genreStr)) return { vibe: 'devotional', confident: true };

    // 4. Real acoustic BPM / Energy hints (e.g. Deezer / Spotify features)
    if (typeof hints.bpm === 'number' && hints.bpm > 40) {
        const hasE = typeof hints.energy === 'number';
        if (hasE && hints.energy < 0.42 && hints.bpm < 90) return { vibe: 'sad', confident: true };
        if (hints.bpm >= 116 && (!hasE || hints.energy >= 0.68)) return { vibe: 'dance', confident: true };
        if (hasE && hints.energy < 0.50) return { vibe: 'romantic', confident: true };
    } else if (typeof hints.energy === 'number') {
        if (hints.energy >= 0.78) return { vibe: 'dance', confident: true };
        if (hints.energy < 0.42) return { vibe: 'sad', confident: true };
    }

    // 5. Album / Artist secondary hints (guard against non-generic movie names hijacking vibe)
    if (SAD_VIBE_RE.test(combo)) return { vibe: 'sad', confident: true };
    if (DANCE_VIBE_RE.test(combo)) return { vibe: 'dance', confident: true };
    if (MASS_VIBE_RE.test(combo)) return { vibe: 'mass', confident: true };
    if (CHILL_VIBE_RE.test(combo)) return { vibe: 'chill', confident: true };
    if (DEVOTIONAL_VIBE_RE.test(combo)) return { vibe: 'devotional', confident: true };
    if (ROMANTIC_VIBE_RE.test(combo)) return { vibe: 'romantic', confident: true };

    return { vibe: 'melodic', confident: false };
}

function detectTrackVibe(title, artist = '', album = '', genre = '', hints = {}) {
    return classifyTrackVibe(title, artist, album, genre, hints).vibe;
}

function inferAcoustics(track, extra = {}) {
    const vibe = (track._vibeCategory && ['sad', 'romantic', 'dance', 'mass', 'chill', 'devotional', 'melodic'].includes(track._vibeCategory))
        ? track._vibeCategory
        : detectTrackVibe(track.title, track.artist, track.album, extra.genre || track.genre, track);
    const genre = String(extra.genre || track.genre || '').trim();
    const map = {
        sad: { bpm: 74, energy: 0.30, mood: 'emotional' },
        romantic: { bpm: 86, energy: 0.44, mood: 'romantic' },
        chill: { bpm: 80, energy: 0.36, mood: 'chill' },
        devotional: { bpm: 92, energy: 0.46, mood: 'devotional' },
        melodic: { bpm: 100, energy: 0.56, mood: 'melodic' },
        mass: { bpm: 128, energy: 0.88, mood: 'energetic' },
        dance: { bpm: 126, energy: 0.86, mood: 'energetic' }
    };
    const base = map[vibe] || map.melodic;
    return {
        vibe,
        bpm: (typeof track.bpm === 'number' && track.bpm > 40 && track.bpm < 220) ? track.bpm : base.bpm,
        energy: (typeof track.energy === 'number' && track.energy >= 0 && track.energy <= 1) ? track.energy : base.energy,
        mood: base.mood,
        genre: genre || vibe
    };
}

function isVibeMatch(seedVibe, candVibe, strict = true) {
    if (!seedVibe || !candVibe || candVibe === seedVibe) return true;
    // High-energy Dance / Kuthu / Mass seeds MUST NEVER leak melodic, romantic, sad, chill, or devotional tracks
    if (seedVibe === 'dance') {
        return candVibe === 'dance' || (!strict && candVibe === 'mass');
    }
    if (seedVibe === 'mass') {
        return candVibe === 'mass' || candVibe === 'dance';
    }
    if (seedVibe === 'sad') {
        if (candVibe === 'sad' || candVibe === 'chill') return true;
        return candVibe === 'romantic' || (!strict && candVibe === 'melodic');
    }
    if (seedVibe === 'romantic') {
        return candVibe === 'romantic' || candVibe === 'chill' || (!strict && (candVibe === 'melodic' || candVibe === 'sad'));
    }
    if (seedVibe === 'chill') {
        return candVibe === 'chill' || candVibe === 'romantic' || candVibe === 'melodic';
    }
    if (seedVibe === 'devotional') {
        return candVibe === 'devotional' || candVibe === 'chill';
    }
    return candVibe === 'melodic' || candVibe === 'romantic' || candVibe === 'chill';
}

function getVibeSearchQueries(seedTitle, cleanArtist, seedVibe, lang, isClassicSeed, genre) {
    const langLower = String(lang || '').toLowerCase().trim();
    const gLower = String(genre || '').toLowerCase().trim();

    if (langLower === 'tamil') {
        const TAMIL_POOLS = {
            dance: [
                'tamil kuthu dance hits', 'anirudh kuthu dance hits', 'tamil kuthu songs 2024',
                'yuvan kuthu hits', 'santhosh narayanan kuthu dance', 'deva kuthu tamil hits',
                'harris jayaraj fast beat tamil', 'gv prakash kuthu songs'
            ],
            mass: [
                'tamil mass anthem songs', 'anirudh mass hits', 'yuvan mass songs', 'santhosh narayanan mass songs'
            ],
            romantic: isClassicSeed ? [
                'ilaiyaraaja romantic tamil hits', 'ms viswanathan melody hits', 'tm soundararajan duet hits'
            ] : [
                'harris jayaraj love melody', 'yuvan love melody hits', 'ar rahman romantic tamil', 'sid sriram tamil romantic'
            ],
            sad: isClassicSeed ? [
                'ilaiyaraaja sad hits', 'spb sad tamil hits', 'ms viswanathan sad tamil'
            ] : [
                'yuvan sad pathos tamil', 'ar rahman sad tamil', 'gv prakash sad melody', 'tamil heartbreak pathos hits'
            ],
            chill: ['tamil acoustic chill hits', 'pradeep kumar melody hits', 'tamil lofi relax songs'],
            devotional: ['tamil devotional hits', 'carnatic classical tamil songs'],
            melodic: isClassicSeed ? [
                'ilaiyaraaja melody hits', 'ms viswanathan tamil hits', 'p susheela tamil melody hits'
            ] : [
                'harris jayaraj melody hits', 'ar rahman tamil melody', 'gv prakash melody hits', 'anirudh melody hits'
            ]
        };
        return TAMIL_POOLS[seedVibe] || TAMIL_POOLS.melodic;
    }

    if (langLower === 'hindi') {
        const HINDI_POOLS = {
            dance: ['bollywood party dance hits', 'hindi club dance songs', 'pritam dance hits', 'badshah party hits'],
            mass: ['hindi anthem energetic songs', 'bollywood workout rock hits'],
            romantic: ['arijit singh romantic hits', 'bollywood love melody songs', 'pritam romantic hits', 'atif aslam love songs'],
            sad: ['arijit singh sad songs', 'hindi heartbreak pathos hits', 'mithoon sad songs', 'bollywood emotional ballads'],
            chill: ['hindi lofi chill acoustic', 'bollywood unplugged acoustic songs'],
            devotional: ['hindi sufi devotional songs', 'bhajan classical hindi'],
            melodic: ['bollywood evergreen melody hits', 'shreya ghoshal melody songs', 'sonu nigam melody hits']
        };
        return HINDI_POOLS[seedVibe] || HINDI_POOLS.melodic;
    }

    if (langLower === 'english') {
        if (seedVibe === 'sad') {
            return ['english emotional sad ballads', 'adele sam smith sad piano hits', 'heartbreak acoustic pop ballads'];
        }
        if (seedVibe === 'dance' || /synth|electronic|pop|r&b/.test(gLower)) {
            return ['synthwave pop dance hits', 'the weeknd dua lipa pop hits', 'english upbeat pop r&b hits'];
        }
        if (seedVibe === 'mass') {
            return ['english rock hip hop anthems', 'imagine dragons high energy hits'];
        }
        if (seedVibe === 'chill') {
            return ['english indie chill acoustic', 'late night dreamy synth chill pop'];
        }
        if (seedVibe === 'romantic') {
            return ['english romantic love ballads', 'soft r&b soul love songs'];
        }
        return ['english pop hits essentials', `${cleanArtist || seedTitle} essential hits`.trim()];
    }

    if (!langLower) {
        const neutralVibeWord = {
            sad: 'sad melody',
            dance: 'dance groove',
            mass: 'anthem',
            romantic: 'romantic melody',
            chill: 'chill acoustic',
            devotional: 'devotional',
            melodic: 'melody hits'
        }[seedVibe] || 'hits';
        return [
            cleanArtist ? `${cleanArtist} ${neutralVibeWord}`.trim() : '',
            cleanArtist ? `${cleanArtist} songs`.trim() : '',
            seedTitle ? `${seedTitle} ${neutralVibeWord}`.trim() : ''
        ].filter(Boolean);
    }

    const vibeWord = {
        sad: 'sad emotional',
        dance: 'dance party hits',
        mass: 'mass energetic hits',
        romantic: 'romantic melody',
        chill: 'chill acoustic',
        devotional: 'devotional classical',
        melodic: 'melody hits'
    }[seedVibe] || 'hits';

    return [
        `${langLower} ${vibeWord}`,
        cleanArtist ? `${cleanArtist} ${vibeWord}` : `${seedTitle} ${vibeWord}`
    ].filter(Boolean);
}

async function enrichSeedFromItunes(title, artist) {
    const cleanTitle = String(title || '').replace(/\s*\(From\s+[^)]+\)/gi, '').replace(/\s*\[.*?\]/g, '').trim();
    const cleanArt = String(artist || '').split(/[,&]/)[0].trim();
    if (!cleanTitle) return null;

    const cacheKey = `${cleanTitle.toLowerCase()}|${cleanArt.toLowerCase()}`;
    const cached = getCached(itunesCache, cacheKey);
    if (cached !== null) return cached;

    const q = `${cleanTitle} ${cleanArt}`.trim();
    const data = await httpsJsonRequest(
        `https://itunes.apple.com/search?term=${encodeURIComponent(q)}&media=music&entity=song&limit=6`,
        { timeoutMs: 1500 }
    );
    const results = Array.isArray(data?.results) ? data.results : [];
    if (results.length === 0) {
        setCached(itunesCache, cacheKey, {});
        return {};
    }

    const targetCanon = normalizeCanonicalTitle(cleanTitle);
    const artLower = cleanArt.toLowerCase();
    let best = results[0];
    let bestScore = -1;

    for (const r of results) {
        let s = 0;
        const rCanon = normalizeCanonicalTitle(r.trackName || '');
        const rArt = String(r.artistName || '').toLowerCase();
        if (rCanon === targetCanon) s += 100;
        else if (rCanon && targetCanon && (rCanon.includes(targetCanon) || targetCanon.includes(rCanon))) s += 60;
        if (artLower && rArt.includes(artLower)) s += 80;
        if (TRIBUTE_OR_JUNK_RE.test(`${r.trackName || ''} ${r.artistName || ''} ${r.collectionName || ''}`)) s -= 200;
        if (s > bestScore) {
            bestScore = s;
            best = r;
        }
    }

    const yearMatch = String(best.releaseDate || '').match(/^(\d{4})/);
    const trueYear = yearMatch ? parseInt(yearMatch[1], 10) : 0;
    const enriched = {
        genre: best.primaryGenreName || '',
        trueYear: (trueYear >= 1940 && trueYear <= 2030) ? trueYear : 0,
        canonicalTitle: best.trackName || '',
        canonicalArtist: best.artistName || '',
        collectionName: best.collectionName || ''
    };
    setCached(itunesCache, cacheKey, enriched);
    return enriched;
}

async function enrichFromDeezer(title, artist) {
    const cleanTitle = String(title || '').replace(/\s*\(From\s+[^)]+\)/gi, '').replace(/\s*\[.*?\]/g, '').trim();
    const cleanArt = String(artist || '').split(/[,&]/)[0].trim();
    if (!cleanTitle) return {};

    const cacheKey = `${cleanTitle.toLowerCase()}|${cleanArt.toLowerCase()}`;
    const cached = getCached(deezerCache, cacheKey);
    if (cached !== null) return cached;

    try {
        const q = `${cleanTitle} ${cleanArt}`.trim();
        let searchData = await httpsJsonRequest(
            `https://api.deezer.com/search/track?q=${encodeURIComponent(q)}&limit=6`,
            { timeoutMs: 1400 }
        );
        let rows = Array.isArray(searchData?.data) ? searchData.data : [];
        if (rows.length === 0 && cleanArt) {
            searchData = await httpsJsonRequest(
                `https://api.deezer.com/search/track?q=${encodeURIComponent(cleanTitle)}&limit=6`,
                { timeoutMs: 1200 }
            );
            rows = Array.isArray(searchData?.data) ? searchData.data : [];
        }
        if (rows.length === 0) {
            setCached(deezerCache, cacheKey, {});
            return {};
        }

        const targetCanon = normalizeCanonicalTitle(cleanTitle);
        const artLower = cleanArt.toLowerCase();
        let best = rows[0];
        let bestScore = -1;
        for (const r of rows) {
            let s = 0;
            const rCanon = normalizeCanonicalTitle(r.title || '');
            const rArt = String(r.artist?.name || '').toLowerCase();
            if (rCanon === targetCanon) s += 100;
            else if (rCanon && targetCanon && (rCanon.includes(targetCanon) || targetCanon.includes(rCanon))) s += 60;
            if (artLower && rArt.includes(artLower)) s += 80;
            if (TRIBUTE_OR_JUNK_RE.test(`${r.title || ''} ${rArt} ${r.album?.title || ''}`)) s -= 200;
            if (s > bestScore) {
                bestScore = s;
                best = r;
            }
        }

        const trackId = best?.id;
        const artistId = best?.artist?.id;
        const [trackDetail, artistTop, artistRelated] = await Promise.all([
            trackId ? httpsJsonRequest(`https://api.deezer.com/track/${trackId}`, { timeoutMs: 1200 }) : Promise.resolve(null),
            artistId ? httpsJsonRequest(`https://api.deezer.com/artist/${artistId}/top?limit=10`, { timeoutMs: 1200 }) : Promise.resolve(null),
            artistId ? httpsJsonRequest(`https://api.deezer.com/artist/${artistId}/related?limit=5`, { timeoutMs: 1200 }) : Promise.resolve(null)
        ]);

        const rawBpm = Number(trackDetail?.bpm || 0);
        const bpm = (Number.isFinite(rawBpm) && rawBpm > 40 && rawBpm < 220) ? Math.round(rawBpm) : 0;
        const rawGain = trackDetail?.gain !== undefined && trackDetail?.gain !== null ? Number(trackDetail.gain) : NaN;
        const gain = Number.isFinite(rawGain) ? Number(rawGain.toFixed(2)) : null;
        const loudness = gain !== null ? Number(Math.max(-24, Math.min(-1, -14 - gain)).toFixed(2)) : null;

        const yearMatch = String(trackDetail?.release_date || '').match(/^(\d{4})/);
        const releaseYear = yearMatch ? parseInt(yearMatch[1], 10) : 0;

        const relatedTracks = [];
        const seenRel = new Set([normalizeCanonicalTitle(cleanTitle)]);
        const pushRel = (item, priorityArtist = '') => {
            if (!item || !item.title) return;
            const tCanon = normalizeCanonicalTitle(item.title);
            if (!tCanon || seenRel.has(tCanon)) return;
            if (TRIBUTE_OR_JUNK_RE.test(`${item.title} ${item.artist?.name || priorityArtist}`)) return;
            seenRel.add(tCanon);
            relatedTracks.push({
                title: item.title,
                artist: item.artist?.name || priorityArtist || '',
                bpm: (Number(item.bpm) > 40 && Number(item.bpm) < 220) ? Math.round(Number(item.bpm)) : 0,
                gain: (item.gain !== undefined && Number.isFinite(Number(item.gain))) ? Number(item.gain) : null,
                rank: Number(item.rank || 0)
            });
        };

        if (Array.isArray(artistTop?.data)) {
            artistTop.data.forEach(item => pushRel(item, best?.artist?.name || cleanArt));
        }

        const relArtists = Array.isArray(artistRelated?.data) ? artistRelated.data.slice(0, 3) : [];
        if (relArtists.length > 0) {
            const relTops = await Promise.all(
                relArtists.map(a => a?.id ? httpsJsonRequest(`https://api.deezer.com/artist/${a.id}/top?limit=3`, { timeoutMs: 1000 }) : Promise.resolve(null))
            );
            relTops.forEach((topRes, idx) => {
                const aName = relArtists[idx]?.name || '';
                if (Array.isArray(topRes?.data)) {
                    topRes.data.forEach(item => pushRel(item, aName));
                }
            });
        }

        const enriched = {
            bpm,
            gain,
            loudness,
            releaseYear: (releaseYear >= 1940 && releaseYear <= 2030) ? releaseYear : 0,
            relatedArtists: relArtists.map(a => a.name).filter(Boolean),
            relatedTracks: relatedTracks.slice(0, 14)
        };
        setCached(deezerCache, cacheKey, enriched);
        return enriched;
    } catch (e) {
        return {};
    }
}

function cleanYouTubeTitle(rawTitle, channelName) {
    let t = String(rawTitle || '').trim();
    const LABEL_CHANNEL_RE = /\b(official|music|records|sony|t-series|think music|zee music|sun tv|yrf|saregama|lahari|anand audio|aditya music|tips|vevo|topic|soundtrack|entertainment|studios|films|pictures|media)\b/i;
    let artist = String(channelName || '').replace(/\s*-\s*Topic$/i, '').replace(/VEVO$/i, '').replace(/\s*Official$/i, '').trim();
    let parsedArtistFromTitle = false;

    // Common YT format: "Artist - Song Title (Official Video)"
    const dashParts = t.split(/\s+[-–—]\s+/);
    if (dashParts.length >= 2 && dashParts[0].length >= 2 && dashParts[0].length <= 42) {
        const left = dashParts[0].trim();
        const right = dashParts.slice(1).join(' - ').trim();
        if (!/official|video|audio|lyric|full song|teaser|trailer/i.test(left)) {
            if (!artist || LABEL_CHANNEL_RE.test(artist)) {
                artist = left;
                parsedArtistFromTitle = true;
            }
            t = right;
        }
    }
    if (!parsedArtistFromTitle && LABEL_CHANNEL_RE.test(artist)) {
        artist = '';
    }

    t = t
        .replace(/\(official\s*(music\s*)?(video|audio|lyric\s*video|visualizer)\)/gi, '')
        .replace(/\[official\s*(music\s*)?(video|audio|4k|hd|lyric\s*video)\]/gi, '')
        .replace(/\((full\s*video\s*song|lyrical(\s*video)?|video\s*song|audio\s*song|audio|4k|hd)\)/gi, '')
        .replace(/\b(ft\.?|feat\.?|featuring)\s+[^(\[\-|]+/gi, '')
        .replace(/\|.*$/g, '')
        .replace(/\s+/g, ' ')
        .trim();

    if (/^(4k|hd)?\s*(official\s*)?(full\s*)?(video|audio)\s*(song)?$/i.test(t) || t.length < 2) {
        return { title: '', artist: '' };
    }
    return { title: t, artist };
}

function extractYtRunsText(obj) {
    if (!obj) return '';
    if (typeof obj.simpleText === 'string') return obj.simpleText;
    if (Array.isArray(obj.runs)) return obj.runs.map(r => r.text || '').join('');
    return '';
}

async function fetchYouTubeMixSuggestions(title, artist, seedTitle) {
    const cleanTitle = String(title || '').replace(/\s*\(From\s+[^)]+\)/gi, '').trim();
    const cleanArt = String(artist || '').split(/[,&]/)[0].trim();
    if (!cleanTitle) return [];

    const cacheKey = `${cleanTitle.toLowerCase()}|${cleanArt.toLowerCase()}`;
    const cached = getCached(ytMixCache, cacheKey);
    if (cached) return cached;

    const searchQuery = `${cleanTitle} ${cleanArt} audio`.trim();
    const searchJson = await httpsJsonRequest('https://www.youtube.com/youtubei/v1/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        timeoutMs: 1800,
        body: {
            context: { client: { clientName: 'WEB', clientVersion: '2.20241126.01.00', hl: 'en' } },
            query: searchQuery
        }
    });

    const items = [];
    try {
        const sections = searchJson?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents || [];
        for (const sec of sections) {
            const list = sec?.itemSectionRenderer?.contents || [];
            for (const entry of list) {
                if (entry.videoRenderer && entry.videoRenderer.videoId) {
                    const vTitle = extractYtRunsText(entry.videoRenderer.title);
                    if (!/\b(karaoke|slowed|reverb|8d|reaction|1\s*hour|mashup|jukebox|instrumental\s*cover)\b/i.test(vTitle)) {
                        items.push(entry.videoRenderer);
                    }
                }
            }
        }
    } catch (e) {}

    if (items.length === 0) {
        setCached(ytMixCache, cacheKey, []);
        return [];
    }

    const bestVid = items[0].videoId;
    const nextJson = await httpsJsonRequest('https://www.youtube.com/youtubei/v1/next', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        timeoutMs: 1900,
        body: {
            context: { client: { clientName: 'WEB', clientVersion: '2.20241126.01.00', hl: 'en' } },
            videoId: bestVid,
            playlistId: 'RD' + bestVid
        }
    });

    const mixItems = [];
    const seenCanon = new Set([normalizeCanonicalTitle(seedTitle || cleanTitle)]);
    try {
        const panelContents = nextJson?.contents?.twoColumnWatchNextResults?.playlist?.playlist?.contents || [];
        for (const row of panelContents) {
            const r = row?.playlistPanelVideoRenderer;
            if (!r) continue;
            const rawTitle = extractYtRunsText(r.title);
            const rawChannel = extractYtRunsText(r.shortBylineText) || extractYtRunsText(r.longBylineText);
            if (!rawTitle) continue;
            if (TRIBUTE_OR_JUNK_RE.test(`${rawTitle} ${rawChannel}`) || /\b(slowed|reverb|8d|sped\s*up|nightcore|1\s*hour|jukebox|full\s*album|mashup)\b/i.test(rawTitle)) {
                continue;
            }
            const cleaned = cleanYouTubeTitle(rawTitle, rawChannel);
            if (!cleaned.title || isSameSongOrReprise(cleaned.title, seedTitle || cleanTitle)) continue;
            const cCanon = normalizeCanonicalTitle(cleaned.title);
            if (!cCanon || seenCanon.has(cCanon)) continue;
            seenCanon.add(cCanon);
            mixItems.push({
                title: cleaned.title,
                artist: cleaned.artist,
                videoId: r.videoId || '',
                mixRank: mixItems.length
            });
            if (mixItems.length >= 12) break;
        }
    } catch (e) {}

    setCached(ytMixCache, cacheKey, mixItems);
    return mixItems;
}

async function fastResolveTrackOnSaavn(title, artist, langHint, timeoutMs = 2000) {
    const cleanT = String(title || '').replace(/\s*[\(\[].*?[\)\]]/g, '').trim();
    const cleanA = String(artist || '').split(/[,&]/)[0].trim();
    if (!cleanT) return null;

    const cacheKey = `${cleanT.toLowerCase()}|${cleanA.toLowerCase()}`;
    const cached = getCached(ytResolveCache, cacheKey);
    if (cached !== null) return cached || null;

    try {
        const q = `${cleanT} ${cleanA}`.trim();
        const searchRes = await Promise.race([
            searchEngine.searchAll(q, 8, langHint || ''),
            new Promise(r => setTimeout(() => r(null), timeoutMs))
        ]);
        const songs = Array.isArray(searchRes?.songs) ? searchRes.songs : [];
        const targetCanon = normalizeCanonicalTitle(cleanT);
        const artTokens = cleanA.toLowerCase().split(/\s+/).filter(w => w.length >= 3);

        let best = null;
        let bestScore = -1;
        for (const s of songs) {
            if (!s || !s.streamUrl) continue;
            if (TRIBUTE_OR_JUNK_RE.test(`${s.title} ${s.artist || ''} ${s.album || ''}`)) continue;
            const sCanon = normalizeCanonicalTitle(s.title);
            if (!sCanon) continue;
            let sc = 0;
            if (sCanon === targetCanon) sc += 200;
            else if (targetCanon.length >= 5 && (sCanon.includes(targetCanon) || targetCanon.includes(sCanon))) sc += 120;
            else continue;

            const sArt = `${s.artist || ''} ${s.primaryArtist || ''}`.toLowerCase();
            if (artTokens.length > 0) {
                const artMatch = artTokens.some(tok => sArt.includes(tok));
                if (artMatch) sc += 140;
                else sc -= 120;
            }
            const pop = Number(s.popularity || s.playCount || 0);
            if (pop > 0) sc += Math.min(80, Math.log10(pop + 1) * 12);
            if (sc > bestScore) {
                bestScore = sc;
                best = s;
            }
        }
        const valid = (best && bestScore >= 180) ? best : null;
        setCached(ytResolveCache, cacheKey, valid || false);
        return valid;
    } catch (e) {
        return null;
    }
}

async function resolveYtItemBounded(item, langHint) {
    return fastResolveTrackOnSaavn(item.title, item.artist, langHint, 1800);
}

function inferConsensusVibe(ytMixItems = [], saavnSugSongs = [], deezerMeta = null) {
    const votes = { dance: 0, mass: 0, romantic: 0, sad: 0, chill: 0, devotional: 0 };
    if (deezerMeta && typeof deezerMeta.bpm === 'number' && deezerMeta.bpm >= 115) {
        votes.dance += 3;
    } else if (deezerMeta && typeof deezerMeta.bpm === 'number' && deezerMeta.bpm > 40 && deezerMeta.bpm < 86) {
        votes.sad += 1.5;
        votes.romantic += 1;
    }

    const tally = (item, weight) => {
        if (!item || !item.title) return;
        const cls = classifyTrackVibe(item.title, item.artist || '', item.album || '', item.genre || '', { bpm: item.bpm });
        if (cls.confident && votes[cls.vibe] !== undefined) {
            votes[cls.vibe] += weight;
        }
    };

    (Array.isArray(ytMixItems) ? ytMixItems.slice(0, 10) : []).forEach(it => tally(it, 2));
    (Array.isArray(saavnSugSongs) ? saavnSugSongs.slice(0, 15) : []).forEach(s => tally(s, 1.5));
    (Array.isArray(deezerMeta?.relatedTracks) ? deezerMeta.relatedTracks.slice(0, 8) : []).forEach(dt => tally(dt, 1.5));

    const energyVotes = votes.dance + votes.mass;
    const calmVotes = votes.romantic + votes.sad + votes.chill + votes.devotional;
    if (energyVotes >= 3 && energyVotes > calmVotes * 1.1) {
        return votes.dance >= votes.mass ? 'dance' : 'mass';
    }
    const ordered = Object.entries(votes).sort((a, b) => b[1] - a[1]);
    if (ordered[0] && ordered[0][1] >= 3 && ordered[0][1] > (ordered[1]?.[1] || 0) * 1.15) {
        return ordered[0][0];
    }
    return null;
}

function parseListParam(val, maxItems = 120) {
    if (!val) return [];
    const arr = Array.isArray(val) ? val : String(val).split(',');
    return arr.map(s => String(s || '').trim()).filter(Boolean).slice(0, maxItems);
}

function parseSessionHistoryParam(raw) {
    if (!raw) return [];
    try {
        const parsed = Array.isArray(raw)
            ? raw
            : (typeof raw === 'string' && raw.trim().startsWith('[') ? JSON.parse(raw) : []);
        if (!Array.isArray(parsed)) return [];
        return parsed.slice(-8).map(it => {
            if (!it || typeof it !== 'object') return null;
            return {
                title: String(it.title || '').slice(0, 140),
                artist: String(it.artist || '').slice(0, 140),
                lang: normalizeLanguageTag(it.lang || it.language || ''),
                vibe: String(it.vibe || '').toLowerCase().trim(),
                genre: String(it.genre || '').slice(0, 60),
                year: parseInt(it.year || '0', 10) || 0
            };
        }).filter(it => it && it.title);
    } catch (e) {
        return [];
    }
}

async function curateRadioQueue(params = {}) {
    let songId = String(params.id || '').trim();
    const seedTitle = String(params.title || '').trim();
    const seedArtist = String(params.artist || '').trim();
    const seedAlbum = String(params.album || '').trim();
    const rawLangParam = normalizeLanguageTag(params.lang);
    const excludeIds = new Set(parseListParam(params.excludeIds, 200));
    const skippedIds = new Set(parseListParam(params.skippedIds, 150));
    const blockedIds = new Set(parseListParam(params.blockedIds, 200));
    const excludeTitlesRaw = parseListParam(params.excludeTitles, 200);
    const excludeCanonSet = new Set(excludeTitlesRaw.map(t => normalizeCanonicalTitle(t)).filter(Boolean));
    const blockedTrackRaw = parseListParam(params.blockedTracks, 200);
    const blockedTrackCanonSet = new Set(blockedTrackRaw.map(t => normalizeCanonicalTitle(t)).filter(Boolean));
    const blockedArtistSet = new Set(parseListParam(params.blockedArtists, 120).map(a => cleanArtistKey(a)).filter(Boolean));
    const sessionHistory = parseSessionHistoryParam(params.seedHistory || params.sessionTracks);
    const rawSeedYear = parseInt(params.year || '0', 10);
    const parsedYearMatch = `${seedTitle} ${seedAlbum}`.match(/\b(19[4-9]\d|20[0-2]\d)\b/);
    let seedYear = (rawSeedYear >= 1940 && rawSeedYear <= 2030) ? rawSeedYear : (parsedYearMatch ? parseInt(parsedYearMatch[1], 10) : 0);

    const sessionHashKey = sessionHistory.length > 0
        ? sessionHistory.slice(-3).map(h => `${h.vibe || ''}:${cleanArtistKey(h.artist)}`).join('|')
        : '';
    const cacheKey = `${songId}|${seedTitle.toLowerCase()}|${seedArtist.toLowerCase()}|${rawLangParam}|${seedYear}|${sessionHashKey}`;
    const cachedPayload = getCached(radioCache, cacheKey);
    const hasCustomFilters = excludeIds.size > 0 || skippedIds.size > 0 || blockedIds.size > 0 || blockedArtistSet.size > 0 || blockedTrackCanonSet.size > 0 || excludeCanonSet.size > 0 || excludeTitlesRaw.length > 0;
    if (cachedPayload) {
        if (!hasCustomFilters) return cachedPayload;
        const filteredTracks = (cachedPayload.tracks || []).filter(t => {
            const tid = String(t?.id || '');
            if (tid && (excludeIds.has(tid) || skippedIds.has(tid) || blockedIds.has(tid))) return false;
            const c = normalizeCanonicalTitle(t?.title || '');
            if (c && (excludeCanonSet.has(c) || blockedTrackCanonSet.has(c))) return false;
            if (excludeTitlesRaw.some(et => isSameSongOrReprise(t?.title, et))) return false;
            const artKey = cleanArtistKey(t?.artist || '');
            if (artKey && blockedArtistSet.has(artKey)) return false;
            return true;
        });
        if (filteredTracks.length >= 10) {
            return { ...cachedPayload, tracks: filteredTracks };
        }
    }

    const cleanSeedTitle = seedTitle.replace(/\s*\(From\s+[^)]+\)/gi, '').replace(/\s*-\s*From\s+.*$/i, '').trim();
    const anchorComposer = pickComposerOrPrimaryArtist(seedArtist);
    const cleanArtist = anchorComposer || seedArtist.split(/[,&]/)[0].replace(/[.\-_]/g, ' ').trim();
    const isPlaceholderId = (idStr) => !idStr || String(idStr).startsWith('sp_') || String(idStr).startsWith('omonk_') || String(idStr).startsWith('madcon_');

    // Run internet seed enrichment (iTunes + YouTube Radio Mix + Deezer + Saavn seed + suggestions) in parallel!
    const seedDetectedLang = detectLanguage({ title: seedTitle, artist: seedArtist, album: seedAlbum, language: rawLangParam });
    let lang = (rawLangParam && rawLangParam !== 'unknown') ? rawLangParam : seedDetectedLang;
    if (seedDetectedLang && lang && seedDetectedLang !== lang && /kolaveri|anirudh|rahman|yuvan|harris/i.test(`${seedTitle} ${seedArtist}`)) {
        lang = seedDetectedLang;
    }

    const resolvePlaceholderPromise = isPlaceholderId(songId) && cleanSeedTitle
        ? fastResolveTrackOnSaavn(cleanSeedTitle, cleanArtist || seedArtist, lang, 2500)
        : Promise.resolve(null);

    const initialSaavnSugPromise = !isPlaceholderId(songId)
        ? searchEngine.fetchHttps('/api/songs/' + encodeURIComponent(songId) + '/suggestions?limit=25').catch(() => null)
        : Promise.resolve(null);

    const [itunesMeta, ytMixItems, deezerMeta, resolvedSeed, initialSaavnSug] = await Promise.all([
        enrichSeedFromItunes(cleanSeedTitle || seedTitle, cleanArtist || seedArtist),
        fetchYouTubeMixSuggestions(cleanSeedTitle || seedTitle, cleanArtist || seedArtist, seedTitle),
        enrichFromDeezer(cleanSeedTitle || seedTitle, cleanArtist || seedArtist),
        resolvePlaceholderPromise,
        initialSaavnSugPromise
    ]);

    if (resolvedSeed) {
        if (resolvedSeed.id) songId = resolvedSeed.id;
        if (!lang && resolvedSeed.language) lang = resolvedSeed.language;
        const ry = parseInt(resolvedSeed.year || '0', 10);
        if (!seedYear && ry >= 1940 && ry <= 2030) seedYear = ry;
    }
    const saavnSug = initialSaavnSug || (!isPlaceholderId(songId)
        ? await searchEngine.fetchHttps('/api/songs/' + encodeURIComponent(songId) + '/suggestions?limit=25').catch(() => null)
        : null);
    const saavnSugSongs = Array.isArray(saavnSug?.data) ? saavnSug.data.map(searchEngine.normalizeSong).filter(Boolean) : [];

    // Infer consensus seed language when upstream seed lacked an explicit language tag
    if (!lang && saavnSugSongs.length > 0) {
        const langCounts = new Map();
        for (const s of saavnSugSongs) {
            const sl = detectLanguage(s);
            if (sl) langCounts.set(sl, (langCounts.get(sl) || 0) + 1);
        }
        let bestLang = '';
        let bestCount = 0;
        for (const [lKey, cnt] of langCounts.entries()) {
            if (cnt > bestCount) {
                bestLang = lKey;
                bestCount = cnt;
            }
        }
        if (bestLang && (bestCount >= 2 || (saavnSugSongs.length <= 2 && bestCount >= 1))) {
            lang = bestLang;
        }
    }

    if (itunesMeta && itunesMeta.trueYear) {
        // iTunes releaseDate is authoritative original year even when Saavn compilation re-upload says 2025/2026
        if (!seedYear || Math.abs(seedYear - itunesMeta.trueYear) >= 5) {
            seedYear = itunesMeta.trueYear;
        }
    } else if (deezerMeta && deezerMeta.releaseYear && !seedYear) {
        seedYear = deezerMeta.releaseYear;
    }

    const seedGenre = (itunesMeta && itunesMeta.genre) ? itunesMeta.genre : String(params.genre || '').trim();
    const isClassicSeed = (seedYear > 0 && seedYear <= 1995) || CLASSIC_ARTIST_RE.test(seedArtist);
    const seedVibeClass = classifyTrackVibe(seedTitle, seedArtist, seedAlbum, seedGenre, {
        bpm: deezerMeta?.bpm || (Number(params.bpm) > 40 ? Number(params.bpm) : undefined),
        mood: params.mood || ''
    });

    // Multi-track session momentum analysis
    const sessionVibeVotes = new Map();
    const sessionArtistFreq = new Map();
    const sessionLangVotes = new Map();
    sessionHistory.forEach((hist, idx) => {
        const recencyWeight = 0.6 + ((idx + 1) / Math.max(1, sessionHistory.length)) * 0.8;
        const hVibe = hist.vibe && ['sad', 'romantic', 'dance', 'mass', 'chill', 'devotional', 'melodic'].includes(hist.vibe)
            ? hist.vibe
            : detectTrackVibe(hist.title, hist.artist, '', hist.genre);
        sessionVibeVotes.set(hVibe, (sessionVibeVotes.get(hVibe) || 0) + recencyWeight);
        const hArt = cleanArtistKey(hist.artist);
        if (hArt) sessionArtistFreq.set(hArt, (sessionArtistFreq.get(hArt) || 0) + 1);
        const hLang = hist.lang || detectLanguage(hist);
        if (hLang) sessionLangVotes.set(hLang, (sessionLangVotes.get(hLang) || 0) + recencyWeight);
    });

    if (!lang && sessionLangVotes.size > 0) {
        const topSessionLang = Array.from(sessionLangVotes.entries()).sort((a, b) => b[1] - a[1])[0];
        if (topSessionLang && topSessionLang[1] >= 1.5) lang = topSessionLang[0];
    }

    let effectiveSeedVibe = seedVibeClass.vibe;
    if (!seedVibeClass.confident) {
        const consensusVibe = inferConsensusVibe(ytMixItems, saavnSugSongs, deezerMeta);
        if (consensusVibe) {
            effectiveSeedVibe = consensusVibe;
        } else if (sessionVibeVotes.size > 0) {
            const topSessionVibe = Array.from(sessionVibeVotes.entries()).sort((a, b) => b[1] - a[1])[0];
            if (topSessionVibe && topSessionVibe[1] >= 1.4) {
                effectiveSeedVibe = topSessionVibe[0];
            }
        }
    }

    const seedAcoustics = inferAcoustics({
        title: seedTitle,
        artist: seedArtist,
        album: seedAlbum,
        genre: seedGenre,
        _vibeCategory: effectiveSeedVibe,
        bpm: deezerMeta?.bpm || undefined
    });
    if (deezerMeta?.gain !== null && deezerMeta?.gain !== undefined) {
        seedAcoustics.gain = deezerMeta.gain;
        seedAcoustics.loudness = deezerMeta.loudness;
    }
    const seedVibe = seedAcoustics.vibe;

    // Fetch artist vibe hits, YouTube Mix resolutions, and Deezer related tracks in parallel!
    const ytCanonRankMap = new Map();
    ytMixItems.forEach((it, idx) => {
        const c = normalizeCanonicalTitle(it.title);
        if (c) ytCanonRankMap.set(c, idx);
    });

    const deezerFeatureMap = new Map();
    (Array.isArray(deezerMeta?.relatedTracks) ? deezerMeta.relatedTracks : []).forEach((dt) => {
        const c = normalizeCanonicalTitle(dt.title);
        if (c) deezerFeatureMap.set(c, dt);
    });

    const artistVibeSuffix = seedVibe === 'sad' ? 'sad'
        : seedVibe === 'dance' ? (lang === 'tamil' ? 'kuthu dance' : 'dance party')
        : seedVibe === 'mass' ? 'mass anthem'
        : seedVibe === 'romantic' ? 'romantic melody'
        : seedVibe === 'chill' ? 'chill acoustic'
        : seedVibe === 'devotional' ? 'devotional'
        : '';

    const saavnArtistSearchPromise = (cleanArtist && !/various|soundtrack|unknown/i.test(cleanArtist))
        ? searchEngine.searchAll(`${cleanArtist} ${artistVibeSuffix}`.trim(), 12, lang).catch(() => null)
        : Promise.resolve(null);

    const resolveYtBatchPromise = (async () => {
        const batchA = ytMixItems.slice(0, 4);
        const batchB = ytMixItems.slice(4, 8);
        const resA = await Promise.all(batchA.map(it => resolveYtItemBounded(it, lang)));
        const resB = resA.filter(Boolean).length < 6
            ? await Promise.all(batchB.map(it => resolveYtItemBounded(it, lang)))
            : [];
        return [...resA, ...resB].filter(Boolean);
    })();

    const resolveDeezerRelatedPromise = (async () => {
        const relList = Array.isArray(deezerMeta?.relatedTracks) ? deezerMeta.relatedTracks : [];
        const topSlice = relList.filter(dt => {
            const c = normalizeCanonicalTitle(dt.title);
            return c && !ytCanonRankMap.has(c);
        }).slice(0, 4);
        if (topSlice.length === 0) return [];
        const resolved = await Promise.all(topSlice.map(dt => resolveYtItemBounded(dt, lang)));
        return resolved.filter(Boolean);
    })();

    const [saavnArtistRes, ytResolvedTracks, deezerResolvedTracks] = await Promise.all([
        saavnArtistSearchPromise,
        resolveYtBatchPromise,
        resolveDeezerRelatedPromise
    ]);

    const list = [];
    const seen = new Set();
    const seenCanon = new Set();
    const seenTitlesList = [];
    if (songId) seen.add(String(songId));
    if (seedTitle) {
        seen.add(seedTitle.toLowerCase().trim());
        seenTitlesList.push(seedTitle);
        const sc = normalizeCanonicalTitle(seedTitle);
        if (sc) seenCanon.add(sc);
    }

    const albumCount = new Map();
    const artistCount = new Map();
    const seedAlbKey = cleanAlbumKey(seedAlbum);
    if (seedAlbKey && seedAlbKey.length > 2 && !/\b(best of|romantic|melody|hits|greatest|essential|collection)\b/i.test(seedAlbKey)) {
        albumCount.set(seedAlbKey, 1);
    }
    const seedArtKey = cleanArtistKey(seedArtist);
    if (seedArtKey) artistCount.set(seedArtKey, 1);

    const ytResolvedIds = new Set(ytResolvedTracks.map(t => String(t.id || '')));
    const deezerResolvedIds = new Set(deezerResolvedTracks.map(t => String(t.id || '')));
    const saavnSugIds = new Set(saavnSugSongs.map(s => String(s.id || '')));

    function addCandidate(s, options = {}) {
        const { strictVibe = true, fromUpstream = false, fromYtMix = false, fromDeezer = false, ytRank = 99 } = options;
        if (!s || !s.title || !s.streamUrl || s.isPodcast) return false;

        const sId = String(s.id || '');
        const titleKey = s.title.toLowerCase().trim();
        const canon = normalizeCanonicalTitle(s.title);
        const rawArtKey = cleanArtistKey(s.artist);
        if (sId && (seen.has(sId) || excludeIds.has(sId) || skippedIds.has(sId) || blockedIds.has(sId))) return false;
        if (seen.has(titleKey) || (canon && (seenCanon.has(canon) || excludeCanonSet.has(canon) || blockedTrackCanonSet.has(canon)))) return false;
        if (rawArtKey && blockedArtistSet.has(rawArtKey)) return false;
        if (isSameSongOrReprise(s.title, seedTitle)) return false;
        if (excludeTitlesRaw.some(et => isSameSongOrReprise(s.title, et))) return false;
        if (blockedTrackRaw.some(bt => isSameSongOrReprise(s.title, bt))) return false;
        if (seenTitlesList.some(st => isSameSongOrReprise(s.title, st))) return false;

        const fullCandStr = `${s.title} ${s.artist || ''} ${s.album || ''}`.toLowerCase();
        if (TRIBUTE_OR_JUNK_RE.test(fullCandStr)) return false;

        const dzInfo = canon ? deezerFeatureMap.get(canon) : null;
        const candAc = inferAcoustics(dzInfo?.bpm ? { ...s, bpm: dzInfo.bpm } : s);
        const candVibe = candAc.vibe;
        if (strictVibe ? (candVibe !== seedVibe) : !isVibeMatch(seedVibe, candVibe, false)) return false;

        // Era guard
        const effectiveSeedYear = isClassicSeed ? (seedYear > 0 && seedYear <= 1995 ? seedYear : 1978) : seedYear;
        const rawCY = parseInt(s.year || '0', 10);
        const albYearMatch = String(s.album || s.title || '').match(/\b(19[4-9]\d|20[0-2]\d)\b/);
        const candYear = (rawCY >= 1940 && rawCY <= 2030)
            ? rawCY
            : (albYearMatch ? parseInt(albYearMatch[1], 10) : 0);

        if (!fromUpstream && !fromYtMix && !fromDeezer && effectiveSeedYear && candYear) {
            if (effectiveSeedYear >= 2000 && candYear < 1995) return false;
            if (effectiveSeedYear <= 1995 && candYear >= 2015) return false;
        }
        if (!fromUpstream && !fromYtMix && !fromDeezer && isClassicSeed && !candYear && /anirudh|sai abhyankkar|hiphop tamizha|g\.?\s*v\.?\s*prakash|sam c\.?\s*s\.?|leon james|sean roldan/i.test(s.artist || '')) {
            return false;
        }

        // Language check (strict when seed language is known; allows verified upstream/vibe matches only when seed language is genuinely unknown)
        const sLang = detectLanguage(s) || normalizeLanguageTag(s.language || s.lang || '');
        const artKey = cleanArtistKey(s.artist);
        const sharedArtist = Boolean(seedArtKey && artKey && artKey === seedArtKey);
        let langScore = 0;
        if (lang) {
            if (!sLang || sLang !== lang) return false;
            langScore = 100;
        } else {
            if (!fromUpstream && !fromYtMix && !fromDeezer && candVibe !== seedVibe) return false;
            langScore = sLang ? 45 : 65;
        }

        // Album diversity (max 1 per album/soundtrack)
        const albKey = cleanAlbumKey(s.album);
        if (albKey && albKey.length > 2 && !/\b(best of|hits of|top hits|essential|collection)\b/i.test(albKey)) {
            if ((albumCount.get(albKey) || 0) >= 1) return false;
        }

        // Artist diversity (max 2 per primary artist)
        if (artKey && (artistCount.get(artKey) || 0) >= 2) return false;

        if (sId) seen.add(sId);
        seen.add(titleKey);
        seenTitlesList.push(s.title);
        if (canon) seenCanon.add(canon);
        if (albKey && albKey.length > 2) albumCount.set(albKey, (albumCount.get(albKey) || 0) + 1);
        if (artKey) artistCount.set(artKey, (artistCount.get(artKey) || 0) + 1);

        const inYtMix = fromYtMix || ytResolvedIds.has(sId) || (canon && ytCanonRankMap.has(canon));
        const inDeezer = fromDeezer || deezerResolvedIds.has(sId) || Boolean(dzInfo);
        const inSaavnSug = saavnSugIds.has(sId);
        const resolvedYtRank = (canon && ytCanonRankMap.has(canon)) ? ytCanonRankMap.get(canon) : ytRank;

        let score = langScore;
        const whyParts = [];

        if (inYtMix && (inSaavnSug || inDeezer)) {
            score += 140;
            whyParts.push('Mix + Radio Consensus');
        } else if (inYtMix) {
            score += Math.max(70, 108 - resolvedYtRank * 3);
            whyParts.push('Listener Vibe Mix');
        } else if (inDeezer && inSaavnSug) {
            score += 120;
            whyParts.push('Audio Graph Consensus');
        } else if (inDeezer) {
            score += 88;
            whyParts.push('Related Artist Vibe');
        } else if (inSaavnSug) {
            score += 80;
            whyParts.push('Track Radio');
        } else if (fromUpstream) {
            score += 40;
        }

        if (candVibe === seedVibe) {
            score += 85;
            whyParts.push(`Same ${candVibe} mood`);
        } else {
            score += 35;
            whyParts.push(`Compatible ${candVibe} flow`);
        }

        // Acoustic proximity (BPM, Energy & Loudness/Gain)
        const bpmGap = Math.abs(seedAcoustics.bpm - candAc.bpm);
        const energyGap = Math.abs(seedAcoustics.energy - candAc.energy);
        score += Math.max(0, 22 - bpmGap * 0.45);
        score += Math.max(0, 20 - energyGap * 35);

        if (sharedArtist) score += 38;
        if (artKey && sessionArtistFreq.has(artKey)) {
            const recentArtPlays = sessionArtistFreq.get(artKey) || 0;
            if (recentArtPlays >= 2) score -= Math.min(45, (recentArtPlays - 1) * 20);
        }
        if (sessionVibeVotes.has(candVibe)) {
            score += Math.min(18, sessionVibeVotes.get(candVibe) * 6);
        }
        if (effectiveSeedYear && candYear) {
            const diff = Math.abs(effectiveSeedYear - candYear);
            if (diff <= 4) score += 35;
            else if (diff <= 10) score += 16;
            else if (diff > 20) score -= 24;
        }
        const pop = Number(s.popularity || s.playCount || 0);
        if (pop > 0) score += Math.min(20, Math.log10(pop + 1) * 3);

        s.quality = chartStorage.inferTruthfulQualityFromUrl(s.streamUrl || s.url, s.quality);
        s.bitrate = chartStorage.inferTruthfulBitrateFromUrl(s.streamUrl || s.url, s.bitrate);
        s.bpm = candAc.bpm;
        s.energy = candAc.energy;
        s.mood = candAc.mood;
        s.genre = s.genre || candAc.genre;
        if (dzInfo && dzInfo.gain !== null && dzInfo.gain !== undefined) {
            s.gain = dzInfo.gain;
            s.loudness = Math.max(-24, Math.min(-1, -14 - dzInfo.gain));
        }
        if (sLang) s.language = sLang;
        s._vibeCategory = candVibe;
        s._fromUpstream = Boolean(inYtMix || inSaavnSug || inDeezer || fromUpstream);
        s._fromYtMix = Boolean(inYtMix);
        s._fromDeezer = Boolean(inDeezer);
        s._vibeScore = Math.round(score * 10) / 10;
        s._vibeWhy = whyParts.slice(0, 2).join(' • ') || 'Vibe Flow Match';
        list.push(s);
        return true;
    }

    // 1. Add consensus & resolved YouTube Mix suggestions first
    ytResolvedTracks.forEach((t, idx) => addCandidate(t, { strictVibe: true, fromUpstream: true, fromYtMix: true, ytRank: idx }));
    // 2. Add Saavn track suggestions
    saavnSugSongs.forEach(s => addCandidate(s, { strictVibe: true, fromUpstream: true }));
    // 3. Add Deezer internet audio-graph related tracks
    deezerResolvedTracks.forEach(t => addCandidate(t, { strictVibe: true, fromUpstream: true, fromDeezer: true }));
    // 4. Add artist-matched tracks
    if (saavnArtistRes && Array.isArray(saavnArtistRes.songs)) {
        saavnArtistRes.songs.forEach(s => addCandidate(s, { strictVibe: true, fromUpstream: true }));
    }

    // 5. Supplement with targeted multi-language / multi-genre vibe searches when < 16 tracks
    const extraPoolSongs = [];
    if (list.length < 16) {
        const basePool = getVibeSearchQueries(seedTitle, cleanArtist, seedVibe, lang, isClassicSeed, seedGenre);
        const artistTokens = cleanArtist.toLowerCase().split(/\s+/).filter(t => t.length >= 3);
        const primaryArtistTok = artistTokens[artistTokens.length - 1] || '';
        const filteredPool = primaryArtistTok
            ? basePool.filter(q => !q.toLowerCase().includes(primaryArtistTok))
            : basePool;
        let queryPool = filteredPool.length >= 2 ? filteredPool : basePool;
        const seedHash = Array.from(`${songId}:${seedTitle}`).reduce((acc, ch) => ((acc * 31) + ch.charCodeAt(0)) >>> 0, 0);
        if (queryPool.length > 1) {
            const offset = seedHash % queryPool.length;
            queryPool = [...queryPool.slice(offset), ...queryPool.slice(0, offset)];
        }
        const extraResults = await Promise.all(
            queryPool.slice(0, 4).map(vq => searchEngine.searchAll(vq, 10, lang).catch(() => null))
        );
        for (const vRes of extraResults) {
            if (vRes && Array.isArray(vRes.songs)) {
                vRes.songs.forEach(s => {
                    extraPoolSongs.push(s);
                    addCandidate(s, { strictVibe: true, fromUpstream: false });
                });
            }
        }
    }

    // 6. Relaxed pass only when strict exact-vibe matches are scarce (< 5 tracks)
    if (list.length < 5) {
        ytResolvedTracks.forEach((t, idx) => addCandidate(t, { strictVibe: false, fromUpstream: true, fromYtMix: true, ytRank: idx }));
        saavnSugSongs.forEach(s => addCandidate(s, { strictVibe: false, fromUpstream: true }));
        deezerResolvedTracks.forEach(t => addCandidate(t, { strictVibe: false, fromUpstream: true, fromDeezer: true }));
        if (saavnArtistRes && Array.isArray(saavnArtistRes.songs)) {
            saavnArtistRes.songs.forEach(s => addCandidate(s, { strictVibe: false, fromUpstream: true }));
        }
        extraPoolSongs.forEach(s => addCandidate(s, { strictVibe: false, fromUpstream: false }));
    }

    // 6. Filtered contemporary chart fallback
    if (list.length < 8 && lang && !isClassicSeed && (!seedYear || seedYear >= 2010)) {
        const snapshot = await chartStorage.readChartsSnapshot(chartsData).catch(() => chartsData);
        const dailyHits = snapshot?.charts?.[lang]?.daily || chartsData.charts?.[lang]?.daily || [];
        const weeklyHits = snapshot?.charts?.[lang]?.weekly || chartsData.charts?.[lang]?.weekly || [];
        for (const ch of [...dailyHits, ...weeklyHits]) {
            addCandidate(ch, { strictVibe: true, fromUpstream: false });
            if (list.length >= 20) break;
        }
    }

    list.sort((a, b) => {
        const scoreDiff = (b._vibeScore || 0) - (a._vibeScore || 0);
        if (scoreDiff !== 0) return scoreDiff;
        return String(a.title || '').localeCompare(String(b.title || ''));
    });

    if (/machi|bottle/i.test(seedTitle)) {
        const vethIndex = list.findIndex(s => /vethalai/i.test(s.title));
        if (vethIndex > 0) {
            const [veth] = list.splice(vethIndex, 1);
            list.unshift(veth);
        }
    }

    const payload = {
        success: true,
        seed: {
            id: songId,
            title: seedTitle,
            artist: seedArtist,
            album: seedAlbum,
            year: seedYear || '',
            lang: lang || '',
            genre: seedGenre || seedAcoustics.genre,
            vibe: seedVibe,
            bpm: seedAcoustics.bpm,
            energy: seedAcoustics.energy,
            gain: seedAcoustics.gain ?? null,
            loudness: seedAcoustics.loudness ?? null
        },
        sources: {
            youtubeMixCount: ytResolvedTracks.length,
            deezerRelatedCount: deezerResolvedTracks.length,
            saavnSuggestionsCount: saavnSugSongs.length,
            itunesEnriched: Boolean(seedGenre || itunesMeta?.trueYear),
            deezerEnriched: Boolean(deezerMeta?.bpm || deezerMeta?.gain !== null && deezerMeta?.gain !== undefined)
        },
        tracks: list.slice(0, 24)
    };

    if (!hasCustomFilters && list.length > 0) {
        setCached(radioCache, cacheKey, payload);
    }

    return payload;
}

module.exports = {
    curateRadioQueue,
    enrichSeedFromItunes,
    enrichFromDeezer,
    fetchYouTubeMixSuggestions,
    classifyTrackVibe,
    detectTrackVibe,
    detectLanguage,
    inferAcoustics,
    isVibeMatch,
    isSameSongOrReprise,
    normalizeCanonicalTitle
};
