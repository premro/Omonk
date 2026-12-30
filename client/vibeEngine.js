/**
 * vibeEngine.js - Dynamic Acoustic Vibe-Matching Recommendation Engine v5.3.0
 * 
 * Selects the next song based on dynamic acoustic and metadata proximity:
 * - Decoupled entirely from static dashboard feeds.
 * - Acoustic Feature Inference: Derives BPM, energy, mood, and tempo from title/artist/genre keywords when raw tags are missing.
 * - Proactive Candidate Expansion: Dynamically fetches related online tracks by composer/soundtrack.
 * - Language Preservation: Preserves current playing language (Tamil, Hindi, English, etc.) without unexpected jumps.
 * - Anti-Loop Guard: Excludes last 25 history tracks; caps artist repetitions to max 2 in a row.
 * - Weighted-random selection from top 5 acoustic candidates.
 */

(function(global) {
  'use strict';

  // Online artist/album related tracks cache (TTL 30 minutes)
  const relatedTracksCache = new Map();

  function getVibeApiPrefix() {
    if (typeof window === 'undefined') return '';
    if (window.API_PREFIX) return window.API_PREFIX;
    const isNative = Boolean(
      (window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform()) ||
      window.location.protocol === 'capacitor:' ||
      window.location.protocol === 'file:' ||
      (window.location.protocol === 'https:' && window.location.hostname === 'localhost' && !window.location.port)
    );
    if (isNative) {
      return (window.OMONK_API_ORIGIN || localStorage.getItem('omonk_api_origin') || 'https://omonk-gold.vercel.app').trim().replace(/\/$/, '');
    }
    const isCat = window.location.hostname.includes('catalyst') || window.location.hostname.includes('zohoweb');
    return isCat ? '/server/music_api' : '';
  }

  function normalizeCanonicalTitle(title) {
    if (!title) return '';
    return String(title)
      .toLowerCase()
      .replace(/\(from\s+["']?.*?["']?\)/gi, '')
      .replace(/[\(\[].*?[\)\]]/g, '')
      .replace(/\b(remastered|re-mastered|original motion picture soundtrack|full video|lyrical|lyrics|audio|video song|version|reprise|male|female|duet)\b/gi, '')
      .replace(/[^a-z0-9\u0B80-\u0BFF\u0900-\u097F\u0C00-\u0C7F\u0D00-\u0D7F\u0A00-\u0A7F\u0C80-\u0CFF]/g, '')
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
    const parts = artStr.split(/[,&]/).map(p => p.replace(/[.\-_]/g, ' ').trim()).filter(Boolean);
    for (const p of parts) {
      const low = p.toLowerCase();
      if (KNOWN_COMPOSERS.some(c => low.includes(c.replace(/\./g, '')) || c.replace(/\./g, '').includes(low))) {
        return p;
      }
    }
    return parts[0] || '';
  }

  function cleanArtistPrimaryKey(artStr) {
    if (!artStr) return '';
    const picked = pickComposerOrPrimaryArtist(artStr);
    return (picked || artStr.split(/[,&]/)[0]).replace(/[.\-_]/g, ' ').trim().toLowerCase();
  }

  const SAD_VIBE_RE = /\b(sad|pathos|heartbreak|valikudhu|valiye|pirinthathu|pirivu|thanimai|azhugai|kanave|uyirin|kanmani|cheemayi|thenpaandi|thenpandi|thendral vandhu|amma endru|aarariraro|kanne kalaimane|poove sempoove|pogadhe|oru kal|yaen ennai|channa mereya|agar tum saath ho|tujhe bhula diya|kabira|bekhayali|judai|luka chuppi|ae dil hai|kal ho na|someone like you|hello\s+(?:adele|from\s+the\s+other\s+side)|when we were young|easy on me|all i ask|fix you|the scientist|the night we met|all too well|lovely|arcade|drivers license|glimpse of us|die with a smile|let her go|skinny love|stay with me|tears|cry|pain|grief|alone|lonely|broken|hurt|goodbye|soga|sogam)\b/i;
  const DANCE_VIBE_RE = /\b(kuthu|dance|party|club|edm|remix|bass|beat|dappan|item|dj|disco|thara local|jala jala|arabic kuthu|halamithi habibo|jimikki|dhol|nacho|fast|gym|power|alappara|bottle|machi|tasmac|sarakku|vethalaiya|vethala|potendi|billa|mankatha|baila|bailaa|thiruvizha|dappankuthu|aaluma|doluma|marana mass|vaathi coming|naa ready|jalabulanjangu|jalabulajangu|sodakku|otha sollaala|chinna machan|appadi podu|apdi podu|podu|o podu|nakka mukka|jithu jilladi|danga maari|donu donu|why this kolaveri|saroja|saman|nikolo|chennai 600028|jalsa|pannungada|manmadha raasa|taxi taxi|urvasi|mukkala|pettai|chikku bukku|rowdy baby|selfie pulla|vaadi pulla|no money|top tucker|kaavaalaa|kaavaala|chill bro|verithanam|pathala|guleba|kutti story|dandanakka|gana|gaana|whistle podu|manasilaayo|golden sparrow|matta|sawadeeka|kanimaa|chikitu|monica|jinguchaa|ranjithame|dippam dappam|adhaaru|karuthavanlaam|galeejaam|tasakku|kasu panam|local boys|kalasala|kurchi madathapetti|peelings|oo antava|naatu naatu|makkamishi|og sambavam|jolly o gymkhana|private party|kalyana vayasu|takkaru|senjitaley|pakkam vanthu|palanadhu|theri baby|adangaatha asuran|hunter vantaar|katchi sera|aasa kooda|illuminati|peppy|upbeat|funk|bhangra|lungi dance|badtameez|kar gayi chull|kala chashma|vaada bin laada|blinding lights|starboy|save your tears|after hours|levitating|don'?t start now|physical|espresso|uptown funk|can'?t stop the feeling|titanium|wake me up|dynamite|butter|synthwave|synthpop|electronic|house|techno|pop dance)\b/i;
  const MASS_VIBE_RE = /\b(mass|anthem|brass|hero|intro|whistle|thala|badass|hukum|tiger|jailer|master|leo|beast|vikram|roar|bgm|theme|veera|veezha veera|hunter|raavana|god mode|powerhouse|bloody sweet|kaththi|mersal|theri|kabali|neruppu da|aalaporan|petta|teaser|believer|thunder|natural|enemy|bones|humble|sicko mode|goosebumps|rap|drill|hip hop|rock)\b/i;
  const CHILL_VIBE_RE = /\b(chill|lofi|lo-fi|relax|peace|calm|coffee|midnight|breeze|ambient|aesthetic|slowed|reverb|unplugged|lullaby|midnight city|ocean eyes|vienna|golden hour|dandelions|snowfall|sweater weather|night changes|sunflower|circles|acoustic|indie)\b/i;
  const DEVOTIONAL_VIBE_RE = /\b(devotional|bhajan|carnatic|classical|raga|temple|flute|violin|nadaswaram|sloka|stotram|om|shiva|krishna|murugan|ayyappa|bakthi|bhakti|suprabhatam|gospel|worship)\b/i;
  const ROMANTIC_VIBE_RE = /\b(kadhal|kaadhal|love|romance|romantic|melody|anbe|acoustic|nenjam|vizhi|heart|soft|sweet|duet|priya|prema|ishq|pyaar|mohabbat|tum hi ho|kesariya|perfect|ennavale|munbe vaa|vaseegara|poongatrile|uyire|suttrum vizhi|new york nagaram|moongil thottam|thalli pogathey|pookkale|nenjukkul|ennodu nee|hosanna|vinnaithaandi|venmathiye|all of me|thinking out loud|until i found you|lover|a thousand years|enna solla|kannaana kanney|vennilave|malargale)\b/i;
  const KUTHU_VOCALIST_RE = /\b(anthony\s*daasan|velmurugan|gana\s*bala|gaana\s*bala|gaana\s*ulaganathan|rokesh|baba\s*sehgal|t\.?\s*rajendar|premgi\s*amaren|l\.?\s*r\.?\s*eswari|sukhbir|daler\s*mehndi|mika\s*singh|yo\s*yo\s*honey\s*singh|badshah|diljit\s*dosanjh|karan\s*aujla|nakash\s*aziz|benny\s*dayal)\b/i;

  function isVibeCompatible(seedVibe, candVibe, strict = true) {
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
    // melodic: compatible with melodic/romantic/chill, never dance/mass/sad
    return candVibe === 'melodic' || candVibe === 'romantic' || candVibe === 'chill';
  }

  function getVibeSearchKeyword(vibe, lang = '') {
    const l = String(lang || '').toLowerCase().trim();
    if (l === 'tamil' || !l) {
      if (l === 'tamil') {
        if (vibe === 'sad') return 'sad pathos melody';
        if (vibe === 'dance') return 'dance kuthu party';
        if (vibe === 'mass') return 'mass bgm theme';
        if (vibe === 'romantic') return 'romantic melody kadhal';
        if (vibe === 'chill') return 'chill lofi relax';
        if (vibe === 'devotional') return 'devotional classical';
        return 'melody';
      }
    }
    if (l === 'hindi') {
      if (vibe === 'sad') return 'sad emotional';
      if (vibe === 'dance') return 'dance party club';
      if (vibe === 'mass') return 'anthem energetic';
      if (vibe === 'romantic') return 'romantic love';
      if (vibe === 'chill') return 'chill lofi acoustic';
      if (vibe === 'devotional') return 'sufi devotional';
      return 'melody hits';
    }
    if (vibe === 'sad') return 'sad emotional ballad';
    if (vibe === 'dance') return 'dance pop upbeat';
    if (vibe === 'mass') return 'anthem energetic rock';
    if (vibe === 'romantic') return 'romantic love ballad';
    if (vibe === 'chill') return 'chill indie lofi';
    if (vibe === 'devotional') return 'classical instrumental';
    return 'pop hits';
  }

  /**
   * High-Precision 6-Category Vibe Classifier (with title-first precedence & confidence signal)
   * Categorizes any track into: 'sad', 'romantic', 'dance', 'mass', 'chill', 'devotional', or 'melodic'
   */
  function classifyVibeCategory(track) {
    if (!track) return { vibe: 'melodic', confident: false };
    if (track._vibeCategory && ['sad', 'romantic', 'dance', 'mass', 'chill', 'devotional', 'melodic'].includes(track._vibeCategory)) {
      return { vibe: track._vibeCategory, confident: track._vibeCategory !== 'melodic' || Boolean(track._vibeConfident) };
    }
    const titleStr = String(track.title || '').toLowerCase();
    const artistStr = String(track.artist || '').toLowerCase();
    const genreStr = String(track.genre || '').toLowerCase();
    const hintStr = `${track.mood || ''} ${track.vibe || ''}`.toLowerCase();
    const titleCore = `${titleStr} ${genreStr} ${hintStr}`.trim();
    const safeAlbum = /\b(best of|ultimate|hits|top\s*\d+|collection|evergreen|non.?stop|jukebox|special|compilation)\b/i.test(String(track.album || ''))
      ? ''
      : String(track.album || '').toLowerCase();
    const combo = `${titleStr} ${artistStr} ${safeAlbum} ${hintStr} ${genreStr}`.toLowerCase();

    // 1. Title + Explicit Mood/Genre take top priority (so movie names like "Beast" / "Kaadhal" don't override song vibe)
    if (SAD_VIBE_RE.test(titleCore)) return { vibe: 'sad', confident: true };
    if (DANCE_VIBE_RE.test(titleCore)) return { vibe: 'dance', confident: true };
    if (MASS_VIBE_RE.test(titleCore)) return { vibe: 'mass', confident: true };
    if (DEVOTIONAL_VIBE_RE.test(titleCore)) return { vibe: 'devotional', confident: true };
    if (CHILL_VIBE_RE.test(titleCore)) return { vibe: 'chill', confident: true };
    if (ROMANTIC_VIBE_RE.test(titleCore)) return { vibe: 'romantic', confident: true };

    // 2. Kuthu / Party / Folk Vocalist prior
    if (KUTHU_VOCALIST_RE.test(artistStr) && !SAD_VIBE_RE.test(combo) && !DEVOTIONAL_VIBE_RE.test(combo)) {
      return { vibe: 'dance', confident: true };
    }

    // 3. Genre tags
    if (/dance|electronic|house|edm|hip-hop|rap|disco|funk|synth|kuthu|party/.test(genreStr)) return { vibe: 'dance', confident: true };
    if (/rock|metal/.test(genreStr)) return { vibe: 'mass', confident: true };
    if (/ambient|chill|lo-fi|jazz|folk|acoustic|indie/.test(genreStr)) return { vibe: 'chill', confident: true };
    if (/classical|devotional|gospel/.test(genreStr)) return { vibe: 'devotional', confident: true };

    // 4. Explicit numeric acoustics (BPM / Energy)
    const hasBpm = typeof track.bpm === 'number' && !isNaN(track.bpm);
    const hasEnergy = typeof track.energy === 'number' && !isNaN(track.energy);
    const bpm = hasBpm ? track.bpm : 100;
    const energy = hasEnergy ? track.energy : 0.60;
    if (hasEnergy && energy < 0.42 && bpm < 88) return { vibe: 'sad', confident: true };
    if ((hasEnergy && energy > 0.75 && bpm > 116) || (hasBpm && bpm >= 118 && (!hasEnergy || energy >= 0.68))) return { vibe: 'dance', confident: true };
    if (hasEnergy && energy < 0.50) return { vibe: 'romantic', confident: true };

    // 5. Fallback combined metadata (Album / Artist keywords)
    if (SAD_VIBE_RE.test(combo)) return { vibe: 'sad', confident: true };
    if (MASS_VIBE_RE.test(combo)) return { vibe: 'mass', confident: true };
    if (DANCE_VIBE_RE.test(combo)) return { vibe: 'dance', confident: true };
    if (CHILL_VIBE_RE.test(combo)) return { vibe: 'chill', confident: true };
    if (DEVOTIONAL_VIBE_RE.test(combo)) return { vibe: 'devotional', confident: true };
    if (ROMANTIC_VIBE_RE.test(combo)) return { vibe: 'romantic', confident: true };

    return { vibe: 'melodic', confident: false };
  }

  function detectVibeCategory(track) {
    return classifyVibeCategory(track).vibe;
  }

  const NON_SONG_RE = /\b(karaoke|instrumental|minus\s*one|party\s*tyme|prosource|ameritz|serene\s*songs|made\s*pop|made\s*famous\s*by|in\s*the\s*style\s*of|type\s*beat|style\s*\)|soundalike|backing\s*version|tribute|hello\s*i'?m|lullaby\s*version|piano\s*tribute|string\s*quartet|thirukkural|thirupathigam|namasivaya|kolaru|sloka|stotram|mantra|discourse|audiobook|speech|dialogue|slowed|reverb|8d\s*audio|sped\s*up|nightcore|mashup|jukebox|non\s*stop|megamix)\b/i;

  const CLASSIC_ARTIST_RE = /\b(t\.?\s*m\.?\s*soundararajan|l\.?\s*r\.?\s*eswari|p\.?\s*susheela|m\.?\s*s\.?\s*viswanathan|k\.?\s*v\.?\s*mahadevan|a\.?\s*m\.?\s*rajah|ghantasala|p\.?\s*b\.?\s*srinivas|malaysia\s*vasudevan|lata\s*mangeshkar|kishore\s*kumar|mohammed\s*rafi|asha\s*bhosle|mukesh|manna\s*dey)\b/i;
  const MODERN_ARTIST_RE = /\b(anirudh|sai\s*abhyankkar|hiphop\s*tamizha|g\.?\s*v\.?\s*prakash|sam\s*c\.?\s*s\.?|leon\s*james|sean\s*roldan|asal\s*kolaar|paal\s*dabba)\b/i;

  function extractTrackYear(t) {
    if (!t) return 0;
    const y = parseInt(t.year || t.releaseYear || 0, 10);
    if (y >= 1940 && y <= 2030) return y;
    const m = String(t.album || t.title || '').match(/\b(19[4-9]\d|20[0-2]\d)\b/);
    return m ? parseInt(m[1], 10) : 0;
  }

  function isEraCompatible(seedYear, candYear, seedTrack = null, candTrack = null) {
    const isClassicSeed = (seedYear > 0 && seedYear <= 1995) || (seedTrack && CLASSIC_ARTIST_RE.test(seedTrack.artist || ''));
    const effSeedYear = isClassicSeed ? (seedYear > 0 && seedYear <= 1995 ? seedYear : 1978) : seedYear;
    const effCandYear = candYear || (candTrack && String(candTrack.id || '').startsWith('sp_') ? 2025 : 0);
    if (isClassicSeed && !effCandYear && candTrack && MODERN_ARTIST_RE.test(candTrack.artist || '')) return false;
    if (!effSeedYear || !effCandYear) return true;
    if (effSeedYear >= 2000 && effCandYear < 1995) return false;
    if (effSeedYear <= 1995 && effCandYear >= 2015) return false;
    return true;
  }

  function isPodcastTrack(track) {
    if (!track) return false;
    return Boolean(
      track.isPodcast ||
      track.quality === 'Podcast Audio Stream' ||
      track.type === 'podcast' ||
      String(track.id || '').startsWith('pod_')
    );
  }

  function normalizeLanguageTag(value) {
    const tag = String(value || '').toLowerCase().trim().replace(/_/g, '-').split('-')[0];
    const aliases = {
      ta: 'tamil', tam: 'tamil', tamil: 'tamil', en: 'english', eng: 'english', english: 'english',
      hi: 'hindi', hin: 'hindi', hindi: 'hindi', te: 'telugu', tel: 'telugu', telugu: 'telugu',
      ml: 'malayalam', mal: 'malayalam', malayalam: 'malayalam', kn: 'kannada', kan: 'kannada', kannada: 'kannada',
      pa: 'punjabi', pan: 'punjabi', punjabi: 'punjabi', es: 'spanish', spa: 'spanish', spanish: 'spanish',
      ko: 'korean', kor: 'korean', korean: 'korean', kpop: 'korean', ja: 'japanese', jpn: 'japanese', japanese: 'japanese',
      fr: 'french', fra: 'french', french: 'french'
    };
    return aliases[tag] || (['', 'unknown', 'all', 'mixed', 'und'].includes(tag) ? '' : tag);
  }

  function isTrackCompatible(seedTrack, candidate) {
    if (!seedTrack || !candidate || isPodcastTrack(seedTrack) || isPodcastTrack(candidate)) return false;
    const seedLanguage = detectLanguage(seedTrack);
    if (!seedLanguage || detectLanguage(candidate) !== seedLanguage) return false;
    // Continuous queues require compatible classified moods; never mix high-energy dance/mass
    // with melodic, romantic, sad, chill, or devotional tracks.
    const sVibe = detectVibeCategory(seedTrack);
    const cVibe = detectVibeCategory(candidate);
    if (sVibe === cVibe) return true;
    if ((sVibe === 'dance' || sVibe === 'mass') && (cVibe === 'dance' || cVibe === 'mass')) return true;
    return false;
  }

  function detectLanguage(track) {
    if (!track) return '';
    let lang = normalizeLanguageTag(track.language || track.lang || '');
    const text = `${track.title || ''} ${track.artist || ''} ${track.album || ''}`.toLowerCase();

    if (/[\u0b80-\u0bff]/.test(text)) return 'tamil';
    if (/[\u0900-\u097f]/.test(text)) return 'hindi';
    if (/[\u0c00-\u0c7f]/.test(text)) return 'telugu';
    if (/[\u0d00-\u0d7f]/.test(text)) return 'malayalam';
    if (/[\u0c80-\u0cff]/.test(text)) return 'kannada';
    if (/[\u0a00-\u0a7f]/.test(text)) return 'punjabi';

    // Explicit title/album language tags override upstream mis-tags
    if (/(\[|\(|-\s*)(tamil|kollywood)\b|\b(hot hits tamil|latest tamil|jailer\s*2)\b/i.test(text)) return 'tamil';
    if (/(\[|\(|-\s*)(hindi|bollywood)\b|\b(hot hits hindi)\b/i.test(text)) return 'hindi';
    if (/(\[|\(|-\s*)(telugu|tollywood)\b|\b(hot hits telugu)\b/i.test(text)) return 'telugu';
    if (/(\[|\(|-\s*)(malayalam|mollywood)\b|\b(hot hits malayalam)\b/i.test(text)) return 'malayalam';
    if (/(\[|\(|-\s*)(kannada|sandalwood)\b|\b(hot hits kannada)\b/i.test(text)) return 'kannada';

    if (/kolaveri|munbe vaa|vaathi coming|arabic kuthu|roddy theme|one name|katchi sera|radhimaa|veezha veera/i.test(text) && /anirudh|dhanush|rahman|sai abhyankkar|ilaiyaraaja|ilayaraja/i.test(text)) return 'tamil';
    if (lang) return lang;

    const punjabiArtists = ['karan aujla', 'diljit dosanjh', 'ap dhillon', 'sidhu moose wala', 'guru randhawa', 'shubh', 'ammy virk', 'punjabi'];
    if (punjabiArtists.some(pa => text.includes(pa))) return 'punjabi';

    const hindiArtists = ['arijit singh', 'neha kakkar', 'badshah', 'diljit', 'kumar sanu', 'lata mangeshkar', 'pritam', 'shreya ghoshal', 'atif aslam', 'vishal mishra', 'kk', 'sonu nigam', 'tanishk bagchi', 'mithoon', 'jubin nautiyal', 'mohit chauhan', 'sachin-jigar', 'bollywood', 'hindi'];
    if (hindiArtists.some(ha => text.includes(ha))) return 'hindi';

    const teluguArtists = ['devi sri prasad', 'thaman', 'm.m. keeravani', 'keeravani', 'mani sharma', 'tollywood', 'telugu'];
    if (teluguArtists.some(ta => text.includes(ta))) return 'telugu';

    const malayalamArtists = ['sushin shyam', 'hesham abdul wahab', 'vineeth sreenivasan', 'shaan rahman', 'mollywood', 'malayalam'];
    if (malayalamArtists.some(ma => text.includes(ma))) return 'malayalam';

    const englishArtists = ['taylor swift', 'the weeknd', 'adele', 'ed sheeran', 'dua lipa', 'drake', 'post malone', 'billie eilish', 'justin bieber', 'coldplay', 'bruno mars', 'eminem', 'sabrina carpenter', 'madcon', 'ariana grande', 'charlie puth', 'imagine dragons', 'm83', 'olivia rodrigo', 'sza', 'kendrick lamar', 'lady gaga', 'harry styles', 'shawn mendes', 'calvin harris', 'daft punk', 'sam smith', 'chappell roan', 'benson boone', 'gracie abrams', 'alex warren'];
    if (englishArtists.some(ea => text.includes(ea))) return 'english';

    if (text.includes('blackpink') || text.includes('jungkook') || text.includes('bts') || text.includes('newjeans')) return 'korean';
    if (text.includes('yoasobi') || text.includes('fujii kaze')) return 'japanese';
    if (text.includes('bad bunny') || text.includes('karol g')) return 'spanish';

    const tamilArtists = ['anirudh', 'a.r. rahman', 'ar rahman', 'rahman', 'harris jayaraj', 'yuvan', 'ilaiyaraaja', 'ilayaraja', 'sid sriram', 'pradeep kumar', 'santhosh narayanan', 'g.v. prakash', 'gv prakash', 'hiphop tamizha', 'dharan', 'd. imman', 'sean roldan', 'sai abhyankkar', 'vidyasagar', 'deva', 'dhanush', 'silambarasan', 'simbu', 'siva karthikeyan', 'sivakarthikeyan', 'vijay antony', 'sam c.s.', 'sam cs', 'leon james', 'justin prabhakaran', 'nivas k prasanna', 'vivek-mervin', 'darbuka siva', 'gana bala', 'gana balachandar', 'anthony daasan', 'tippu', 'chithra', 'p. susheela', 'spb', 's.p. balasubrahmanyam', 'haricharan', 'arrol corelli', 'anuradha sriram', 'yugendran', 'kollywood', 'tamil'];
    if (tamilArtists.some(ta => text.includes(ta))) return 'tamil';

    return '';
  }

  function isTamilTrack(track) {
    return detectLanguage(track) === 'tamil';
  }

  /**
   * Intelligently infers acoustic coordinates (BPM, Energy, Mood, Tempo)
   * if raw tags are missing from track metadata.
   */
  function inferAcoustics(track) {
    if (!track) {
      return { bpm: 105, energy: 0.60, mood: 'melodic', tempo: 'medium', genre: 'pop', language: '' };
    }

    let bpm = track.bpm || track.audioFeatures?.tempo || track.tempo;
    let energy = track.energy !== undefined ? track.energy : track.audioFeatures?.energy;
    let mood = (track.mood || track.vibe || '').toLowerCase().trim();
    let tempo = (typeof track.tempo === 'string' ? track.tempo : '').toLowerCase().trim();
    let genre = (track.genre || track.category || '').toLowerCase().trim();
    let language = detectLanguage(track);

    const hasNumericBpm = (typeof bpm === 'number' && !isNaN(bpm) && bpm > 30 && bpm < 250);
    const hasNumericEnergy = (typeof energy === 'number' && !isNaN(energy) && energy >= 0 && energy <= 1.0);

    const isGenericDefault = (bpm === 105 && energy === 0.60 && (!mood || mood === 'melodic'));

    // If already explicitly populated with non-generic numeric values, return directly
    if (!isGenericDefault && hasNumericBpm && hasNumericEnergy && mood) {
      return { bpm, energy, mood, tempo: tempo || (bpm > 115 ? 'fast' : bpm < 90 ? 'slow' : 'medium'), genre: genre || 'pop', language };
    }

    // Infer via title-first high-precision vibe classifier before artist DNA fallback
    const vibeCls = classifyVibeCategory(track);
    let inferredBpm = hasNumericBpm ? bpm : 105;
    let inferredEnergy = hasNumericEnergy ? energy : 0.60;
    let inferredMood = mood || 'melodic';
    let inferredTempo = tempo || 'medium';

    if (vibeCls.confident && vibeCls.vibe === 'sad') {
      inferredBpm = (hasNumericBpm && !isGenericDefault) ? bpm : 78;
      inferredEnergy = (hasNumericEnergy && !isGenericDefault) ? energy : 0.34;
      inferredMood = 'sad';
      inferredTempo = 'slow';
      genre = genre || 'sad';
    }
    else if (vibeCls.confident && vibeCls.vibe === 'dance') {
      inferredBpm = (hasNumericBpm && !isGenericDefault) ? bpm : 136;
      inferredEnergy = (hasNumericEnergy && !isGenericDefault) ? energy : 0.92;
      inferredMood = 'energetic';
      inferredTempo = 'fast';
      genre = genre || 'dance';
    }
    else if (vibeCls.confident && vibeCls.vibe === 'mass') {
      inferredBpm = (hasNumericBpm && !isGenericDefault) ? bpm : 128;
      inferredEnergy = (hasNumericEnergy && !isGenericDefault) ? energy : 0.88;
      inferredMood = 'energetic';
      inferredTempo = 'fast';
      genre = genre || 'mass';
    }
    else if (vibeCls.confident && vibeCls.vibe === 'chill') {
      inferredBpm = (hasNumericBpm && !isGenericDefault) ? bpm : 76;
      inferredEnergy = (hasNumericEnergy && !isGenericDefault) ? energy : 0.28;
      inferredMood = 'chill';
      inferredTempo = 'slow';
      genre = genre || 'lo-fi';
    }
    else if (vibeCls.confident && vibeCls.vibe === 'devotional') {
      inferredBpm = (hasNumericBpm && !isGenericDefault) ? bpm : 94;
      inferredEnergy = (hasNumericEnergy && !isGenericDefault) ? energy : 0.48;
      inferredMood = 'devotional';
      inferredTempo = 'medium';
      genre = genre || 'classical';
    }
    else if (vibeCls.confident && vibeCls.vibe === 'romantic') {
      inferredBpm = (hasNumericBpm && !isGenericDefault) ? bpm : 84;
      inferredEnergy = (hasNumericEnergy && !isGenericDefault) ? energy : 0.38;
      inferredMood = 'romantic';
      inferredTempo = 'slow';
      genre = genre || 'melody';
    }
    // 5. Artist DNA Fallback
    else {
      const art = (track.artist || '').toLowerCase();
      if (art.includes('anirudh') || art.includes('bad bunny') || art.includes('diljit') || art.includes('karan aujla') || art.includes('dua lipa') || art.includes('the weeknd') || art.includes('calvin harris')) {
        inferredBpm = hasNumericBpm ? bpm : 124;
        inferredEnergy = hasNumericEnergy ? energy : 0.82;
        inferredMood = 'energetic';
        inferredTempo = 'fast';
      } else if (art.includes('adele') || art.includes('sam smith') || art.includes('billie eilish')) {
        inferredBpm = hasNumericBpm ? bpm : 76;
        inferredEnergy = hasNumericEnergy ? energy : 0.34;
        inferredMood = 'sad';
        inferredTempo = 'slow';
      } else if (art.includes('sid sriram') || art.includes('pradeep kumar') || art.includes('arijit singh') || art.includes('shreya ghoshal') || art.includes('chinmayi') || art.includes('ed sheeran') || art.includes('taylor swift')) {
        inferredBpm = hasNumericBpm ? bpm : 86;
        inferredEnergy = hasNumericEnergy ? energy : 0.42;
        inferredMood = 'romantic';
        inferredTempo = 'slow';
      } else if (art.includes('harris jayaraj') || art.includes('harris')) {
        inferredBpm = hasNumericBpm ? bpm : 106;
        inferredEnergy = hasNumericEnergy ? energy : 0.68;
        inferredMood = 'romantic';
        inferredTempo = 'medium';
      } else if (art.includes('yuvan') || art.includes('santhosh narayanan')) {
        inferredBpm = hasNumericBpm ? bpm : 98;
        inferredEnergy = hasNumericEnergy ? energy : 0.62;
        inferredMood = 'melodic';
        inferredTempo = 'medium';
      } else if (art.includes('ilaiyaraaja') || art.includes('ilayaraja')) {
        inferredBpm = hasNumericBpm ? bpm : 88;
        inferredEnergy = hasNumericEnergy ? energy : 0.50;
        inferredMood = 'melodic';
        inferredTempo = 'medium';
      } else if (art.includes('rahman')) {
        inferredBpm = hasNumericBpm ? bpm : 96;
        inferredEnergy = hasNumericEnergy ? energy : 0.58;
        inferredMood = 'melodic';
        inferredTempo = 'medium';
      }
    }

    return {
      bpm: inferredBpm,
      energy: inferredEnergy,
      mood: inferredMood,
      tempo: inferredTempo,
      genre: genre || 'pop',
      language
    };
  }

  function extractAcoustics(track) {
    return inferAcoustics(track);
  }

  /**
   * Resilient Vibe Distance Calculation.
   * Compares acoustic, language, genre, era, repeat/skip penalties, and user likes. Never returns NaN.
   */
  function calculateVibeDistance(currentTrack, candidateTrack, taste = null) {
    if (!currentTrack || !candidateTrack) return 1.0;
    if (String(currentTrack.id) === String(candidateTrack.id)) return 9999.0;
    if (isPodcastTrack(candidateTrack)) return 9999.0;

    // 1. Blocked Filters check (Taste)
    if (taste) {
      if (Array.isArray(taste.blockedArtists)) {
        const candArtist = (candidateTrack.artist || '').toLowerCase();
        if (taste.blockedArtists.some(ba => candArtist.includes(ba.toLowerCase()))) {
          return 9999.0; // Blocked
        }
      }
      if (Array.isArray(taste.blockedTracks)) {
        if (taste.blockedTracks.includes(candidateTrack.id)) return 9999.0;
      }
    }

    const curAc = inferAcoustics(currentTrack);
    const candAc = inferAcoustics(candidateTrack);

    // Feature A: BPM Distance (Weight 0.25)
    const bpmDiff = Math.abs(curAc.bpm - candAc.bpm) / 160.0;
    const bpmScore = Math.min(1.0, bpmDiff) * 0.25;

    // Feature B: Energy Distance (Weight 0.30)
    const energyDiff = Math.abs(curAc.energy - candAc.energy);
    const energyScore = Math.min(1.0, energyDiff) * 0.30;

    // Feature C: Strict Vibe Consistency & Mood Alignment
    const curVibe = detectVibeCategory(currentTrack);
    const candVibe = detectVibeCategory(candidateTrack);

    // Bidirectional hard vibe boundaries: never mix dance/mass with romantic/melodic/sad/chill/devotional or sad with dance/mass
    if (!isVibeCompatible(curVibe, candVibe, true)) {
      return 9999.0;
    }

    let moodScore = 0.0;
    if (curVibe === candVibe) {
      moodScore = 0.0;
    } else if ((curVibe === 'dance' && candVibe === 'mass') || (curVibe === 'mass' && candVibe === 'dance')) {
      moodScore = 0.08;
    } else if ((curVibe === 'romantic' && candVibe === 'chill') || (curVibe === 'chill' && candVibe === 'romantic')) {
      moodScore = 0.04;
    } else if ((curVibe === 'romantic' && candVibe === 'melodic') || (curVibe === 'melodic' && candVibe === 'romantic') ||
               (curVibe === 'chill' && candVibe === 'melodic') || (curVibe === 'melodic' && candVibe === 'chill')) {
      moodScore = 0.06;
    } else if (curVibe === 'sad' && (candVibe === 'romantic' || candVibe === 'chill')) {
      moodScore = 0.10;
    } else {
      moodScore = 0.32;
    }

    // Feature D: Tempo & Genre Alignment
    const tempoScore = (curAc.tempo === candAc.tempo) ? 0.0 : 0.12;
    const genreBonus = (curAc.genre && candAc.genre && curAc.genre !== 'pop' && curAc.genre === candAc.genre) ? -0.04 : 0.0;

    let normalizedDist = bpmScore + energyScore + moodScore + tempoScore + genreBonus;

    // Feature E: Metadata, Language, Era & User Behavior Signals
    let synergyModifier = 0.0;
    const curArtist = (currentTrack.artist || '').toLowerCase().trim();
    const candArtist = (candidateTrack.artist || '').toLowerCase().trim();
    const curAlbum = (currentTrack.album || currentTrack.category || '').toLowerCase().trim();
    const candAlbum = (candidateTrack.album || candidateTrack.category || '').toLowerCase().trim();
    const isGenericAlbum = (alb) => !alb || /\b(best of|hits of|top hits|romantic|melody|chill|single|collection|playlist|evergreen|greatest)\b/i.test(alb);

    const sameSoundtrack = Boolean(
      curAlbum && candAlbum && curAlbum.length >= 3 && !isGenericAlbum(curAlbum) && !isGenericAlbum(candAlbum) &&
      (curAlbum === candAlbum || curAlbum.includes(candAlbum) || candAlbum.includes(curAlbum))
    );
    const curPrimary = cleanArtistPrimaryKey(curArtist);
    const candPrimary = cleanArtistPrimaryKey(candArtist);
    const sameArtist = Boolean(curPrimary && candPrimary && curPrimary === candPrimary);
    const isFavArtist = Boolean(taste && Array.isArray(taste.favoriteArtists) && taste.favoriteArtists.some(fa => candArtist.includes(fa.toLowerCase())));

    // 1. Language relevance (strong signal, while allowing cross-language when same artist/album/favorite)
    const curLang = curAc.language || detectLanguage(currentTrack);
    const candLang = candAc.language || detectLanguage(candidateTrack);
    if (curLang && candLang) {
      if (curLang === candLang) {
        synergyModifier -= 0.10;
      } else if (!sameArtist && !sameSoundtrack && !isFavArtist) {
        synergyModifier += 0.50;
      } else {
        synergyModifier += 0.15;
      }
    } else if (curLang && !candLang) {
      synergyModifier += 0.12;
    }

    // 2. Era proximity
    const seedYear = extractTrackYear(currentTrack);
    const candYear = extractTrackYear(candidateTrack);
    if (seedYear && candYear) {
      const yearGap = Math.abs(seedYear - candYear);
      if (yearGap <= 5) synergyModifier -= 0.04;
      else if (yearGap >= 20) synergyModifier += 0.16;
    }

    // 3. Same-movie soundtrack & artist affinity
    if (sameSoundtrack) synergyModifier -= 0.08;
    if (sameArtist) synergyModifier -= 0.03;
    if (isFavArtist) synergyModifier -= 0.08;

    // 4. Liked track preference
    try {
      if (typeof window !== 'undefined' && window.likedTrackIds && window.likedTrackIds.has(String(candidateTrack.id))) {
        synergyModifier -= 0.06;
      }
    } catch (e) {}

    // 5. Recent repeat, artist cooldown & skipped track penalties (non-permanent, decayable)
    try {
      const recentHist = (typeof window !== 'undefined' && window.AudioPlayer && Array.isArray(window.AudioPlayer.history))
        ? window.AudioPlayer.history.slice(-20)
        : [];
      const recIds = (global.Recommender && typeof global.Recommender.getRecentlyPlayedIds === 'function')
        ? new Set(global.Recommender.getRecentlyPlayedIds())
        : null;
      if (recentHist.some(h => h && String(h.id) === String(candidateTrack.id)) || (recIds && recIds.has(String(candidateTrack.id)))) {
        synergyModifier += 0.45;
      }
      if (global.Recommender) {
        if (typeof global.Recommender.getFeedbackAdjustment === 'function') {
          synergyModifier -= global.Recommender.getFeedbackAdjustment(candidateTrack) * 0.14;
        }
        if (typeof global.Recommender.getArtistCooldownPenalty === 'function') {
          synergyModifier += global.Recommender.getArtistCooldownPenalty(candidateTrack) * 0.35;
        }
      }
      const spProfile = (typeof window !== 'undefined' && window.SpotifyEngine && typeof window.SpotifyEngine.getProfile === 'function')
        ? window.SpotifyEngine.getProfile()
        : null;
      const skippedList = Array.isArray(taste?.skippedTracks) ? taste.skippedTracks : (spProfile?.skippedTracks || []);
      const skipEntry = skippedList.find(s => s && String(s.id) === String(candidateTrack.id));
      if (skipEntry) {
        const ageHours = Math.max(0, (Date.now() - (skipEntry.skippedAt || 0)) / (1000 * 60 * 60));
        if (ageHours < 24) {
          synergyModifier += Math.max(0.15, 0.50 * (1 - ageHours / 24));
        }
      }
    } catch (e) {}

    return Math.max(0.01, normalizedDist + synergyModifier);
  }

  function addRelatedTracks(key, tracks) {
    if (!key || !Array.isArray(tracks) || tracks.length === 0) return;
    const cacheKey = key.toLowerCase().trim();
    const existing = relatedTracksCache.get(cacheKey) || [];
    const merged = [...existing];
    const seen = new Set(existing.map(t => t.id));
    for (const t of tracks) {
      if (t && t.id && !seen.has(t.id)) {
        seen.add(t.id);
        merged.push(t);
      }
    }
    if (relatedTracksCache.size >= 60 && !relatedTracksCache.has(cacheKey)) {
      const oldestKey = relatedTracksCache.keys().next().value;
      if (oldestKey !== undefined) relatedTracksCache.delete(oldestKey);
    }
    relatedTracksCache.set(cacheKey, merged.slice(0, 60));
  }

  function getAllRelatedTracks() {
    const all = [];
    const seen = new Set();
    for (const arr of relatedTracksCache.values()) {
      for (const t of arr) {
        if (t && t.id && !seen.has(t.id)) {
          seen.add(t.id);
          all.push(t);
        }
      }
    }
    return all;
  }

  /**
   * Helper: Asynchronously fetches related online tracks by artist or album.
   * Results are cached for 30 minutes.
   */
  async function fetchRelatedOnlineTracks(track, externalSignal = null) {
    if (!track || isPodcastTrack(track) || externalSignal?.aborted) return [];
    const queries = [];
    const alb = (track.album || "").replace(/\(From.*?\)/i, "").trim();
    const art = pickComposerOrPrimaryArtist(track.artist || "");
    const seedVibe = detectVibeCategory(track);
    const lang = detectLanguage(track);
    const vibeKeyword = getVibeSearchKeyword(seedVibe, lang);

    if (art && art.length >= 3 && !/unknown|various/i.test(art)) {
      queries.push(`${art} ${vibeKeyword}`.trim());
    }
    if (lang) {
      queries.push(`${lang} ${vibeKeyword} songs`.trim());
    } else if (track.title) {
      queries.push(`${track.title} ${vibeKeyword}`.trim());
    }
    if (alb && alb.length >= 3 && !/\b(single|hits|best of|collection|romantic|melody|unknown)\b/i.test(alb)) {
      queries.push(alb);
    }

    const fetchedTracks = [];

    for (const query of queries) {
      if (externalSignal?.aborted) break;
      const cacheKey = query.toLowerCase().trim();
      if (relatedTracksCache.has(cacheKey)) {
        fetchedTracks.push(...relatedTracksCache.get(cacheKey));
        continue;
      }

      try {
        const endpoint = `${getVibeApiPrefix()}/api/search?q=${encodeURIComponent(query)}&limit=15`;
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 3500);
        const onExtAbort = () => controller.abort();
        if (externalSignal) externalSignal.addEventListener('abort', onExtAbort, { once: true });

        const res = await fetch(endpoint, { signal: controller.signal });
        clearTimeout(timeoutId);
        if (externalSignal) externalSignal.removeEventListener('abort', onExtAbort);

        if (res.ok) {
          const json = await res.json();
          const rawSongs = json?.songs || json?.results || json?.tracks || json?.data || [];
          const formatted = rawSongs.map((item, idx) => {
            const formattedTrack = {
              id: item.id || `rel_${Date.now()}_${idx}`,
              title: item.title,
              artist: item.artist,
              album: item.album || '',
              duration: item.duration || 210,
              artwork: item.artwork || item.image || '',
              streamUrl: item.streamUrl || '',
              quality: item.quality || 'FLAC / 320kbps Lossless',
              language: item.language || lang || ''
            };
            const ac = inferAcoustics(formattedTrack);
            formattedTrack.bpm = item.bpm || ac.bpm;
            formattedTrack.energy = item.energy ?? ac.energy;
            if (item.gain !== undefined && item.gain !== null) formattedTrack.gain = item.gain;
            if (item.loudness !== undefined && item.loudness !== null) formattedTrack.loudness = item.loudness;
            if (item.valence !== undefined && item.valence !== null) formattedTrack.valence = item.valence;
            if (item.danceability !== undefined && item.danceability !== null) formattedTrack.danceability = item.danceability;
            if (item.acousticness !== undefined && item.acousticness !== null) formattedTrack.acousticness = item.acousticness;
            formattedTrack.mood = item.mood || ac.mood;
            formattedTrack.tempo = item.tempo || ac.tempo;
            formattedTrack.genre = item.genre || ac.genre;
            return formattedTrack;
          });

          addRelatedTracks(cacheKey, formatted);
          fetchedTracks.push(...formatted);
          setTimeout(() => relatedTracksCache.delete(cacheKey), 30 * 60 * 1000);
        }
      } catch (e) {}
    }

    return fetchedTracks;
  }

  function getSafeUserTaste() {
    try {
      if (typeof window !== 'undefined' && window.ProfileManager && typeof window.ProfileManager.getUserTaste === 'function') {
        return window.ProfileManager.getUserTaste();
      }
      if (typeof window !== 'undefined' && window.SpotifyEngine && typeof window.SpotifyEngine.getProfile === 'function') {
        const p = window.SpotifyEngine.getProfile() || {};
        return {
          languages: Array.isArray(p.preferredLanguages) ? p.preferredLanguages : [],
          favoriteArtists: Object.keys(p.artists || {}).filter(k => (p.artists[k] || 0) >= 15),
          blockedArtists: [],
          blockedTracks: [],
          skippedTracks: Array.isArray(p.skippedTracks) ? p.skippedTracks : [],
          acousticPreferences: p.acousticPreferences || null
        };
      }
    } catch (e) {}
    return null;
  }

  /**
   * Main Standalone Vibe Recommendation Function:
   * Uses TF-IDF cosine + acoustic Vibe-Matching + persistent recentlyPlayedIds (with oldest-50% eviction),
   * 2-3 track artist cooldown, and score-weighted selection from top 6-8 candidates.
   */
  function getNextVibeTrack(currentTrack, catalog, history = [], targetLanguage = null, options = {}) {
    if ((!currentTrack && (!catalog || catalog.length === 0)) || isPodcastTrack(currentTrack)) return null;

    const taste = getSafeUserTaste();
    const appState = (typeof window !== 'undefined' && window.State) ? window.State : null;

    // 1. Language signal from current track (or explicit targetLanguage)
    let enforcedLang = detectLanguage(currentTrack) || targetLanguage || '';
    enforcedLang = normalizeLanguageTag(enforcedLang);
    if (enforcedLang && !detectLanguage(currentTrack)) currentTrack.language = enforcedLang;

    // 2. Build Multi-Source Candidate Pool:
    const searchPool = (appState && Array.isArray(appState.lastSearchResults)) ? appState.lastSearchResults : [];

    const relatedPool = [];
    if (currentTrack) {
      const albKey = (currentTrack.album || "").toLowerCase().trim();
      const artKey = (currentTrack.artist?.split(/[,&]/)[0] || "").toLowerCase().trim();
      if (relatedTracksCache.has(albKey)) relatedPool.push(...relatedTracksCache.get(albKey));
      if (relatedTracksCache.has(artKey)) relatedPool.push(...relatedTracksCache.get(artKey));
    }

    const catalogPool = Array.isArray(catalog) ? catalog : (appState?.allSongs || []);

    // Merge and deduplicate candidates by ID
    const mergedMap = new Map();
    for (const t of [...relatedPool, ...searchPool, ...catalogPool]) {
      if (t && t.id && !isPodcastTrack(t) && !mergedMap.has(t.id)) {
        mergedMap.set(t.id, t);
      }
    }
    const allCandidates = Array.from(mergedMap.values());
    if (allCandidates.length === 0) return null;

    // 3. Build persistent recentlyPlayedIds exclusion list (merged with session history)
    const recEngine = global.Recommender;
    const recentOrder = [];
    const histIdToCanon = new Map();
    const pushHistId = (rawId, titleStr = '') => {
      if (!rawId) return;
      const k = String(rawId);
      const prevIdx = recentOrder.indexOf(k);
      if (prevIdx >= 0) recentOrder.splice(prevIdx, 1);
      recentOrder.push(k);
      if (titleStr) {
        const c = normalizeCanonicalTitle(titleStr);
        if (c) histIdToCanon.set(k, { canon: c, title: titleStr });
      }
    };
    if (recEngine && typeof recEngine.getRecentlyPlayedIds === 'function') {
      recEngine.getRecentlyPlayedIds().forEach(id => pushHistId(id));
    }
    if (recEngine && typeof recEngine.getRecentMeta === 'function') {
      recEngine.getRecentMeta().forEach(m => {
        if (m && m.id && m.canonTitle) histIdToCanon.set(String(m.id), { canon: m.canonTitle, title: m.canonTitle });
      });
    }
    const extraHistTitles = [];
    (Array.isArray(history) ? history.slice(-25) : []).forEach(h => {
      if (h && typeof h === 'object') {
        if (h.id) pushHistId(h.id, h.title || '');
        else if (h.title) extraHistTitles.push(h.title);
      } else if (typeof h === 'string') {
        pushHistId(h);
      }
    });

    // Collect recent 2-3 artists for artist cooldown
    const recentArtistsSet = new Set();
    const recentArtSrc = (Array.isArray(history) ? history.slice(-3) : []);
    recentArtSrc.forEach(h => {
      const a = cleanArtistPrimaryKey(h?.artist || '');
      if (a) recentArtistsSet.add(a);
    });
    if (recEngine && typeof recEngine.getRecentArtists === 'function') {
      recEngine.getRecentArtists().slice(0, 3).forEach(a => {
        if (a) recentArtistsSet.add(String(a).toLowerCase().trim());
      });
    }

    const seedVibe = detectVibeCategory(currentTrack);
    const isHighEnergySeed = (seedVibe === 'dance' || seedVibe === 'mass');

    const passesLanguage = (cand) => {
      if (!enforcedLang) return true;
      return detectLanguage(cand) === enforcedLang;
    };

    const passesBaseGuards = (t) => {
      if (!t || !t.id || isPodcastTrack(t)) return false;
      if (currentTrack && String(t.id) === String(currentTrack.id)) return false;
      if (t.duration && t.duration <= 45) return false;
      if (currentTrack && isSameSongOrReprise(t.title, currentTrack.title)) return false;
      if (taste && Array.isArray(taste.blockedArtists)) {
        const candArt = (t.artist || '').toLowerCase();
        if (taste.blockedArtists.some(ba => candArt.includes(ba.toLowerCase()))) return false;
      }
      if (taste && Array.isArray(taste.blockedTracks) && taste.blockedTracks.includes(t.id)) {
        return false;
      }
      return true;
    };

    // 4. Filter with strict anti-repeat; evict ONLY oldest 50% of history when catalog is exhausted
    let workingHistory = [...recentOrder];
    const runPoolFilter = (histList, vibeStrict, langStrict, applyArtistCooldown) => {
      const exSet = new Set(histList);
      const exCanon = new Set();
      const exTitles = [...extraHistTitles];
      histList.forEach(id => {
        const info = histIdToCanon.get(id);
        if (info) {
          if (info.canon) exCanon.add(info.canon);
          if (info.title) exTitles.push(info.title);
        }
      });
      return allCandidates.filter(t => {
        if (!passesBaseGuards(t)) return false;
        if (exSet.has(String(t.id))) return false;
        const c = normalizeCanonicalTitle(t.title || '');
        if (c && exCanon.has(c)) return false;
        if (exTitles.some(ht => isSameSongOrReprise(t.title, ht))) return false;
        if (applyArtistCooldown && recentArtistsSet.size > 0) {
          const candArt = cleanArtistPrimaryKey(t.artist || '');
          if (candArt && recentArtistsSet.has(candArt)) return false;
        }
        if (langStrict && !passesLanguage(t)) return false;
        if (vibeStrict === true) {
          if (detectVibeCategory(t) !== seedVibe) return false;
        } else if (vibeStrict === false) {
          if (!isVibeCompatible(seedVibe, detectVibeCategory(t), false)) return false;
        } else if (isHighEnergySeed) {
          // Never drop vibe bounds completely for dance/mass seeds (would leak melodic/sad)
          if (!isVibeCompatible(seedVibe, detectVibeCategory(t), false)) return false;
        }
        return true;
      });
    };

    const hasAnyLangCandidate = Boolean(enforcedLang) && allCandidates.some(t => passesBaseGuards(t) && passesLanguage(t));

    let candidatePool = runPoolFilter(workingHistory, true, true, true);
    if (candidatePool.length === 0) candidatePool = runPoolFilter(workingHistory, true, true, false);
    if (candidatePool.length === 0) candidatePool = runPoolFilter(workingHistory, false, true, false);
    if (candidatePool.length === 0 && !isHighEnergySeed) candidatePool = runPoolFilter(workingHistory, null, true, false);
    if (candidatePool.length === 0 && !hasAnyLangCandidate) candidatePool = runPoolFilter(workingHistory, isHighEnergySeed ? false : null, false, false);

    // If nearly the entire catalog has been played, evict oldest 50% of history iteratively instead of clearing all
    while (candidatePool.length === 0 && workingHistory.length > 0) {
      const evictCount = Math.max(1, Math.ceil(workingHistory.length * 0.5));
      workingHistory = workingHistory.slice(evictCount);
      candidatePool = runPoolFilter(workingHistory, true, true, false);
      if (candidatePool.length === 0) candidatePool = runPoolFilter(workingHistory, false, true, false);
      if (candidatePool.length === 0 && !isHighEnergySeed) candidatePool = runPoolFilter(workingHistory, null, true, false);
      if (candidatePool.length === 0 && !hasAnyLangCandidate) candidatePool = runPoolFilter(workingHistory, isHighEnergySeed ? false : null, false, false);
      if (workingHistory.length === 0) break;
    }

    if (candidatePool.length === 0) {
      return null;
    }

    // 5. Score via TF-IDF Cosine + Acoustic Distance and pick via weighted top 6-8 sampling
    let chosenTrack = null;
    let chosenDistance = 0.25;

    if (recEngine && typeof recEngine.scoreCandidates === 'function' && typeof recEngine.selectWeightedTopK === 'function') {
      const recScored = recEngine.scoreCandidates(currentTrack, candidatePool, {
        history,
        corpus: allCandidates
      }).map((item, idx) => {
        const dist = calculateVibeDistance(currentTrack, item.track, taste);
        const combinedScore = item.score + (1 / (1 + Math.min(20, dist))) * 0.35 - idx * 0.0001;
        return {
          track: item.track,
          score: combinedScore,
          distance: dist
        };
      });
      recScored.sort((a, b) => b.score - a.score);
      const picked = options?.deterministic
        ? recScored[0]
        : recEngine.selectWeightedTopK(recScored, { topKMin: 6, topKMax: 8 });
      if (picked && picked.track) {
        chosenTrack = picked.track;
        chosenDistance = picked.distance;
      }
    }

    if (!chosenTrack) {
      const scored = candidatePool.map((cand, idx) => {
        const dist = calculateVibeDistance(currentTrack, cand, taste);
        return { track: cand, distance: dist + (idx * 0.0001) };
      });
      scored.sort((a, b) => a.distance - b.distance);
      const topPool = scored.slice(0, Math.min(scored.length, 7));
      let chosenItem = topPool[0];
      if (!options?.deterministic && topPool.length > 1) {
        const minD = topPool[0].distance;
        const weights = topPool.map((item, i) => Math.exp(-(item.distance - minD) / 0.18) / (1 + i * 0.12));
        const totalW = weights.reduce((a, b) => a + b, 0);
        let r = Math.random() * totalW;
        for (let i = 0; i < topPool.length; i++) {
          r -= weights[i];
          if (r <= 0) { chosenItem = topPool[i]; break; }
        }
      }
      chosenTrack = chosenItem.track;
      chosenDistance = chosenItem.distance;
    }

    // Construct "Why this song?" hint
    let whyHint = "Vibe match";
    if (currentTrack && chosenTrack) {
      const curAc = inferAcoustics(currentTrack);
      const chosenAc = inferAcoustics(chosenTrack);
      if (currentTrack.album && chosenTrack.album && currentTrack.album.toLowerCase() === chosenTrack.album.toLowerCase()) {
        whyHint = `From the same soundtrack: "${chosenTrack.album}"`;
      } else if (taste && Array.isArray(taste.favoriteArtists) && taste.favoriteArtists.some(fa => (chosenTrack.artist || '').toLowerCase().includes(fa.toLowerCase()))) {
        whyHint = `Picked for your favorite artist: ${chosenTrack.artist?.split(/[,&]/)[0]}`;
      } else if (currentTrack.artist && chosenTrack.artist && currentTrack.artist.split(/[,&]/)[0] === chosenTrack.artist.split(/[,&]/)[0]) {
        whyHint = `More by ${chosenTrack.artist.split(/[,&]/)[0]}`;
      } else if (curAc.mood === chosenAc.mood) {
        whyHint = `Continuing your ${curAc.mood} vibe`;
      } else {
        whyHint = `Acoustic cosine match (${Math.round(Math.max(0.6, 1 - Math.min(0.4, chosenDistance)) * 100)}% vibe fit)`;
      }
    }
    chosenTrack._vibeWhy = whyHint;

    // Asynchronously fetch related tracks for next iteration
    fetchRelatedOnlineTracks(chosenTrack).catch(() => {});

    return chosenTrack;
  }

  /**
   * Async variant that proactively queries online related tracks if the candidate pool is sparse.
   */
  async function resolveNextVibeTrackAsync(currentTrack, candidates = [], history = [], targetLanguage = null, options = {}) {
    if (!currentTrack || isPodcastTrack(currentTrack) || options?.signal?.aborted) return null;

    const lang = targetLanguage || detectLanguage(currentTrack) || '';

    // Proactively fetch and populate related tracks for current song
    try {
      await fetchRelatedOnlineTracks(currentTrack, options?.signal || null);
    } catch (e) {}

    if (options?.signal?.aborted) return null;

    const pool = (typeof window !== 'undefined' && window.AllSongPool && window.AllSongPool.length > 0)
      ? window.AllSongPool
      : [];
    const related = getAllRelatedTracks();

    const mergedCandidates = [
      ...(Array.isArray(candidates) ? candidates : []),
      ...related,
      ...pool
    ];

    return getNextVibeTrack(currentTrack, mergedCandidates, history, lang);
  }


  /**
   * Spotify-Grade Continuous Radio Track Fetcher
   * Fetches the next best acoustic/vibe match deterministically when the current song completes.
   */
  async function getContinuousRadioTrack(currentTrack, history = [], options = {}) {
    if (!currentTrack || isPodcastTrack(currentTrack) || options?.signal?.aborted) return null;
    const prefix = getVibeApiPrefix();
    const taste = getSafeUserTaste();
    const signal = options?.signal || null;

    const recentHistory = (Array.isArray(history) ? history : []).slice(-35);
    const historyIds = new Set(recentHistory.map(h => typeof h === 'string' ? h : String(h?.id)).filter(Boolean));
    if (global.Recommender && typeof global.Recommender.getRecentlyPlayedIds === 'function') {
      global.Recommender.getRecentlyPlayedIds().forEach(id => historyIds.add(String(id)));
    }
    if (currentTrack.id) historyIds.add(String(currentTrack.id));
    const historyTitles = new Set(recentHistory.map(h => typeof h === 'string' ? '' : (h?.title || '').toLowerCase().trim()).filter(Boolean));
    if (currentTrack.title) historyTitles.add((currentTrack.title || '').toLowerCase().trim());
    const historyCanon = new Set(recentHistory.map(h => typeof h === 'string' ? '' : normalizeCanonicalTitle(h?.title)).filter(Boolean));
    if (global.Recommender && typeof global.Recommender.getRecentMeta === 'function') {
      global.Recommender.getRecentMeta().forEach(m => {
        if (m?.canonTitle) historyCanon.add(m.canonTitle);
      });
    }
    const curCanon = normalizeCanonicalTitle(currentTrack.title);
    if (curCanon) historyCanon.add(curCanon);
    const historyTitleList = recentHistory.map(h => (h && typeof h === 'object' ? h.title : '')).filter(Boolean);

    const recentArtistsSet = new Set();
    recentHistory.slice(-3).forEach(h => {
      const a = cleanArtistPrimaryKey(h?.artist || '');
      if (a) recentArtistsSet.add(a);
    });
    if (global.Recommender && typeof global.Recommender.getRecentArtists === 'function') {
      global.Recommender.getRecentArtists().slice(0, 3).forEach(a => {
        if (a) recentArtistsSet.add(String(a).toLowerCase().trim());
      });
    }

    const queueTracks = (typeof window !== 'undefined' && window.AudioPlayer && Array.isArray(window.AudioPlayer.queue))
      ? window.AudioPlayer.queue
      : [];
    const queueIds = new Set(queueTracks.map(q => String(q?.id)).filter(Boolean));
    const queueTitles = new Set(queueTracks.map(q => (q?.title || '').toLowerCase().trim()).filter(Boolean));
    const queueCanon = new Set(queueTracks.map(q => normalizeCanonicalTitle(q?.title)).filter(Boolean));
    const queueTitleList = queueTracks.map(q => q?.title || '').filter(Boolean);

    let seedLang = detectLanguage(currentTrack);
    const initialVibeCls = classifyVibeCategory(currentTrack);
    let seedVibe = initialVibeCls.vibe;
    const seedArtistKey = cleanArtistPrimaryKey(currentTrack.artist || '');
    const seedYear = extractTrackYear(currentTrack);

    const isValidCandidate = (cand, strictVibe = true, fromLocal = false) => {
      if (!cand || !cand.id || !cand.title || isPodcastTrack(cand)) return false;
      const candStr = `${cand.title} ${cand.artist || ''} ${cand.album || ''}`;
      if (NON_SONG_RE.test(candStr)) return false;
      if (fromLocal && !isEraCompatible(seedYear, extractTrackYear(cand), currentTrack, cand)) return false;
      const titleKey = cand.title.toLowerCase().trim();
      const canonKey = normalizeCanonicalTitle(cand.title);
      if (isSameSongOrReprise(cand.title, currentTrack.title)) return false;
      if (historyIds.has(String(cand.id)) || queueIds.has(String(cand.id))) return false;
      if (historyTitles.has(titleKey) || queueTitles.has(titleKey)) return false;
      if (canonKey && (historyCanon.has(canonKey) || queueCanon.has(canonKey))) return false;
      if (historyTitleList.some(ht => isSameSongOrReprise(cand.title, ht))) return false;
      if (queueTitleList.some(qt => isSameSongOrReprise(cand.title, qt))) return false;

      if (taste && Array.isArray(taste.blockedArtists)) {
        const candArt = (cand.artist || '').toLowerCase();
        if (taste.blockedArtists.some(ba => candArt.includes(ba.toLowerCase()))) return false;
      }
      if (taste && Array.isArray(taste.blockedTracks) && taste.blockedTracks.map(String).includes(String(cand.id))) return false;
      if (taste && Array.isArray(taste.blockedTrackTitles) && taste.blockedTrackTitles.includes(titleKey)) return false;

      const candArtKey = cleanArtistPrimaryKey(cand.artist || '');
      // Avoid consecutive repeat of the same artist when we have other choices
      if (seedArtistKey && candArtKey && candArtKey === seedArtistKey && collected.length >= 3) return false;

      // Popularity and artist affinity never override a known seed language.
      const candLang = detectLanguage(cand);
      if (seedLang) {
        if (candLang !== seedLang) return false;
      } else if (fromLocal) {
        return false;
      }

      const candVibe = detectVibeCategory(cand);
      return isVibeCompatible(seedVibe, candVibe, strictVibe);
    };

    const collected = [];
    const collectedIds = new Set();
    const collectedCanon = new Set();
    const pushIfValid = (cand, fromLocal = false) => {
      if (!cand || !cand.id || collectedIds.has(String(cand.id))) return;
      const cKey = normalizeCanonicalTitle(cand.title || '');
      if (cKey && collectedCanon.has(cKey)) return;
      if (collected.some(x => isSameSongOrReprise(x.title, cand.title))) return;
      if (cand.streamUrl && isValidCandidate(cand, true, fromLocal)) {
        collectedIds.add(String(cand.id));
        if (cKey) collectedCanon.add(cKey);
        collected.push(fromLocal ? { ...cand, _fromLocal: true } : cand);
      }
    };

    // Step 1: Upstream Vibe Radio candidates
    try {
      const skippedIdList = Array.isArray(taste?.skippedTracks)
        ? taste.skippedTracks.slice(-20).map(s => (typeof s === 'string' ? s : (s?.id || ''))).filter(Boolean)
        : [];
      const blockedIdList = Array.isArray(taste?.blockedTracks) ? taste.blockedTracks.map(String).filter(Boolean) : [];
      const blockedArtistList = Array.isArray(taste?.blockedArtists) ? taste.blockedArtists.map(String).filter(Boolean) : [];
      const blockedTitleList = Array.isArray(taste?.blockedTrackTitles) ? taste.blockedTrackTitles.map(String).filter(Boolean) : [];
      const seedHistoryList = (Array.isArray(history) ? history : [])
        .filter(h => h && !isPodcastTrack(h) && String(h.id || '') !== String(currentTrack.id || ''))
        .slice(-5)
        .map(h => ({ id: h.id || '', title: h.title || '', artist: h.artist || h.primaryArtist || '', lang: h.language || h.lang || '' }));
      const qParams = new URLSearchParams({
        id: currentTrack.id || '',
        title: currentTrack.title || '',
        artist: currentTrack.artist || '',
        album: currentTrack.album || '',
        year: seedYear ? String(seedYear) : '',
        genre: currentTrack.genre || '',
        bpm: currentTrack.bpm || '',
        mood: currentTrack.mood || currentTrack._vibeCategory || '',
        lang: currentTrack.language || seedLang || '',
        excludeIds: Array.from(historyIds).slice(-35).join(','),
        excludeTitles: Array.from(historyCanon).slice(-35).join(','),
        skippedIds: skippedIdList.join(','),
        blockedIds: blockedIdList.slice(-50).join(','),
        blockedArtists: blockedArtistList.slice(-30).join(','),
        blockedTracks: blockedTitleList.slice(-50).join(','),
        seedHistory: seedHistoryList.length > 0 ? JSON.stringify(seedHistoryList) : ''
      });
      const res = await fetch(`${prefix}/api/radio?${qParams.toString()}`, signal ? { signal } : undefined);
      if (signal?.aborted) return null;
      if (res.ok) {
        const json = await res.json();
        if (!seedLang) {
          seedLang = normalizeLanguageTag(json?.seed?.lang);
          if (seedLang) currentTrack.language = seedLang;
        }
        if (json?.seed) {
          if (!initialVibeCls.confident && json.seed.vibe && ['sad', 'romantic', 'dance', 'mass', 'chill', 'devotional', 'melodic'].includes(json.seed.vibe)) {
            seedVibe = json.seed.vibe;
            currentTrack._vibeCategory = seedVibe;
          }
          if (json.seed.bpm && !currentTrack.bpm) currentTrack.bpm = json.seed.bpm;
          if (json.seed.gain !== null && json.seed.gain !== undefined && currentTrack.gain === undefined) currentTrack.gain = json.seed.gain;
          if (json.seed.loudness !== null && json.seed.loudness !== undefined && currentTrack.loudness === undefined) currentTrack.loudness = json.seed.loudness;
          if (json.seed.energy && currentTrack.energy === undefined) currentTrack.energy = json.seed.energy;
        }
        const candidateTracks = json.tracks || [];
        candidateTracks.forEach(c => pushIfValid(c, false));
      }
    } catch (e) {
      if (e?.name === 'AbortError') return null;
      console.warn('[VibeEngine] getContinuousRadioTrack fetch failed:', e);
    }

    // Step 2: Supplement with vibe-matched search if sparse
    if (collected.length < 6 && !signal?.aborted) {
      try {
        const vibeKeyword = getVibeSearchKeyword(seedVibe, seedLang);
        const composer = pickComposerOrPrimaryArtist(currentTrack.artist || '');
        const searchQueries = [];
        if (seedLang) searchQueries.push(`${seedLang} ${vibeKeyword} hits`);
        if (composer && !/unknown|various/i.test(composer)) searchQueries.push(`${composer} ${vibeKeyword}`);
        if (searchQueries.length === 0 && seedLang && currentTrack.title) searchQueries.push(`${currentTrack.title} ${vibeKeyword}`);

        for (const sq of searchQueries) {
          if (collected.length >= 12 || signal?.aborted) break;
          const sRes = await fetch(`${prefix}/api/search?q=${encodeURIComponent(sq)}&limit=12`, signal ? { signal } : undefined);
          if (sRes.ok) {
            const sJson = await sRes.json();
            const sTracks = sJson.results || sJson.songs || [];
            sTracks.forEach(c => pushIfValid(c, false));
          }
        }
      } catch (e) {
        if (e?.name === 'AbortError') return null;
      }
    }

    if (signal?.aborted) return null;

    // Step 3: Supplement from local catalog / related pool only when remote recommendations are sparse
    const pool = (seedLang && typeof window !== 'undefined' && window.AllSongPool && window.AllSongPool.length > 0)
      ? window.AllSongPool
      : [];
    if (collected.length < 6) {
      [...getAllRelatedTracks(), ...pool].forEach(c => pushIfValid(c, true));
    }

    if (collected.length > 0) {
      const recEngine = global.Recommender;
      if (recEngine && typeof recEngine.scoreCandidates === 'function' && typeof recEngine.selectWeightedTopK === 'function') {
        const ranked = recEngine.scoreCandidates(currentTrack, collected, {
          history,
          corpus: [...collected, ...pool]
        }).map(item => {
          const cand = item.track;
          const dist = calculateVibeDistance(currentTrack, cand, taste);
          let adjScore = item.score + (1 / (1 + Math.min(20, dist))) * 0.30;
          if (cand._fromLocal && collected.some(c => !c._fromLocal)) adjScore -= 0.18;
          const candArtKey = cleanArtistPrimaryKey(cand.artist || '');
          if (candArtKey && recentArtistsSet.has(candArtKey)) {
            adjScore -= 0.35;
          }
          return { track: cand, score: adjScore, distance: dist };
        }).sort((a, b) => b.score - a.score);

        const picked = recEngine.selectWeightedTopK(ranked, { topKMin: 6, topKMax: 8 });
        if (picked && picked.track) return picked.track;
      }

      const scored = collected.map((cand, idx) => {
        let dist = calculateVibeDistance(currentTrack, cand, taste);
        if (cand._fromLocal) dist += 0.45;
        else if (cand._fromYtMix && cand._fromUpstream) dist -= 0.12;
        else if (cand._fromYtMix) dist -= 0.08;
        else if (cand._fromUpstream) dist -= 0.04;
        if (typeof cand._vibeScore === 'number' && cand._vibeScore > 0) {
          dist -= Math.min(0.14, cand._vibeScore / 2600);
        }
        const candArtKey = cleanArtistPrimaryKey(cand.artist || '');
        if (candArtKey && recentArtistsSet.has(candArtKey)) {
          dist += 0.32;
        }
        if (seedArtistKey && candArtKey && candArtKey === seedArtistKey && collected.length >= 4) {
          dist += 0.10;
        }
        return { track: cand, distance: dist + (idx * 0.0001) };
      });
      scored.sort((a, b) => a.distance - b.distance);
      const topK = scored.slice(0, Math.min(scored.length, 7));
      if (topK.length > 1) {
        const minD = topK[0].distance;
        const weights = topK.map((item, i) => Math.exp(-(item.distance - minD) / 0.18) / (1 + i * 0.12));
        const totalW = weights.reduce((a, b) => a + b, 0);
        let r = Math.random() * totalW;
        for (let i = 0; i < topK.length; i++) {
          r -= weights[i];
          if (r <= 0) return topK[i].track;
        }
      }
      return scored[0].track;
    }

    // Fallback: local pool with full TF-IDF cosine + oldest-50% eviction + weighted top-K
    return getNextVibeTrack(currentTrack, pool, history, seedLang);
  }

  /**
   * Builds an instant Spotify Autoplay / Track Radio Queue seeded by a track.
   * Respects language relevance, multi-signal scoring, AbortSignal race guards, and strict podcast isolation.
   */
  async function getVibeRadioQueue(seedTrack, count = 20, history = null, options = {}) {
    if (!seedTrack || isPodcastTrack(seedTrack)) return seedTrack ? [seedTrack] : [];
    const signal = options?.signal || null;
    if (signal?.aborted) return [];
    const prefix = getVibeApiPrefix();
    const taste = getSafeUserTaste();

    const effectiveHistory = Array.isArray(history)
      ? history
      : ((typeof window !== 'undefined' && window.AudioPlayer && Array.isArray(window.AudioPlayer.history)) ? window.AudioPlayer.history : []);
    const recentHistory = effectiveHistory.slice(-30);
    const historyIds = new Set(recentHistory.map(h => typeof h === 'string' ? h : String(h?.id)).filter(Boolean));
    if (global.Recommender && typeof global.Recommender.getRecentlyPlayedIds === 'function') {
      global.Recommender.getRecentlyPlayedIds().forEach(id => historyIds.add(String(id)));
    }
    const historyTitles = new Set(recentHistory.map(h => typeof h === 'string' ? '' : (h?.title || '').toLowerCase().trim()).filter(Boolean));
    const historyCanon = new Set(recentHistory.map(h => typeof h === 'string' ? '' : normalizeCanonicalTitle(h?.title)).filter(Boolean));
    if (global.Recommender && typeof global.Recommender.getRecentMeta === 'function') {
      global.Recommender.getRecentMeta().forEach(m => {
        if (m?.canonTitle) historyCanon.add(m.canonTitle);
      });
    }
    const historyTitleList = recentHistory.map(h => (h && typeof h === 'object' ? h.title : '')).filter(Boolean);

    const queue = [seedTrack];
    const seen = new Set();
    if (seedTrack.id) seen.add(String(seedTrack.id));
    if (seedTrack.title) seen.add(seedTrack.title.toLowerCase().trim());
    const seedCanon = normalizeCanonicalTitle(seedTrack.title || '');
    if (seedCanon) seen.add('canon_' + seedCanon);

    let seedLang = detectLanguage(seedTrack);
    const initialVibeCls = classifyVibeCategory(seedTrack);
    let seedVibe = initialVibeCls.vibe;
    if (!seedTrack._vibeCategory && initialVibeCls.confident) {
      seedTrack._vibeCategory = seedVibe;
    }
    const seedYear = extractTrackYear(seedTrack);

    const rawCandidates = [];
    const rawSeenIds = new Set();
    const rawSeenCanon = new Set();

    const collectRaw = (t, fromRadio = false) => {
      if (!t || !t.title || isPodcastTrack(t)) return;
      const candStr = `${t.title} ${t.artist || ''} ${t.album || ''}`;
      if (NON_SONG_RE.test(candStr)) return;
      if (!t._fromUpstream && !isEraCompatible(seedYear, extractTrackYear(t), seedTrack, t)) return;
      const tid = String(t.id || '');
      if (tid && rawSeenIds.has(tid)) return;
      const titleKey = t.title.toLowerCase().trim();
      const canonKey = normalizeCanonicalTitle(t.title);
      if (isSameSongOrReprise(t.title, seedTrack.title)) return;
      if (tid && (seen.has(tid) || historyIds.has(tid))) return;
      if (seen.has(titleKey) || historyTitles.has(titleKey)) return;
      if (canonKey && (seen.has('canon_' + canonKey) || historyCanon.has(canonKey) || rawSeenCanon.has(canonKey))) return;
      if (historyTitleList.some(ht => isSameSongOrReprise(t.title, ht))) return;
      if (rawCandidates.some(rc => isSameSongOrReprise(t.title, rc.title))) return;

      if (taste && Array.isArray(taste.blockedArtists)) {
        const candArt = (t.artist || '').toLowerCase();
        if (taste.blockedArtists.some(ba => candArt.includes(ba.toLowerCase()))) return;
      }
      if (taste && Array.isArray(taste.blockedTracks) && tid && taste.blockedTracks.map(String).includes(tid)) return;
      if (taste && Array.isArray(taste.blockedTrackTitles) && titleKey && taste.blockedTrackTitles.includes(titleKey)) return;

      // Strong language relevance check (prevents unrelated tracks like Hindi charts infiltrating Tamil radio or vice versa)
      const tLang = detectLanguage(t);
      // Radio recommendations must stay in the seed language when known. Unknown metadata is
      // not enough to prove a match, and artist/album affinity must not override it.
      if (seedLang) {
        if (tLang !== seedLang) return;
      } else if (!fromRadio) {
        return;
      }

      if (tid) rawSeenIds.add(tid);
      if (canonKey) rawSeenCanon.add(canonKey);
      rawCandidates.push({ ...t, _fromRadio: fromRadio });
    };

    try {
      const skippedIdList = Array.isArray(taste?.skippedTracks)
        ? taste.skippedTracks.slice(-20).map(s => (typeof s === 'string' ? s : (s?.id || ''))).filter(Boolean)
        : [];
      const blockedIdList = Array.isArray(taste?.blockedTracks) ? taste.blockedTracks.map(String).filter(Boolean) : [];
      const blockedArtistList = Array.isArray(taste?.blockedArtists) ? taste.blockedArtists.map(String).filter(Boolean) : [];
      const blockedTitleList = Array.isArray(taste?.blockedTrackTitles) ? taste.blockedTrackTitles.map(String).filter(Boolean) : [];
      const seedHistoryList = (Array.isArray(history) ? history : [])
        .filter(h => h && !isPodcastTrack(h) && String(h.id || '') !== String(seedTrack.id || ''))
        .slice(-5)
        .map(h => ({ id: h.id || '', title: h.title || '', artist: h.artist || h.primaryArtist || '', lang: h.language || h.lang || '' }));
      const qParams = new URLSearchParams({
        id: seedTrack.id || '',
        title: seedTrack.title || '',
        artist: seedTrack.artist || '',
        album: seedTrack.album || '',
        year: seedYear ? String(seedYear) : '',
        genre: seedTrack.genre || '',
        bpm: seedTrack.bpm || '',
        mood: seedTrack.mood || seedTrack._vibeCategory || '',
        lang: seedTrack.language || seedLang || '',
        excludeIds: Array.from(historyIds).slice(-35).join(','),
        excludeTitles: Array.from(historyCanon).slice(-35).join(','),
        skippedIds: skippedIdList.join(','),
        blockedIds: blockedIdList.slice(-50).join(','),
        blockedArtists: blockedArtistList.slice(-30).join(','),
        blockedTracks: blockedTitleList.slice(-50).join(','),
        seedHistory: seedHistoryList.length > 0 ? JSON.stringify(seedHistoryList) : ''
      });
      const res = await fetch(`${prefix}/api/radio?${qParams.toString()}`, signal ? { signal } : undefined);
      if (signal?.aborted) return [];
      if (res.ok) {
        const json = await res.json();
        const serverSeedLang = normalizeLanguageTag(json?.seed?.lang);
        if (!seedLang && serverSeedLang) {
          seedLang = serverSeedLang;
          seedTrack.language = serverSeedLang;
        }
        if (json?.seed) {
          if (!initialVibeCls.confident && json.seed.vibe && ['sad', 'romantic', 'dance', 'mass', 'chill', 'devotional', 'melodic'].includes(json.seed.vibe)) {
            seedVibe = json.seed.vibe;
            seedTrack._vibeCategory = seedVibe;
          }
          if (json.seed.bpm && !seedTrack.bpm) seedTrack.bpm = json.seed.bpm;
          if (json.seed.gain !== null && json.seed.gain !== undefined && seedTrack.gain === undefined) seedTrack.gain = json.seed.gain;
          if (json.seed.loudness !== null && json.seed.loudness !== undefined && seedTrack.loudness === undefined) seedTrack.loudness = json.seed.loudness;
          if (json.seed.energy && seedTrack.energy === undefined) seedTrack.energy = json.seed.energy;
        }
        const tracks = json.tracks || [];
        tracks.forEach(t => collectRaw(t, true));
      }
    } catch (e) {
      if (e?.name === 'AbortError') return [];
      console.warn('[VibeEngine] getVibeRadioQueue error:', e);
    }

    if (signal?.aborted) return [];

    // Supplement with related/local pool only when upstream /api/radio returned fewer than count tracks
    if (rawCandidates.length < count) {
      const localPool = (seedLang && typeof window !== 'undefined' && window.AllSongPool && window.AllSongPool.length > 0)
        ? window.AllSongPool
        : [];
      [...getAllRelatedTracks(), ...localPool].forEach(t => collectRaw(t, false));
    }

    // Keep recommendations inside the seed's compatible mood lane.
    let vibeMatched = rawCandidates.filter(t => isVibeCompatible(seedVibe, detectVibeCategory(t), true));
    if (vibeMatched.length < 4 && (seedVibe === 'dance' || seedVibe === 'mass')) {
      vibeMatched = rawCandidates.filter(t => isVibeCompatible(seedVibe, detectVibeCategory(t), false));
    }

    // Apply the personalized recommender when available, then preserve internet and vibe ranking as a fallback.
    if (global.Recommender && typeof global.Recommender.recommendQueue === 'function' && vibeMatched.length > 0) {
      const rankedQueue = global.Recommender.recommendQueue(seedTrack, vibeMatched, Math.max(1, count - 1), {
        history: effectiveHistory,
        taste,
        targetLanguage: seedLang
      });
      if (rankedQueue.length > 0) {
        const out = [seedTrack];
        const outSeenIds = new Set(seedTrack.id ? [String(seedTrack.id)] : []);
        const outSeenCanon = new Set(seedCanon ? [seedCanon] : []);
        for (const rt of rankedQueue) {
          if (!rt || !rt.title) continue;
          const rtid = String(rt.id || '');
          const rCanon = normalizeCanonicalTitle(rt.title);
          if ((rtid && outSeenIds.has(rtid)) || (rCanon && outSeenCanon.has(rCanon))) continue;
          if (out.some(existing => isSameSongOrReprise(rt.title, existing.title))) continue;
          if (!isVibeCompatible(seedVibe, detectVibeCategory(rt), seedVibe !== 'dance' && seedVibe !== 'mass')) continue;
          if (rtid) outSeenIds.add(rtid);
          if (rCanon) outSeenCanon.add(rCanon);
          out.push(rt);
          if (out.length >= count) break;
        }
        if (out.length > 1) return out;
      }
    }

    const scored = vibeMatched.map((t, idx) => {
      let distance = calculateVibeDistance(seedTrack, t, taste);
      if (t._fromYtMix && t._fromUpstream) distance -= 0.14;
      else if (t._fromYtMix) distance -= 0.10;
      else if (t._fromUpstream) distance += idx * 0.003;
      else if (t._fromRadio) distance += 0.16 + (idx * 0.004);
      else distance += 0.55 + (idx * 0.002);
      if (typeof t._vibeScore === 'number' && t._vibeScore > 0) {
        distance -= Math.min(0.18, t._vibeScore / 2200);
      }
      return { track: t, distance };
    });
    scored.sort((a, b) => a.distance - b.distance);

    const artistCounts = new Map();
    const recentArtistRing = [];
    const seedPrimaryArt = cleanArtistPrimaryKey(seedTrack.artist || '');
    if (seedPrimaryArt) recentArtistRing.push(seedPrimaryArt);
    const albumCounts = new Map();

    const remainingPool = [...scored];
    while (remainingPool.length > 0 && queue.length < count) {
      const windowSize = Math.min(remainingPool.length, 7);
      const slice = remainingPool.slice(0, windowSize);
      const validIndices = [];
      for (let i = 0; i < slice.length; i++) {
        const t = slice[i].track;
        const tid = String(t.id || '');
        const titleKey = (t.title || '').toLowerCase().trim();
        const canonKey = normalizeCanonicalTitle(t.title || '');
        if ((tid && seen.has(tid)) || seen.has(titleKey) || (canonKey && seen.has('canon_' + canonKey))) continue;

        const artKey = cleanArtistPrimaryKey(t.artist || '');
        // Cooldown: prefer not repeating an artist within the last 2 queued tracks if other options exist
        const inCooldown = Boolean(artKey && recentArtistRing.slice(-2).includes(artKey));
        if (artKey && (artistCounts.get(artKey) || 0) >= 2) continue;

        const albKey = (t.album || '').toLowerCase().replace(/\(.*?\)/g, '').replace(/soundtrack|theme|single|ost|ep/gi, '').trim();
        if (albKey && albKey.length > 2 && !/\b(best of|hits of|top hits|romantic|melody|collection)\b/i.test(albKey)) {
          if ((albumCounts.get(albKey) || 0) >= 1) continue;
        }
        validIndices.push({ i, effDist: slice[i].distance + (inCooldown ? 0.45 : 0) });
      }

      let pickedIdx = 0;
      if (validIndices.length > 0) {
        validIndices.sort((a, b) => a.effDist - b.effDist);
        const minD = validIndices[0].effDist;
        const weights = validIndices.map((v, rIdx) => Math.exp(-(v.effDist - minD) / 0.18) / (1 + rIdx * 0.15));
        const totalW = weights.reduce((a, b) => a + b, 0);
        let r = Math.random() * totalW;
        pickedIdx = validIndices[0].i;
        for (let k = 0; k < validIndices.length; k++) {
          r -= weights[k];
          if (r <= 0) { pickedIdx = validIndices[k].i; break; }
        }
      }

      const [chosen] = remainingPool.splice(pickedIdx, 1);
      if (!chosen) continue;
      const t = chosen.track;
      const tid = String(t.id || '');
      const titleKey = (t.title || '').toLowerCase().trim();
      const canonKey = normalizeCanonicalTitle(t.title || '');
      if ((tid && seen.has(tid)) || seen.has(titleKey) || (canonKey && seen.has('canon_' + canonKey))) continue;
      const artKey = cleanArtistPrimaryKey(t.artist || '');
      if (artKey && (artistCounts.get(artKey) || 0) >= 2) continue;

      if (tid) seen.add(tid);
      seen.add(titleKey);
      if (canonKey) seen.add('canon_' + canonKey);
      if (artKey) {
        artistCounts.set(artKey, (artistCounts.get(artKey) || 0) + 1);
        recentArtistRing.push(artKey);
      }
      const albKey = (t.album || '').toLowerCase().replace(/\(.*?\)/g, '').replace(/soundtrack|theme|single|ost|ep/gi, '').trim();
      if (albKey && albKey.length > 2) albumCounts.set(albKey, (albumCounts.get(albKey) || 0) + 1);

      queue.push(t);
    }

    return queue;
  }

    /**
   * Curates a contiguous playlist queue of tracks matching the exact vibe of the source track.
   * e.g., If source is sad ("Thenpaandi Cheemayi"), builds an unbroken queue of matching sad songs!
   */
  /**
   * High-Precision Spotify & YouTube Recommendation Algorithmic Matcher
   * Fetches upstream suggestions, artist vibe streams, and ranks using multi-signal acoustic & language vectors.
   */
  async function getAlgorithmicMatchingTracks(seedTrack, count = 15, options = {}) {
    if (!seedTrack || isPodcastTrack(seedTrack) || options?.signal?.aborted) return [];
    const prefix = getVibeApiPrefix();
    const signal = options?.signal || null;
    const historyList = Array.isArray(options?.history)
      ? options.history
      : ((typeof window !== 'undefined' && Array.isArray(window.AudioPlayer?.history)) ? window.AudioPlayer.history : []);

    const candidates = [];
    const seen = new Set();
    const seenCanon = new Set();
    const historyTitles = [];
    const albumCount = new Map();
    const artistCount = new Map();

    const recordPlayed = (t) => {
      if (!t) return;
      if (t.id) seen.add(String(t.id));
      if (t.title) {
        historyTitles.push(t.title);
        seen.add((t.title + ' ' + (t.artist || '')).toLowerCase().trim());
        const c = normalizeCanonicalTitle(t.title);
        if (c) seenCanon.add(c);
      }
    };
    recordPlayed(seedTrack);
    historyList.forEach(recordPlayed);
    if (global.Recommender && typeof global.Recommender.getRecentMeta === 'function') {
      global.Recommender.getRecentMeta().forEach(m => {
        if (m?.id) seen.add(String(m.id));
        if (m?.canonTitle) seenCanon.add(m.canonTitle);
        if (m?.title) historyTitles.push(m.title);
      });
    }

    const seedVibe = detectVibeCategory(seedTrack);
    const seedLang = detectLanguage(seedTrack);
    const taste = getSafeUserTaste();

    function addCandidate(raw) {
      if (!raw || isPodcastTrack(raw)) return;
      const title = raw.title || raw.name || '';
      if (!title) return;
      if (historyTitles.some(ht => isSameSongOrReprise(title, ht))) return;
      const canon = normalizeCanonicalTitle(title);
      if (canon && seenCanon.has(canon)) return;

      const candFull = `${title} ${raw.artist || ''} ${raw.album || ''}`.toLowerCase();
      if (/karaoke|instrumental|minus\s*one|party\s*tyme|prosource|ameritz|serene\s*songs|made\s*pop|backing\s*version|tribute/i.test(candFull)) {
        return;
      }

      const rawArt = (typeof raw.artist === 'string' ? raw.artist : (raw.artists?.primary?.[0]?.name || ''));
      const rawAlb = (typeof raw.album === 'string' ? raw.album : raw.album?.name) || '';
      const candidateTrack = { ...raw, title, artist: rawArt, album: rawAlb, language: raw.language };
      const candLang = detectLanguage(candidateTrack);
      const artKey = cleanArtistPrimaryKey(rawArt);
      if (!isTrackCompatible(seedTrack, candidateTrack)) return;

      // Diversity Rule 1: Strict Album Diversity (max 1 track per movie/album across queue)
      const albKey = rawAlb.toLowerCase().replace(/\(.*?\)/g, '').replace(/soundtrack|theme|single|ost|ep/gi, '').trim();
      if (albKey && albKey.length > 2) {
        const aCnt = albumCount.get(albKey) || 0;
        if (aCnt >= 1) return;
      }

      // Diversity Rule 2: Artist Diversity (max 2 tracks per artist)
      if (artKey) {
        const artCnt = artistCount.get(artKey) || 0;
        if (artCnt >= 2) return;
      }

      const key = (title + ' ' + rawArt).toLowerCase().trim();
      if (seen.has(key)) return;
      const id = String(raw.id || ('cand_' + candidates.length + '_' + title.slice(0, 6).replace(/[^a-z0-9]/gi, '')));
      if (seen.has(id)) return;

      let artist = '';
      if (typeof raw.artist === 'string' && raw.artist) {
        artist = raw.artist;
      } else if (raw.artists?.primary && Array.isArray(raw.artists.primary)) {
        artist = raw.artists.primary.map(a => a.name).join(', ');
      } else if (Array.isArray(raw.artists)) {
        artist = raw.artists.map(a => typeof a === 'string' ? a : (a.name || '')).filter(Boolean).join(', ');
      } else {
        artist = 'Unknown Artist';
      }

      const album = (typeof raw.album === 'string' ? raw.album : raw.album?.name) || 'Studio Single';

      let artwork = raw.artwork || raw.image;
      if (Array.isArray(artwork)) {
        artwork = artwork[artwork.length - 1]?.url || artwork[0]?.url || '';
      } else if (typeof artwork === 'object' && artwork?.url) {
        artwork = artwork.url;
      }

      let streamUrl = raw.streamUrl || raw.url || '';
      if (!streamUrl && Array.isArray(raw.downloadUrl)) {
        streamUrl = raw.downloadUrl[raw.downloadUrl.length - 1]?.url || raw.downloadUrl[0]?.url || '';
      }

      const duration = parseInt(raw.duration || 0, 10) || 0;

      const cand = {
        id,
        title,
        artist,
        album,
        duration,
        artwork: artwork || 'icon-512.png',
        streamUrl,
        quality: raw.quality || 'FLAC / 320kbps Lossless',
        language: raw.language || candLang || seedLang || '',
        ...(raw.bpm !== undefined ? { bpm: raw.bpm } : {}),
        ...(raw.energy !== undefined ? { energy: raw.energy } : {}),
        ...(raw.gain !== undefined ? { gain: raw.gain } : {}),
        ...(raw.loudness !== undefined ? { loudness: raw.loudness } : {}),
        ...(raw.valence !== undefined ? { valence: raw.valence } : {}),
        ...(raw.danceability !== undefined ? { danceability: raw.danceability } : {}),
        ...(raw.acousticness !== undefined ? { acousticness: raw.acousticness } : {})
      };

      seen.add(key);
      seen.add(id);
      if (canon) seenCanon.add(canon);
      if (albKey && albKey.length > 2) albumCount.set(albKey, (albumCount.get(albKey) || 0) + 1);
      if (artKey) artistCount.set(artKey, (artistCount.get(artKey) || 0) + 1);
      candidates.push(cand);
    }

    const fetchFast = async (url, ms = 2200) => {
      if (signal?.aborted) return null;
      try {
        const ctrl = new AbortController();
        const tid = setTimeout(() => ctrl.abort(), ms);
        const onExtAbort = () => ctrl.abort();
        if (signal) signal.addEventListener('abort', onExtAbort, { once: true });
        const res = await fetch(url, { signal: ctrl.signal });
        clearTimeout(tid);
        if (signal) signal.removeEventListener('abort', onExtAbort);
        return res;
      } catch(e) {
        return null;
      }
    };

    // Step 1: Query Search API for Composer / Primary Artist vibe hits
    const primaryArt = pickComposerOrPrimaryArtist(seedTrack.artist || '');
    const vibeKeyword = getVibeSearchKeyword(seedVibe, seedLang);
    if (primaryArt && primaryArt.length > 2 && !/unknown|soundtrack|va|various/i.test(primaryArt)) {
      const q = `${primaryArt} ${vibeKeyword}`;
      const res = await fetchFast(prefix + '/api/search?q=' + encodeURIComponent(q) + '&limit=12');
      if (res && res.ok) {
        try {
          const data = await res.json();
          const list = data.results || data.songs || data.tracks || [];
          if (Array.isArray(list) && list.length > 0) {
            list.forEach(addCandidate);
          }
        } catch (e) {}
      }
    }

    // Step 2: Query companion vibe tracks in the same language (only when language is known or artist empty)
    if (candidates.length < count && !signal?.aborted) {
      try {
        const searchQ = seedLang ? `${seedLang} ${vibeKeyword} hits` : `${seedTrack.title || ''} ${vibeKeyword}`.trim();
        const res = await fetchFast(prefix + '/api/search?q=' + encodeURIComponent(searchQ) + '&limit=15');
        if (res && res.ok) {
          try {
            const data = await res.json();
            const list = data.results || data.songs || data.tracks || data.data?.results || [];
            if (Array.isArray(list)) {
              list.forEach(addCandidate);
            }
          } catch (e) {}
        }
      } catch (e) {}
    }

    if (signal?.aborted) return [];

    // Step 3: In-Memory Catalog Pool Fallback
    if (candidates.length < count) {
      const pool = (typeof window !== 'undefined' && window.AllSongPool && window.AllSongPool.length > 0)
        ? window.AllSongPool
        : [];
      const maxPoolCandidates = Math.max(count * 3, 45);
      for (const p of pool) {
        addCandidate(p);
        if (candidates.length >= maxPoolCandidates) break;
      }
    }

    // Step 4: Multi-signal ranking + anti-repeat history exclusion + artist cooldown diversification
    if (candidates.length > 0) {
      if (global.Recommender && typeof global.Recommender.recommendQueue === 'function') {
        const ranked = global.Recommender.recommendQueue(seedTrack, candidates, count, {
          history: (typeof window !== 'undefined' && window.AudioPlayer?.history) || [],
          taste,
          targetLanguage: seedLang
        });
        if (ranked && ranked.length > 0) return ranked.slice(0, count);
      }
      candidates.sort((a, b) => calculateVibeDistance(seedTrack, a, taste) - calculateVibeDistance(seedTrack, b, taste));
    }

    return candidates.slice(0, count);
  }

  async function curateMatchingVibeStream(sourceTrack, pool = [], count = 12) {
    if (!sourceTrack || isPodcastTrack(sourceTrack)) return [];
    const sourceVibe = detectVibeCategory(sourceTrack);
    const sourceLang = detectLanguage(sourceTrack);

    const candidates = Array.isArray(pool) ? [...pool] : [];
    const matched = [];
    const seen = new Set([sourceTrack.id || sourceTrack.title]);

    // 1. Gather all pool candidates matching this vibe and language
    for (const c of candidates) {
      if (!c || isPodcastTrack(c) || seen.has(c.id || c.title)) continue;
      if (isTrackCompatible(sourceTrack, c)) {
        seen.add(c.id || c.title);
        matched.push(c);
      }
    }

    matched.sort((a, b) => calculateVibeDistance(sourceTrack, a) - calculateVibeDistance(sourceTrack, b));

    if (matched.length < count && typeof fetch !== 'undefined') {
      try {
        const vibeKeyword = getVibeSearchKeyword(sourceVibe, sourceLang);
        const searchQ = sourceLang ? `${sourceLang} ${vibeKeyword} hits` : `${sourceTrack.title || ''} ${vibeKeyword}`.trim();
        const res = await fetch(`${getVibeApiPrefix()}/api/search?q=${encodeURIComponent(searchQ)}&limit=15`);
        if (res.ok) {
          const data = await res.json();
          const onlineResults = data.songs || data.results || data.tracks || [];
          for (const ot of onlineResults) {
            if (isPodcastTrack(ot)) continue;
            if (!seen.has(ot.id || ot.title)) {
              if (isTrackCompatible(sourceTrack, ot)) {
                seen.add(ot.id || ot.title);
                matched.push(ot);
                if (matched.length >= count) break;
              }
            }
          }
        }
      } catch (e) {}
    }

    return matched.slice(0, count);
  }

  const VibeEngine = {
    getAlgorithmicMatchingTracks,
    classifyVibeCategory,
    detectVibeCategory,
    isVibeCompatible,
    isTrackCompatible,
    getVibeSearchKeyword,
    pickComposerOrPrimaryArtist,
    curateMatchingVibeStream,
    getNextVibeTrack,
    resolveNextVibeTrackAsync,
    getContinuousRadioTrack,
    getVibeRadioQueue,
    calculateVibeDistance,
    extractAcoustics,
    inferAcoustics,
    detectLanguage,
    isTamilTrack,
    normalizeCanonicalTitle,
    isSameSongOrReprise,
    fetchRelatedOnlineTracks,
    expandVibePoolForTrack: fetchRelatedOnlineTracks,
    addRelatedTracks
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = VibeEngine;
  }
  global.VibeEngine = VibeEngine;
  global.getContinuousRadioTrack = getContinuousRadioTrack;
  global.getVibeRadioQueue = getVibeRadioQueue;
  global.getAlgorithmicMatchingTracks = getAlgorithmicMatchingTracks;
  global.getNextVibeTrack = getNextVibeTrack;
  global.calculateVibeDistance = calculateVibeDistance;
  global.expandVibePoolForTrack = fetchRelatedOnlineTracks;

})(typeof window !== 'undefined' ? window : globalThis);
