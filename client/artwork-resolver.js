(function () {
    'use strict';

    const cache = new Map();
    const MAX_ART_CACHE = 150;
    const fallback = new URL('/icon-512.png', window.location.origin).href;
    let nativeFallbackPromise;
    let nativeFallbackDataUrl = null;
    const isNativeCapacitor = !!(
        window.Capacitor &&
        typeof window.Capacitor.isNativePlatform === 'function' &&
        window.Capacitor.isNativePlatform()
    );

    function normalizeSquareArtUrl(source) {
        if (typeof source !== 'string' || !source.trim()) return fallback;
        const trimmed = source.trim();
        if (trimmed.startsWith('data:image/')) return trimmed;
        try {
            const parsed = new URL(trimmed, window.location.href);
            if (parsed.protocol === 'http:') parsed.protocol = 'https:';
            if (parsed.protocol !== 'https:') return fallback;
            return parsed.href;
        } catch (error) {
            return fallback;
        }
    }

    function loadImage(url, useCors = true) {
        return new Promise((resolve, reject) => {
            const image = new Image();
            if (useCors) image.crossOrigin = 'anonymous';
            const timer = setTimeout(() => reject(new Error('Image load timeout')), 6000);
            image.onload = () => { clearTimeout(timer); resolve(image); };
            image.onerror = (err) => { clearTimeout(timer); reject(err || new Error('Image load error')); };
            image.src = url;
        });
    }

    async function resolveForBrowser(source) {
        const url = normalizeSquareArtUrl(source);
        if (cache.has(url)) return cache.get(url);
        const task = (async () => {
            try {
                const image = await loadImage(url, true);
                const canvas = document.createElement('canvas');
                canvas.width = 512;
                canvas.height = 512;
                const context = canvas.getContext('2d');
                if (!context) throw new Error('Canvas is unavailable');
                const side = Math.min(image.naturalWidth, image.naturalHeight);
                context.drawImage(
                    image,
                    (image.naturalWidth - side) / 2,
                    (image.naturalHeight - side) / 2,
                    side,
                    side,
                    0,
                    0,
                    512,
                    512
                );
                return { src: canvas.toDataURL('image/jpeg', 0.9), sizes: '512x512', type: 'image/jpeg' };
            } catch (error) {
                // Never permanently cache transient failures/fallbacks so retries recover
                cache.delete(url);
                return { src: url !== fallback ? url : fallback, sizes: '512x512', type: url.toLowerCase().includes('.png') ? 'image/png' : 'image/jpeg', _fallback: true };
            }
        })();
        if (cache.size >= MAX_ART_CACHE) {
            const oldest = cache.keys().next().value;
            if (oldest !== undefined) cache.delete(oldest);
        }
        cache.set(url, task);
        return task;
    }

    async function getNativeFallback() {
        if (nativeFallbackDataUrl) return nativeFallbackDataUrl;
        if (!nativeFallbackPromise) {
            nativeFallbackPromise = fetch(fallback).then(response => {
                if (!response.ok) throw new Error(`Fallback artwork HTTP ${response.status}`);
                return response.blob();
            }).then(blob => new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => {
                    const dataUrl = String(reader.result || fallback);
                    if (dataUrl.startsWith('data:image/')) nativeFallbackDataUrl = dataUrl;
                    resolve(dataUrl);
                };
                reader.onerror = reject;
                reader.readAsDataURL(blob);
            })).catch(() => fallback);
        }
        return nativeFallbackPromise;
    }

    function canLoadImage(url) {
        return new Promise(resolve => {
            const image = new Image();
            const timer = setTimeout(() => resolve(false), 3500);
            image.onload = () => { clearTimeout(timer); resolve(true); };
            image.onerror = () => { clearTimeout(timer); resolve(false); };
            image.src = url;
        });
    }

    async function resolveDirect(source) {
        const url = normalizeSquareArtUrl(source);
        if (url.startsWith('data:image/')) {
            return { src: url, sizes: '512x512', type: url.startsWith('data:image/png') ? 'image/png' : 'image/jpeg' };
        }
        let isBundledLocalAsset = false;
        try {
            isBundledLocalAsset = new URL(url).origin === window.location.origin;
        } catch (e) {}
        if (isNativeCapacitor && isBundledLocalAsset) {
            const src = nativeFallbackDataUrl || await getNativeFallback();
            return { src, sizes: '512x512', type: src.startsWith('data:image/png') ? 'image/png' : 'image/jpeg' };
        }
        return { src: url, sizes: '512x512', type: url.toLowerCase().includes('.png') ? 'image/png' : 'image/jpeg' };
    }

    if (isNativeCapacitor) {
        getNativeFallback().catch(() => {});
    }

    window.ArtworkResolver = {
        resolve: resolveForBrowser,
        resolveDirect,
        normalizeSquareArtUrl,
        getNativeFallback,
        getCachedNativeFallback: () => nativeFallbackDataUrl,
        canLoadImage
    };
})();
