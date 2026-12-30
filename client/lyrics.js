/**
 * Synchronized Karaoke & Interactive Lyrics Renderer with Smart Multi-Lingual & Dual Script Engine
 * Supports Romanized/English (Tanglish/Tenglish/Hinglish) + Native Script (Tamil, Telugu, Hindi, etc.)
 * Live 120ms high-precision sync loop + auto-paced timing fallback for plain lyrics.
 */
function escapeHtml(str) {
    if (!str) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function getLyricsApiPrefix() {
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
    const isCatalyst =
        window.location.hostname.includes('catalystserverless') ||
        window.location.hostname.includes('zohocatalyst') ||
        window.location.pathname.startsWith('/app');
    return isCatalyst ? '/server/music_api' : '';
}

class LyricsManager {
    constructor() {
        this.currentLyrics = [];
        this.plainLyrics = "";
        this.activeLineIndex = -1;
        this.container = null;
        this.isAutoScrollEnabled = true;
        this.isAutoSynced = false;
        this.currentTrack = null;

        this.hasDual = false;
        this.activeScript = "english";
        this.englishLyrics = [];
        this.englishPlain = "";
        this.englishAutoSynced = false;
        this.nativeLyrics = [];
        this.nativePlain = "";
        this.nativeAutoSynced = false;
        this.nativeLabel = "🌐 Native";

        this._liveSyncTimer = null;
        this.initLrclibUI();
    }

    bindContainer(element) {
        this.container = element;
    }

    getCurrentPlaybackTime() {
        if (typeof window === 'undefined') return 0;
        const ap = window.AudioPlayer;
        if (!ap) return 0;
        if (ap.audio && Number.isFinite(ap.audio.currentTime)) {
            return Math.max(0, ap.audio.currentTime);
        }
        return 0;
    }

    getCurrentTrackDuration() {
        if (typeof window !== 'undefined' && window.AudioPlayer?.audio) {
            const d = window.AudioPlayer.audio.duration;
            if (Number.isFinite(d) && d > 10) return d;
        }
        const td = Number(this.currentTrack?.duration || 0);
        return (Number.isFinite(td) && td > 10) ? td : 210;
    }

    startLiveSyncLoop() {
        if (typeof window === 'undefined') return;
        if (this._liveSyncTimer) return;
        this._liveSyncTimer = setInterval(() => {
            const ap = window.AudioPlayer;
            if (!ap || !ap.audio || ap.audio.paused) {
                this.stopLiveSyncLoop();
                return;
            }
            if (!this.currentLyrics || this.currentLyrics.length === 0) return;
            this.updateTime(ap.audio.currentTime || 0);
        }, 120);
    }

    stopLiveSyncLoop() {
        if (this._liveSyncTimer) {
            clearInterval(this._liveSyncTimer);
            this._liveSyncTimer = null;
        }
    }

    initLrclibUI() {
        if (typeof document === 'undefined') return;

        const openBtn = document.getElementById('openLrclibSearchBtn');
        const closeBtn = document.getElementById('closeLrclibSearchBtn');
        const execBtn = document.getElementById('execLrclibSearchBtn');
        const searchInput = document.getElementById('lrclibSearchInput');
        const searchSection = document.getElementById('lrclibSearchSection');

        const engBtn = document.getElementById('lyricsScriptEnglishBtn');
        const natBtn = document.getElementById('lyricsScriptNativeBtn');

        engBtn?.addEventListener('click', () => {
            if (this.activeScript === 'english') return;
            this.switchScript('english');
        });

        natBtn?.addEventListener('click', () => {
            if (this.activeScript === 'native') return;
            this.switchScript('native');
        });

        openBtn?.addEventListener('click', () => {
            if (!searchSection) return;
            const isVisible = searchSection.style.display !== 'none';
            searchSection.style.display = isVisible ? 'none' : 'block';
            if (!isVisible && this.currentTrack && searchInput) {
                searchInput.value = `${this.currentTrack.title} ${this.currentTrack.artist || ''}`.trim();
                searchInput.focus();
            }
        });

        closeBtn?.addEventListener('click', () => {
            if (searchSection) searchSection.style.display = 'none';
        });

        execBtn?.addEventListener('click', () => {
            const q = searchInput?.value.trim();
            if (q) this.executeLrclibSearch(q);
        });

        searchInput?.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                const q = searchInput.value.trim();
                if (q) this.executeLrclibSearch(q);
            }
        });
    }

    switchScript(targetScript) {
        this.activeScript = targetScript;
        const engBtn = document.getElementById('lyricsScriptEnglishBtn');
        const natBtn = document.getElementById('lyricsScriptNativeBtn');

        if (engBtn) engBtn.classList.toggle('active', targetScript === 'english');
        if (natBtn) natBtn.classList.toggle('active', targetScript === 'native');

        if (targetScript === 'english') {
            this.currentLyrics = this.englishLyrics;
            this.plainLyrics = this.englishPlain;
            this.isAutoSynced = this.englishAutoSynced;
        } else {
            this.currentLyrics = this.nativeLyrics;
            this.plainLyrics = this.nativePlain;
            this.isAutoSynced = this.nativeAutoSynced;
        }

        this.activeLineIndex = -1;
        this.render();
        this.syncQualityBadge();
        this.updateTime(this.getCurrentPlaybackTime(), true);
        if (typeof window !== 'undefined' && window.Miniplayer?.isOpen) {
            window.Miniplayer.refreshLyrics?.(window.Miniplayer.getActiveScope?.());
        }

        if (typeof window !== 'undefined' && window.showToast) {
            const label = targetScript === 'english' ? '🔤 English / Romanized' : this.nativeLabel;
            window.showToast(`Switched lyrics to ${label}`, '🔤');
        }
    }

    cleanLyricsText(str) {
        if (!str || typeof str !== 'string') return '';
        const map = { '&quot;': '"', '&apos;': "'", '&amp;': '&', '&lt;': '<', '&gt;': '>', '&nbsp;': ' ' };
        return str
            .replace(/&(quot|apos|amp|lt|gt|nbsp|#0*39|#\d+|#x[0-9a-f]+);/gi, (m, code) => {
                const l = m.toLowerCase();
                if (map[l]) return map[l];
                if (/^&#0*39;$/i.test(l)) return "'";
                if (l.startsWith('&#x')) {
                    const hex = parseInt(code.slice(2), 16);
                    return Number.isFinite(hex) && hex > 0 && hex <= 0x10ffff ? String.fromCodePoint(hex) : m;
                }
                if (l.startsWith('&#')) {
                    const dec = parseInt(code.slice(1), 10);
                    return Number.isFinite(dec) && dec > 0 && dec <= 0x10ffff ? String.fromCodePoint(dec) : m;
                }
                return m;
            })
            .replace(/@@+/g, ' ')
            .replace(/\s{2,}/g, ' ')
            .trim();
    }

    /**
     * Parses LRC timestamps robustly:
     * - Supports CRLF & LF newlines
     * - Supports 1..3 digit minutes `[1:05.20]` & `.` or `:` ms delimiters `[00:15:300]`
     * - Supports multiple timestamps per line `[00:12.00][01:30.00]Chorus`
     * - Supports `[offset:±ms]` header tag
     */
    parseLRC(lrcString) {
        if (!lrcString || typeof lrcString !== 'string') return [];
        const lines = lrcString.split(/\r?\n/);
        const parsed = [];
        const globalTimeRegex = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
        const offsetRegex = /^\[offset:\s*([+-]?\d+)\s*\]$/i;
        let offsetSec = 0;

        for (const rawLine of lines) {
            const trimmed = rawLine.trim();
            if (!trimmed) continue;

            const offMatch = trimmed.match(offsetRegex);
            if (offMatch) {
                offsetSec = (parseInt(offMatch[1], 10) || 0) / 1000;
                continue;
            }

            const timestamps = [];
            let m;
            globalTimeRegex.lastIndex = 0;
            while ((m = globalTimeRegex.exec(trimmed)) !== null) {
                const min = parseInt(m[1], 10);
                const sec = parseInt(m[2], 10);
                const msRaw = m[3] ? m[3].padEnd(3, '0').slice(0, 3) : '000';
                const ms = parseInt(msRaw, 10) || 0;
                timestamps.push(Math.max(0, (min * 60 + sec + ms / 1000) - offsetSec));
            }

            if (timestamps.length > 0) {
                const text = this.cleanLyricsText(trimmed.replace(globalTimeRegex, '').trim());
                if (text) {
                    for (const t of timestamps) {
                        parsed.push({ time: t, text });
                    }
                }
            }
        }
        return parsed.sort((a, b) => a.time - b.time);
    }

    /**
     * Converts plain text lyrics into auto-paced live timed lines across track duration
     * so tracks without LRC timestamps still play & highlight live line-by-line.
     */
    generateTimedLinesFromPlain(plainText, durationSec = 0) {
        if (!plainText || typeof plainText !== 'string') return [];
        const rawLines = plainText
            .split(/\r?\n/)
            .map(l => this.cleanLyricsText(l))
            .filter(l => l && !/^\[.*\]$/.test(l));

        if (rawLines.length === 0) return [];

        const totalDur = (Number.isFinite(Number(durationSec)) && Number(durationSec) > 15)
            ? Number(durationSec)
            : this.getCurrentTrackDuration();

        const introOffset = Math.min(14, Math.max(4, totalDur * 0.05));
        const outroMargin = Math.min(16, Math.max(5, totalDur * 0.06));
        const activeSpan = Math.max(12, totalDur - introOffset - outroMargin);

        const weights = rawLines.map(line => Math.max(6, Math.min(80, line.length)) + 10);
        const totalWeight = weights.reduce((a, b) => a + b, 0) || rawLines.length;

        let cursor = introOffset;
        const timed = [];
        for (let i = 0; i < rawLines.length; i++) {
            timed.push({
                time: Number(cursor.toFixed(2)),
                text: rawLines[i],
                autoSynced: true
            });
            cursor += (weights[i] / totalWeight) * activeSpan;
        }
        return timed;
    }

    buildTimedArray(syncedLrc, plainText, durationSec) {
        const parsed = this.parseLRC(syncedLrc);
        if (parsed.length > 0) {
            return { lines: parsed, autoSynced: false };
        }
        const autoTimed = this.generateTimedLinesFromPlain(plainText, durationSec);
        return { lines: autoTimed, autoSynced: autoTimed.length > 0 };
    }

    syncQualityBadge() {
        if (typeof document === 'undefined') return;
        const badge = document.getElementById('lyricsQualityBadge');
        if (!badge) return;
        if (this.currentLyrics && this.currentLyrics.length > 0) {
            badge.textContent = this.isAutoSynced ? 'Auto-Synced Live' : 'LRCLIB Synced';
        } else if (this.plainLyrics) {
            badge.textContent = 'Plain Lyrics';
        } else {
            badge.textContent = 'No Lyrics';
        }
    }

    async loadLyricsForTrack(track) {
        if (!track) return;
        const reqToken = (this._lyricsRequestToken = (this._lyricsRequestToken || 0) + 1);
        if (this._lyricsAbortController) {
            try { this._lyricsAbortController.abort(); } catch (e) {}
        }
        const abortCtrl = new AbortController();
        this._lyricsAbortController = abortCtrl;
        const signal = abortCtrl.signal;

        this.currentTrack = track;
        this.currentLyrics = [];
        this.plainLyrics = "";
        this.activeLineIndex = -1;
        this.isAutoSynced = false;
        this.hasDual = false;
        this.englishLyrics = [];
        this.englishPlain = "";
        this.englishAutoSynced = false;
        this.nativeLyrics = [];
        this.nativePlain = "";
        this.nativeAutoSynced = false;
        this.renderLoading();

        const toggleWrap = typeof document !== 'undefined' ? document.getElementById('lyricsScriptToggleWrap') : null;
        if (toggleWrap) toggleWrap.style.display = 'none';

        const cacheKey = `lyrics_cache_${track.id}`;
        try {
            const cached = localStorage.getItem(cacheKey);
            if (cached) {
                const data = JSON.parse(cached);
                if (signal.aborted || reqToken !== this._lyricsRequestToken) return;
                this.applyFetchedData(data);
                return;
            }
        } catch (e) {}

        const prefix = getLyricsApiPrefix();
        let fetchedData = null;
        try {
            const langParam = encodeURIComponent(track.language || 'tamil');
            const durParam = Math.round(Number(track.duration) || 0);
            const res = await fetch(`${prefix}/api/lyrics?title=${encodeURIComponent(this.cleanLyricsText(track.title))}&artist=${encodeURIComponent(this.cleanLyricsText(track.artist || ''))}&duration=${durParam}&language=${langParam}`, { signal });
            if (signal.aborted || reqToken !== this._lyricsRequestToken) return;
            if (res.ok) {
                fetchedData = await res.json();
            }
        } catch (err) {
            if (err && err.name === 'AbortError') return;
        }

        if (signal.aborted || reqToken !== this._lyricsRequestToken) return;
        if (fetchedData && (fetchedData.syncedLyrics || fetchedData.plainLyrics || fetchedData.hasDual)) {
            this.applyFetchedData(fetchedData);
            try {
                localStorage.setItem(cacheKey, JSON.stringify(fetchedData));
            } catch (e) {}
            return;
        }

        // Duration-matched auto-apply fallback
        try {
            const cleanTitle = this.cleanLyricsText(track.title || '').replace(/\(.*?\)|\[.*?\]/g, '').trim();
            const durParam = Math.round(Number(track.duration) || 0);
            const searchQueries = [
                `${cleanTitle} ${this.cleanLyricsText(track.artist || '').split(/[,&]/)[0]}`.trim(),
                cleanTitle,
                cleanTitle.replace(/aa/g, 'a').replace(/ee/g, 'i')
            ];

            for (const sq of searchQueries) {
                if (signal.aborted || reqToken !== this._lyricsRequestToken) return;
                const sRes = await fetch(`${prefix}/api/lyrics/search?q=${encodeURIComponent(sq)}&language=${encodeURIComponent(track.language || 'tamil')}&duration=${durParam}`, { signal });
                if (signal.aborted || reqToken !== this._lyricsRequestToken) return;
                if (!sRes.ok) continue;
                const sData = await sRes.json();
                if (signal.aborted || reqToken !== this._lyricsRequestToken) return;
                const candidates = (sData.results || []).filter(c => !c.scriptLabel?.startsWith('⚠️'));
                if (candidates.length > 0) {
                    const chosen = candidates.find(c => (c.syncedLyrics || c.hasSynced) && (durParam === 0 || Math.abs((c.duration || 0) - durParam) <= 10))
                        || candidates.find(c => c.syncedLyrics || c.hasSynced)
                        || candidates[0];
                    if (chosen && (chosen.syncedLyrics || chosen.plainLyrics)) {
                        this.applyLrclibLyrics(chosen);
                        return;
                    }
                }
            }
        } catch (e) {
            if (e && e.name === 'AbortError') return;
        }

        if (signal.aborted || reqToken !== this._lyricsRequestToken) return;
        this.renderError("No lyrics found for this song.");
    }

    applyFetchedData(data) {
        if (!data || (!data.syncedLyrics && !data.plainLyrics && !data.hasDual)) {
            this.renderError("No lyrics found for this song.");
            return;
        }

        const dur = this.getCurrentTrackDuration();
        const doc = typeof document !== 'undefined' ? document : null;
        const toggleWrap = doc ? doc.getElementById('lyricsScriptToggleWrap') : null;
        const engBtn = doc ? doc.getElementById('lyricsScriptEnglishBtn') : null;
        const natBtn = doc ? doc.getElementById('lyricsScriptNativeBtn') : null;

        if (data.hasDual) {
            this.hasDual = true;
            const engBuilt = data.english ? this.buildTimedArray(data.english.syncedLyrics, data.english.plainLyrics, dur) : { lines: [], autoSynced: false };
            this.englishLyrics = engBuilt.lines;
            this.englishAutoSynced = engBuilt.autoSynced;
            this.englishPlain = data.english?.plainLyrics || "";

            const natBuilt = data.native ? this.buildTimedArray(data.native.syncedLyrics, data.native.plainLyrics, dur) : { lines: [], autoSynced: false };
            this.nativeLyrics = natBuilt.lines;
            this.nativeAutoSynced = natBuilt.autoSynced;
            this.nativePlain = data.native?.plainLyrics || "";
            this.nativeLabel = data.native?.scriptLabel || data.nativeLabel || "🌐 Native";

            if (toggleWrap) toggleWrap.style.display = 'inline-flex';
            if (natBtn) {
                natBtn.textContent = this.nativeLabel.replace(/\s*\((Tamil|Telugu|Kannada|Malayalam|Hindi)\)/gi, '');
            }

            const defaultScript = data.defaultScript || 'english';
            this.activeScript = defaultScript;
            if (engBtn) engBtn.classList.toggle('active', defaultScript === 'english');
            if (natBtn) natBtn.classList.toggle('active', defaultScript === 'native');

            if (defaultScript === 'english') {
                this.currentLyrics = this.englishLyrics;
                this.plainLyrics = this.englishPlain;
                this.isAutoSynced = this.englishAutoSynced;
            } else {
                this.currentLyrics = this.nativeLyrics;
                this.plainLyrics = this.nativePlain;
                this.isAutoSynced = this.nativeAutoSynced;
            }
        } else {
            this.hasDual = false;
            this.activeLineIndex = -1;
            if (toggleWrap) toggleWrap.style.display = 'none';
            this.plainLyrics = data.plainLyrics || "";
            const built = this.buildTimedArray(data.syncedLyrics, data.plainLyrics, dur);
            this.currentLyrics = built.lines;
            this.isAutoSynced = built.autoSynced;
        }

        this.activeLineIndex = -1;
        this.render();
        this.syncQualityBadge();
        this.updateTime(this.getCurrentPlaybackTime(), true);

        if (typeof window !== 'undefined') {
            if (window.AudioPlayer?.audio && !window.AudioPlayer.audio.paused) {
                this.startLiveSyncLoop();
            }
            if (window.Miniplayer?.isOpen) {
                window.Miniplayer.refreshLyrics?.(window.Miniplayer.getActiveScope?.());
            }
        }
    }

    async executeLrclibSearch(query) {
        const resultsEl = document.getElementById('lrclibSearchResults');
        if (!resultsEl) return;

        if (this._searchAbortController) {
            try { this._searchAbortController.abort(); } catch (e) {}
        }
        const abortCtrl = new AbortController();
        this._searchAbortController = abortCtrl;
        const searchToken = (this._lrclibSearchToken = (this._lrclibSearchToken || 0) + 1);

        resultsEl.style.display = 'block';
        resultsEl.innerHTML = '<div style="text-align: center; padding: 12px; color: var(--text-muted); font-size: 13px;"><div class="pulse-loader" style="margin-bottom:6px;"></div>Searching https://lrclib.net/...</div>';

        try {
            const prefix = getLyricsApiPrefix();
            const lang = encodeURIComponent(this.currentTrack?.language || '');
            const dur = Math.round(Number(this.currentTrack?.duration) || 0);
            const res = await fetch(`${prefix}/api/lyrics/search?q=${encodeURIComponent(query)}&language=${lang}&duration=${dur}`, { signal: abortCtrl.signal });
            if (abortCtrl.signal.aborted || searchToken !== this._lrclibSearchToken) return;
            const data = await res.json();
            if (abortCtrl.signal.aborted || searchToken !== this._lrclibSearchToken) return;
            const list = data.results || [];

            if (list.length === 0) {
                resultsEl.innerHTML = '<div style="text-align: center; padding: 12px; color: var(--text-muted); font-size: 13px;">No matching lyrics found on LRCLIB. Try another search term.</div>';
                return;
            }

            let html = '';
            list.forEach((item, idx) => {
                const syncedBadge = item.hasSynced
                    ? '<span class="lrclib-tag synced">⏱️ Synced LRC</span>'
                    : '<span class="lrclib-tag plain">📄 Auto-Sync Live</span>';

                const isDub = item.scriptLabel && item.scriptLabel.startsWith('⚠️');
                const scriptBadge = `<span class="lrclib-tag ${isDub ? 'dub-warn' : 'script-tag'}">${escapeHtml(item.scriptLabel || 'Text')}</span>`;

                html += `
                    <div class="lrclib-item" data-lrclib-idx="${idx}">
                        <div style="flex: 1; min-width: 0; padding-right: 12px;">
                            <div style="font-weight: 600; font-size: 13px; color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">
                                ${escapeHtml(item.trackName)}
                            </div>
                            <div style="font-size: 12px; color: var(--text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">
                                ${escapeHtml(item.artistName)} ${item.albumName ? '• ' + escapeHtml(item.albumName) : ''}
                            </div>
                        </div>
                        <div style="display: flex; align-items: center; gap: 8px;">
                            ${scriptBadge}
                            ${syncedBadge}
                            <button class="btn-chip primary apply-lrclib-btn" data-lrclib-idx="${idx}" style="font-size: 11px; padding: 4px 10px;">Apply</button>
                        </div>
                    </div>
                `;
            });

            resultsEl.innerHTML = html;

            resultsEl.querySelectorAll('.apply-lrclib-btn').forEach(btn => {
                btn.addEventListener('click', () => {
                    const idx = parseInt(btn.getAttribute('data-lrclib-idx'), 10);
                    const chosen = list[idx];
                    if (chosen) this.applyLrclibLyrics(chosen);
                });
            });
        } catch (e) {
            resultsEl.innerHTML = '<div style="text-align: center; padding: 12px; color: #ef4444; font-size: 13px;">Error contacting LRCLIB service. Please retry.</div>';
        }
    }

    applyLrclibLyrics(item) {
        const dur = this.getCurrentTrackDuration();
        const built = this.buildTimedArray(item.syncedLyrics, item.plainLyrics, dur);
        this.currentLyrics = built.lines;
        this.isAutoSynced = built.autoSynced;
        this.plainLyrics = item.plainLyrics || "";
        this.hasDual = false;
        this.activeLineIndex = -1;

        if (this.currentTrack) {
            try {
                localStorage.setItem(`lyrics_cache_${this.currentTrack.id}`, JSON.stringify({
                    syncedLyrics: item.syncedLyrics || "",
                    plainLyrics: item.plainLyrics || "",
                    hasDual: false
                }));
            } catch (e) {}
        }

        const toggleWrap = typeof document !== 'undefined' ? document.getElementById('lyricsScriptToggleWrap') : null;
        if (toggleWrap) toggleWrap.style.display = 'none';

        const searchSection = typeof document !== 'undefined' ? document.getElementById('lrclibSearchSection') : null;
        if (searchSection) searchSection.style.display = 'none';

        this.render();
        this.syncQualityBadge();
        this.updateTime(this.getCurrentPlaybackTime(), true);

        if (typeof window !== 'undefined') {
            if (window.AudioPlayer?.audio && !window.AudioPlayer.audio.paused) {
                this.startLiveSyncLoop();
            }
            if (window.Miniplayer?.isOpen) {
                window.Miniplayer.refreshLyrics?.(window.Miniplayer.getActiveScope?.());
            }
            if (window.showToast) {
                window.showToast(`✨ Applied lyrics: ${item.scriptLabel || 'LRCLIB'}`, '🎤');
            }
        }
    }

    updateTime(currentTime, forceDomSync = false) {
        if (!this.currentLyrics || this.currentLyrics.length === 0) return;
        const t = Number.isFinite(Number(currentTime)) ? Number(currentTime) : 0;

        let activeIdx = -1;
        for (let i = 0; i < this.currentLyrics.length; i++) {
            if (t >= this.currentLyrics[i].time) {
                activeIdx = i;
            } else {
                break;
            }
        }

        if (activeIdx !== this.activeLineIndex || forceDomSync) {
            this.activeLineIndex = activeIdx;
            this.updateActiveLineDOM(forceDomSync);
        }
    }

    renderLoading() {
        this.syncQualityBadge();
        if (this.container) {
            this.container.innerHTML = `
                <div class="lyrics-placeholder">
                    <div class="pulse-loader"></div>
                    <p>Matching synchronized lyrics and song language...</p>
                </div>
            `;
        }
        const sideSnippet = typeof document !== 'undefined' ? document.getElementById('sideLyricsSnippet') : null;
        if (sideSnippet) {
            sideSnippet._lastLyricsHtml = '';
            sideSnippet.innerHTML = '<span style="opacity: 0.65;">Loading live synchronized lyrics...</span>';
        }
    }

    renderError(msg) {
        this.syncQualityBadge();
        if (this.container) {
            this.container.innerHTML = `
                <div class="lyrics-placeholder" style="text-align: center; padding: 30px 20px;">
                    <div style="font-size: 32px; margin-bottom: 8px;">🎤</div>
                    <p class="text-zinc-400" style="margin-bottom: 14px;">${escapeHtml(msg)}</p>
                    <button class="btn-chip primary" id="triggerLrclibEmptyBtn" style="padding: 8px 16px; font-size: 13px;">
                        🌐 Search https://lrclib.net/ for Lyrics
                    </button>
                </div>
            `;
            const btn = document.getElementById('triggerLrclibEmptyBtn');
            btn?.addEventListener('click', () => {
                const searchSection = document.getElementById('lrclibSearchSection');
                const searchInput = document.getElementById('lrclibSearchInput');
                if (searchSection) searchSection.style.display = 'block';
                if (searchInput && this.currentTrack) {
                    searchInput.value = `${this.currentTrack.title} ${this.currentTrack.artist || ''}`.trim();
                    searchInput.focus();
                    this.executeLrclibSearch(searchInput.value);
                }
            });
        }
        const sideSnippet = typeof document !== 'undefined' ? document.getElementById('sideLyricsSnippet') : null;
        if (sideSnippet) {
            const fallbackHtml = '<span class="lyrics-l1" style="opacity: 0.72;">Sing along with real-time synchronized karaoke lyrics.</span>';
            sideSnippet._lastLyricsHtml = fallbackHtml;
            sideSnippet.innerHTML = fallbackHtml;
        }
    }

    render() {
        if (!this.container) return;

        if (this.currentLyrics.length > 0) {
            let html = '';
            if (this.isAutoSynced) {
                html += '<div class="lyrics-autosync-note" style="font-size: 11.5px; color: rgba(255,255,255,0.55); padding: 4px 8px 8px; letter-spacing: 0.2px;">⚡ Auto-timed live cadence (tap any line to jump)</div>';
            }
            html += '<div class="synced-lyrics-list">';
            this.currentLyrics.forEach((item, index) => {
                html += `
                    <div class="lyric-line ${index === this.activeLineIndex ? 'active' : ''}" data-index="${index}" data-time="${item.time}">
                        <span class="lyric-text">${escapeHtml(item.text)}</span>
                    </div>
                `;
            });
            html += '</div>';
            this.container.innerHTML = html;

            const lines = this.container.querySelectorAll('.lyric-line');
            lines.forEach(el => {
                el.addEventListener('click', () => {
                    const time = parseFloat(el.getAttribute('data-time'));
                    if (Number.isFinite(time) && window.AudioPlayer) {
                        window.AudioPlayer.seek(time);
                        this.updateTime(time, true);
                    }
                });
            });
        } else if (this.plainLyrics) {
            this.container.innerHTML = `
                <div class="plain-lyrics-view">
                    <pre>${escapeHtml(this.plainLyrics)}</pre>
                </div>
            `;
        } else {
            this.renderError("No lyrics found for this song.");
        }
    }

    syncToSidePanel() {
        if (typeof document === 'undefined') return;
        const sidePanel = document.getElementById('sidePanel');
        const isSidePanelVisible = Boolean(sidePanel && !sidePanel.classList.contains('collapsed'));
        const sideSnippet = isSidePanelVisible ? document.getElementById('sideLyricsSnippet') : null;
        if (!sideSnippet || !this.currentLyrics || this.currentLyrics.length === 0) return;

        const idx = this.activeLineIndex >= 0 ? this.activeLineIndex : 0;
        const currentLine = this.currentLyrics[idx];
        const nextLine = this.currentLyrics[idx + 1];
        if (currentLine) {
            const l1 = escapeHtml(currentLine.text);
            const l2 = nextLine ? escapeHtml(nextLine.text) : '';
            const nextHtml = `<span style="color: #fff; font-weight: 800;">${l1}</span>${l2 ? `<br><span style="opacity: 0.65; font-size: 14.5px; font-weight: 500;">${l2}</span>` : ''}`;
            if (sideSnippet._lastLyricsHtml !== nextHtml) {
                sideSnippet._lastLyricsHtml = nextHtml;
                sideSnippet.innerHTML = nextHtml;
            }
        }
    }

    updateActiveLineDOM(forceInstantScroll = false) {
        const lyricsModal = typeof document !== 'undefined' ? document.getElementById('lyricsModal') : null;
        const isLyricsModalOpen = Boolean(lyricsModal && lyricsModal.classList.contains('active'));

        if (this.container) {
            const lines = this.container.querySelectorAll('.lyric-line');
            let activeEl = null;
            lines.forEach((el, idx) => {
                const isActive = idx === this.activeLineIndex;
                if (el.classList.contains('active') !== isActive) {
                    el.classList.toggle('active', isActive);
                }
                if (isActive) activeEl = el;
            });

            if (activeEl && this.isAutoScrollEnabled && isLyricsModalOpen && this.container.clientHeight > 0) {
                const cRect = this.container.getBoundingClientRect();
                const eRect = activeEl.getBoundingClientRect();
                const targetTop = Math.max(
                    0,
                    this.container.scrollTop + (eRect.top - cRect.top) - (this.container.clientHeight / 2) + (eRect.height / 2)
                );
                if (typeof this.container.scrollTo === 'function') {
                    this.container.scrollTo({ top: targetTop, behavior: forceInstantScroll ? 'auto' : 'smooth' });
                } else {
                    this.container.scrollTop = targetTop;
                }
            }
        }

        this.syncToSidePanel();

        if (typeof window !== 'undefined' && window.Miniplayer?.isOpen) {
            window.Miniplayer.syncActiveLyricLine?.(this.activeLineIndex);
        }
    }
}

const _lyricsManager = new LyricsManager();
if (typeof module !== 'undefined' && module.exports) {
    module.exports = { LyricsManager, lyricsManager: _lyricsManager };
}
if (typeof window !== 'undefined') {
    window.Lyrics = _lyricsManager;
} else if (typeof globalThis !== 'undefined') {
    globalThis.Lyrics = _lyricsManager;
}
