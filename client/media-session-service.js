(function () {
    'use strict';

    const nativeCapacitor = !!(
        window.Capacitor &&
        typeof window.Capacitor.isNativePlatform === 'function' &&
        window.Capacitor.isNativePlatform()
    );
    const nativePlatform = nativeCapacitor && typeof window.Capacitor.getPlatform === 'function'
        ? window.Capacitor.getPlatform()
        : '';
    const isAndroidNative = nativeCapacitor && nativePlatform === 'android';
    const isIOSWeb = !nativeCapacitor && (/iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

    let cachedNativeSession = null;
    function resolveNativeSession() {
        if (!nativeCapacitor || !window.Capacitor) return null;
        if (cachedNativeSession) return cachedNativeSession;
        try {
            if (typeof window.Capacitor.registerPlugin === 'function') {
                cachedNativeSession = window.Capacitor.registerPlugin('MediaSession');
                if (cachedNativeSession) return cachedNativeSession;
            }
        } catch (error) {
            console.warn('[MediaSession] registerPlugin failed:', error);
        }
        if (window.Capacitor.Plugins && window.Capacitor.Plugins.MediaSession) {
            cachedNativeSession = window.Capacitor.Plugins.MediaSession;
            return cachedNativeSession;
        }
        if (typeof window.Capacitor.nativePromise === 'function' && typeof window.Capacitor.nativeCallback === 'function') {
            cachedNativeSession = {
                setMetadata: options => window.Capacitor.nativePromise('MediaSession', 'setMetadata', options),
                setPlaybackState: options => window.Capacitor.nativePromise('MediaSession', 'setPlaybackState', options),
                setPositionState: options => window.Capacitor.nativePromise('MediaSession', 'setPositionState', options),
                setActionHandler: (options, callback) => window.Capacitor.nativeCallback('MediaSession', 'setActionHandler', options, callback)
            };
            return cachedNativeSession;
        }
        return null;
    }

    const browserSession = ('mediaSession' in navigator) ? navigator.mediaSession : null;
    const handlers = new Map();
    let nativeHandlersInstalled = false;
    let nativeListenerInstalled = false;
    let browserHandlersInstalled = false;
    let currentIsPodcast = false;
    let lastNativeMetaKey = null;
    let lastNativePlaybackState = null;
    let lastNativePositionAt = 0;
    let metadataVerifyToken = 0;
    let transitionToken = 0;
    let nativeQueue = Promise.resolve();
    const lastDispatchAt = new Map();

    function enqueueNative(task) {
        nativeQueue = nativeQueue.then(task).catch(error => {
            console.warn('[MediaSession] Native queue error:', error);
            return false;
        });
        return nativeQueue;
    }

    function dispatch(action, details, source = 'unknown') {
        const now = Date.now();
        if (action === 'previoustrack' || action === 'nexttrack') {
            const previous = lastDispatchAt.get(action);
            // Suppress same-source duplicate callbacks within one event turn and cross-bridge
            // duplicates for longer, while allowing deliberate consecutive transport presses.
            if (previous && now - previous.at < (previous.source === source ? 80 : 250)) return;
        }
        lastDispatchAt.set(action, { at: now, source });
        const handler = handlers.get(action);
        if (typeof handler === 'function') {
            try { handler(details || {}, source); } catch (error) {
                console.warn('[MediaSession] Action failed:', action, error);
            }
        }
    }

    async function nativeCall(method, options, callback) {
        const session = resolveNativeSession();
        if (!session || typeof session[method] !== 'function') {
            console.warn('[MediaSession] Native plugin method unavailable:', method);
            return false;
        }
        try {
            if (method === 'setActionHandler') {
                session[method](options, callback);
            } else {
                await session[method](options);
            }
            return true;
        } catch (error) {
            console.warn('[MediaSession] Native call failed:', method, error);
            return false;
        }
    }

    function installBrowserHandlers(force = false, isPodcast = currentIsPodcast) {
        if (isAndroidNative || !browserSession) return;
        const podcastModeChanged = Boolean(isPodcast) !== Boolean(currentIsPodcast);
        currentIsPodcast = Boolean(isPodcast);
        if (browserHandlersInstalled && !force && !podcastModeChanged) return;
        browserHandlersInstalled = true;
        const actions = (!isIOSWeb && currentIsPodcast)
            ? ['play', 'pause', 'previoustrack', 'nexttrack', 'seekto', 'seekbackward', 'seekforward']
            : ['play', 'pause', 'previoustrack', 'nexttrack', 'seekto'];
        actions.forEach(action => {
            try {
                browserSession.setActionHandler(action, details => dispatch(action, details || {}, 'browser'));
            } catch (error) {}
        });
        if (isIOSWeb || !currentIsPodcast) {
            try { browserSession.setActionHandler('seekbackward', null); } catch (error) {}
            try { browserSession.setActionHandler('seekforward', null); } catch (error) {}
        }
        try { browserSession.setActionHandler('skipad', null); } catch (error) {}
        try { browserSession.setActionHandler('stop', null); } catch (error) {}
    }

    function registerNativeHandlers(force = false) {
        const session = resolveNativeSession();
        if (!session || (nativeHandlersInstalled && !force)) return;
        let registeredAny = false;
        const nativeActions = currentIsPodcast
            ? ['play', 'pause', 'previoustrack', 'nexttrack', 'seekto', 'seekbackward', 'seekforward']
            : ['play', 'pause', 'previoustrack', 'nexttrack', 'seekto'];
        nativeActions.forEach(action => {
            try {
                session.setActionHandler({ action }, (details, error) => {
                    if (error) {
                        console.warn('[MediaSession] Native action callback error:', action, error);
                        return;
                    }
                    dispatch(action, details || {}, 'native-callback');
                });
                registeredAny = true;
            } catch (error) {
                console.warn('[MediaSession] Failed to register native action:', action, error);
            }
        });
        if (!currentIsPodcast) {
            ['seekbackward', 'seekforward'].forEach(action => {
                try { session.setActionHandler({ action }, null); } catch (_) {}
            });
        }
        if (!nativeListenerInstalled && typeof session.addListener === 'function') {
            try {
                session.addListener('actionHandler', (event) => {
                    if (event && event.action) {
                        dispatch(event.action, event, 'native-listener');
                    }
                });
                nativeListenerInstalled = true;
                registeredAny = true;
            } catch (error) {
                console.warn('[MediaSession] Native addListener fallback skipped:', error);
            }
        }
        if (registeredAny) {
            nativeHandlersInstalled = true;
        }
    }

    async function resolveNativeArt(artworkUrl) {
        const fallbackArt = new URL('/icon-512.png', window.location.origin).href;
        let art = window.ArtworkResolver
            ? window.ArtworkResolver.normalizeSquareArtUrl(artworkUrl)
            : (artworkUrl || fallbackArt);
        const isLocalOrigin = (() => {
            try {
                return !art.startsWith('data:image/') && new URL(art).origin === window.location.origin;
            } catch (e) {
                return true;
            }
        })();
        if (!art.startsWith('data:image/') && isLocalOrigin) {
            try {
                art = window.ArtworkResolver?.getCachedNativeFallback?.()
                    || (window.ArtworkResolver?.getNativeFallback ? await window.ArtworkResolver.getNativeFallback() : null)
                    || '';
            } catch (error) {
                console.warn('[MediaSession] Native fallback artwork load failed:', error);
                art = '';
            }
        }
        return art;
    }

    function getArtMimeType(src) {
        const lower = String(src || '').toLowerCase();
        if (lower.startsWith('data:image/png') || lower.includes('.png')) return 'image/png';
        if (nativeCapacitor) return 'image/jpeg';
        if (lower.includes('.webp')) return 'image/webp';
        return 'image/jpeg';
    }

    window.MediaSessionService = {
        isNative: nativeCapacitor,
        isAndroidNative,
        isIOSWeb,
        getTransitionToken() {
            return transitionToken;
        },
        beginTrackTransition(isPodcast = currentIsPodcast) {
            transitionToken += 1;
            metadataVerifyToken += 1;
            lastNativePositionAt = 0;
            lastNativeMetaKey = null;
            currentIsPodcast = Boolean(isPodcast);
            if (!isAndroidNative && browserSession && typeof window.MediaMetadata === 'function') {
                // Clear stale artwork cleanly while the next track loads
                try {
                    browserSession.metadata = new MediaMetadata({
                        title: 'Loading…',
                        artist: 'Omonk Studio',
                        album: 'Omonk Music',
                        artwork: []
                    });
                } catch (_) {}
            }
            return transitionToken;
        },
        setHandlers(nextHandlers, forceNative = false, isPodcast = currentIsPodcast) {
            Object.entries(nextHandlers || {}).forEach(([action, handler]) => {
                if (typeof handler === 'function') handlers.set(action, handler);
            });
            const podcastChanged = Boolean(isPodcast) !== Boolean(currentIsPodcast);
            currentIsPodcast = Boolean(isPodcast);
            registerNativeHandlers(forceNative || podcastChanged);
            if (!isAndroidNative) installBrowserHandlers(forceNative || podcastChanged, currentIsPodcast);
        },
        activateBrowserHandlers(force = true, isPodcast = currentIsPodcast) {
            if (!isAndroidNative) installBrowserHandlers(force, isPodcast);
        },
        async setMetadata(metadata, artworkUrl, trackId) {
            const title = String(metadata?.title || '').trim() || 'Omonk';
            const artist = String(metadata?.artist || '').trim() || 'Omonk Studio';
            const album = String(metadata?.album || '').trim() || 'Omonk Music';
            const resolvedTrackId = String(trackId || metadata?.trackId || title);

            if (nativeCapacitor) {
                const token = ++metadataVerifyToken;
                await enqueueNative(async () => {
                    if (token !== metadataVerifyToken) return;
                    let art = await resolveNativeArt(artworkUrl);
                    if (token !== metadataVerifyToken) return;
                    const artType = getArtMimeType(art);
                    const nativeMetadata = {
                        title,
                        artist,
                        album,
                        artwork: art ? [{ src: art, sizes: '512x512', type: artType }] : []
                    };
                    const metaKey = `${resolvedTrackId}|${title}|${artist}|${album}|${art}`;
                    if (metaKey !== lastNativeMetaKey) {
                        const ok = await nativeCall('setMetadata', nativeMetadata);
                        if (ok) lastNativeMetaKey = metaKey;
                    }
                    if (art && !art.startsWith('data:image/') && window.ArtworkResolver?.canLoadImage) {
                        window.ArtworkResolver.canLoadImage(art).then(async loaded => {
                            if (loaded || token !== metadataVerifyToken) return;
                            try {
                                const fallbackData = window.ArtworkResolver.getCachedNativeFallback?.()
                                    || await window.ArtworkResolver.getNativeFallback?.();
                                if (!fallbackData || !fallbackData.startsWith('data:image/') || token !== metadataVerifyToken) return;
                                await enqueueNative(async () => {
                                    if (token !== metadataVerifyToken) return;
                                    const fallbackMeta = {
                                        title,
                                        artist,
                                        album,
                                        artwork: [{ src: fallbackData, sizes: '512x512', type: 'image/png' }]
                                    };
                                    const ok = await nativeCall('setMetadata', fallbackMeta);
                                    if (ok) {
                                        lastNativeMetaKey = `${resolvedTrackId}|${title}|${artist}|${album}|${fallbackData}`;
                                    }
                                });
                            } catch (err) {
                                console.warn('[MediaSession] Fallback artwork update failed:', err);
                            }
                        }).catch(() => {});
                    }
                });
            }

            if (!isAndroidNative && browserSession && typeof window.MediaMetadata === 'function') {
                try {
                    const fallbackArt = new URL('/icon-512.png', window.location.origin).href;
                    const webArt = (artworkUrl && String(artworkUrl).trim()) || fallbackArt;
                    browserSession.metadata = new MediaMetadata({
                        title,
                        artist,
                        album,
                        artwork: [{ src: webArt, sizes: '512x512', type: getArtMimeType(webArt) }]
                    });
                } catch (error) {
                    console.warn('[MediaSession] Browser metadata rejected:', error);
                }
            }
        },
        async setPlaybackState(state, force = false) {
            const playbackState = state === 'playing' ? 'playing' : 'paused';
            if (nativeCapacitor) {
                await enqueueNative(async () => {
                    if (force || playbackState !== lastNativePlaybackState) {
                        const ok = await nativeCall('setPlaybackState', { playbackState });
                        if (ok) lastNativePlaybackState = playbackState;
                    }
                });
            }
            if (!isAndroidNative && browserSession) {
                try { browserSession.playbackState = playbackState; } catch (error) {}
            }
        },
        async setPositionState(position, force = false, expectedToken = null) {
            if (expectedToken !== null && expectedToken !== transitionToken) return;
            const duration = Number(position && position.duration);
            const rawPosition = Number(position && position.position);
            const rate = Number(position && position.playbackRate);
            if (!(Number.isFinite(duration) && duration > 0)) {
                if (!isAndroidNative && browserSession && typeof browserSession.setPositionState === 'function') {
                    try { browserSession.setPositionState(); } catch (error) {}
                }
                return;
            }
            const state = {
                duration,
                position: Math.min(duration, Math.max(0, Number.isFinite(rawPosition) ? rawPosition : 0)),
                playbackRate: Number.isFinite(rate) && rate > 0 ? rate : 1
            };
            if (nativeCapacitor) {
                const now = Date.now();
                if (force || (now - lastNativePositionAt >= 2000)) {
                    lastNativePositionAt = now;
                    const tokenAtQueue = transitionToken;
                    await enqueueNative(() => {
                        if (tokenAtQueue !== transitionToken) return false;
                        return nativeCall('setPositionState', state);
                    });
                }
            }
            if (!isAndroidNative && browserSession && typeof browserSession.setPositionState === 'function') {
                try { browserSession.setPositionState(state); } catch (error) {}
            }
        }
    };
})();
