/**
 * Device-Based Profile & Local Storage Isolation Manager
 * Stores all user data, playlists, favorites, preferences, and now-playing state
 * exclusively on the end-user machine (Local Device Storage & IndexedDB).
 * Zero cloud dependency, zero external databases.
 */

class DeviceProfileManager {
    constructor() {
        this.PROFILES_KEY = 'lossless_device_profiles_v1';
        this.ACTIVE_ID_KEY = 'lossless_active_profile_id_v1';
        this.profiles = [];
        this.activeProfile = null;
        this.init();
    }

    detectDeviceName() {
        const ua = navigator.userAgent;
        if (/Macintosh|Mac OS X/.test(ua)) return 'Mac Studio / Desktop';
        if (/iPhone/.test(ua)) return 'iPhone Mobile';
        if (/iPad/.test(ua)) return 'iPad Tablet';
        if (/Android/.test(ua)) return 'Android Device';
        if (/Windows/.test(ua)) return 'Windows PC';
        if (/Linux/.test(ua)) return 'Linux Machine';
        return 'Personal Device';
    }

    init() {
        const stored = localStorage.getItem(this.PROFILES_KEY);
        if (stored) {
            try {
                this.profiles = JSON.parse(stored);
            } catch (e) {
                this.profiles = [];
            }
        }

        if (!this.profiles || this.profiles.length === 0) {
            // Seed initial primary device profile
            const defaultProf = {
                id: 'prof_local_primary',
                name: 'Personal Studio',
                device: this.detectDeviceName(),
                avatar: '💻',
                createdAt: Date.now()
            };
            this.profiles = [defaultProf];
            this.saveProfiles();
        }

        let activeId = localStorage.getItem(this.ACTIVE_ID_KEY);
        this.activeProfile = this.profiles.find(p => p.id === activeId) || this.profiles[0];
        localStorage.setItem(this.ACTIVE_ID_KEY, this.activeProfile.id);
    }

    saveProfiles() {
        localStorage.setItem(this.PROFILES_KEY, JSON.stringify(this.profiles));
    }

    getActiveProfile() {
        return this.activeProfile;
    }

    getActiveProfileId() {
        return this.activeProfile ? this.activeProfile.id : 'prof_local_primary';
    }

    getStorageKey(baseKey) {
        return `lossless_${this.getActiveProfileId()}_${baseKey}`;
    }

    getAllProfiles() {
        return this.profiles;
    }

    createProfile(name, avatar = '🎧') {
        const newProf = {
            id: 'prof_' + Math.random().toString(36).substring(2, 9),
            name: name.trim() || 'New Profile',
            device: this.detectDeviceName(),
            avatar: avatar,
            createdAt: Date.now()
        };
        this.profiles.push(newProf);
        this.saveProfiles();
        return newProf;
    }

    switchProfile(profileId) {
        const found = this.profiles.find(p => p.id === profileId);
        if (found) {
            this.activeProfile = found;
            localStorage.setItem(this.ACTIVE_ID_KEY, found.id);
            if (typeof window !== 'undefined' && window.Recommender && typeof window.Recommender.reloadForProfile === 'function') {
                window.Recommender.reloadForProfile();
            }
            return true;
        }
        return false;
    }

    deleteProfile(profileId) {
        if (this.profiles.length <= 1) return false;
        this.profiles = this.profiles.filter(p => p.id !== profileId);
        if (this.activeProfile.id === profileId) {
            this.activeProfile = this.profiles[0];
            localStorage.setItem(this.ACTIVE_ID_KEY, this.activeProfile.id);
        }
        this.saveProfiles();
        return true;
    }

    getDeviceStorageStats() {
        let totalBytes = 0;
        for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            const val = localStorage.getItem(key);
            totalBytes += (key.length + (val ? val.length : 0)) * 2;
        }
        const kb = (totalBytes / 1024).toFixed(1);
        return {
            totalEntries: localStorage.length,
            approxKB: kb,
            storageType: 'Local Machine Browser Storage (Persistent)'
        };
    }

    getUserTaste() {
        try {
            const spProfile = (typeof window !== 'undefined' && window.SpotifyEngine && typeof window.SpotifyEngine.getProfile === 'function')
                ? window.SpotifyEngine.getProfile()
                : null;
            let prefLangs = [];
            try {
                prefLangs = JSON.parse(localStorage.getItem('preferred_languages') || '[]');
            } catch (e) {}
            const artistScores = (spProfile && spProfile.artists && typeof spProfile.artists === 'object') ? spProfile.artists : {};
            const favoriteArtists = Object.entries(artistScores)
                .filter(([, score]) => Number(score) >= 15)
                .sort((a, b) => b[1] - a[1])
                .slice(0, 15)
                .map(([name]) => name);
            let blockedArtists = [];
            let blockedTracks = [];
            let blockedTrackTitles = [];
            try {
                const ba = JSON.parse(localStorage.getItem(this.getStorageKey('blocked_artists')) || '[]');
                if (Array.isArray(ba)) blockedArtists = ba;
                const bt = JSON.parse(localStorage.getItem(this.getStorageKey('blocked_tracks')) || '[]');
                if (Array.isArray(bt)) blockedTracks = bt;
                const btt = JSON.parse(localStorage.getItem(this.getStorageKey('blocked_track_titles')) || '[]');
                if (Array.isArray(btt)) blockedTrackTitles = btt;
            } catch (e) {}
            const skippedTracks = (spProfile && Array.isArray(spProfile.skippedTracks)) ? spProfile.skippedTracks : [];
            return {
                languages: (Array.isArray(prefLangs) && prefLangs.length > 0)
                    ? prefLangs
                    : ((spProfile && Array.isArray(spProfile.preferredLanguages) && spProfile.preferredLanguages.length > 0)
                        ? spProfile.preferredLanguages
                        : []),
                favoriteArtists,
                blockedArtists,
                blockedTracks,
                blockedTrackTitles,
                skippedTracks,
                acousticPreferences: (spProfile && spProfile.acousticPreferences) || null
            };
        } catch (e) {
            return {
                languages: [],
                favoriteArtists: [],
                blockedArtists: [],
                blockedTracks: [],
                blockedTrackTitles: [],
                skippedTracks: [],
                acousticPreferences: null
            };
        }
    }

    getBlockedTrackIds() {
        try {
            const bt = JSON.parse(localStorage.getItem(this.getStorageKey('blocked_tracks')) || '[]');
            return Array.isArray(bt) ? bt.map(String).filter(Boolean) : [];
        } catch (e) {
            return [];
        }
    }

    getBlockedTrackTitles() {
        try {
            const btt = JSON.parse(localStorage.getItem(this.getStorageKey('blocked_track_titles')) || '[]');
            return Array.isArray(btt) ? btt.map(String).filter(Boolean) : [];
        } catch (e) {
            return [];
        }
    }

    getBlockedArtists() {
        try {
            const ba = JSON.parse(localStorage.getItem(this.getStorageKey('blocked_artists')) || '[]');
            return Array.isArray(ba) ? ba.map(String).filter(Boolean) : [];
        } catch (e) {
            return [];
        }
    }

    blockTrack(track, options = {}) {
        if (!track) return false;
        try {
            const idsKey = this.getStorageKey('blocked_tracks');
            const titlesKey = this.getStorageKey('blocked_track_titles');
            const existingIds = this.getBlockedTrackIds();
            const existingTitles = this.getBlockedTrackTitles();
            const tid = track.id ? String(track.id) : '';
            const titleClean = String(track.title || '').trim().toLowerCase();
            if (tid && !existingIds.includes(tid)) {
                existingIds.push(tid);
                if (existingIds.length > 200) existingIds.shift();
                localStorage.setItem(idsKey, JSON.stringify(existingIds));
            }
            if (titleClean && !existingTitles.includes(titleClean)) {
                existingTitles.push(titleClean);
                if (existingTitles.length > 200) existingTitles.shift();
                localStorage.setItem(titlesKey, JSON.stringify(existingTitles));
            }
            if (options.blockArtist && track.artist) {
                this.blockArtist(track.artist);
            }
            if (typeof window !== 'undefined' && window.Recommender && typeof window.Recommender.recordFeedback === 'function') {
                window.Recommender.recordFeedback(track, { event: 'dislike' });
            }
            return true;
        } catch (e) {
            return false;
        }
    }

    blockArtist(artistName) {
        if (!artistName) return false;
        try {
            const primary = String(artistName).split(/[,&]/)[0].trim().toLowerCase();
            if (!primary) return false;
            const key = this.getStorageKey('blocked_artists');
            const list = this.getBlockedArtists();
            if (!list.includes(primary)) {
                list.push(primary);
                if (list.length > 100) list.shift();
                localStorage.setItem(key, JSON.stringify(list));
            }
            return true;
        } catch (e) {
            return false;
        }
    }
}

window.ProfileManager = new DeviceProfileManager();
