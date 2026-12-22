import { Capacitor } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';

// Keys that can be scoped to the current browser tab/session instead of
// persisted, when the user opts out of "remember me" on login. Native
// platforms have no meaningful "close the browser" boundary, so this only
// applies on web.
const SESSION_SCOPED_KEYS = new Set(['qm_token', 'qm_user']);
const SESSION_ID = 'qm_tab_session_id';
const REMEMBER_ME_FLAG_KEY = 'qm_remember_me_off';

/**
 * Unified storage utility that works on both web and mobile
 * Uses Capacitor Preferences on native platforms and localStorage on web
 */
class UnifiedStorage {
  constructor() {
    try {
      this.isNative = Capacitor.isNativePlatform();
    } catch (error) {
      this.isNative = false;
    }
    this.sessionOnly = null;
    this.maxLocalStorageSize = 5 * 1024 * 1024; // 5MB limit for localStorage
  }

  // Only an opaque login identifier is shared persistently. Temporary login
  // credentials are copied directly between open tabs on the same origin.
  async restoreTabSession() {
    if (this.isNative || typeof window.BroadcastChannel !== 'function') return;
    try {
      if (!this.channel) {
        this.channel = new BroadcastChannel('hdmarket-session');
        this.channel.onmessage = ({ data }) => {
          if (data?.type !== 'request' || data.id !== sessionStorage.getItem(SESSION_ID) ||
              data.id !== localStorage.getItem(SESSION_ID)) return;
          const token = sessionStorage.getItem('qm_token');
          if (token) this.channel.postMessage({ type: 'response', id: data.id, token, user: sessionStorage.getItem('qm_user') });
        };
      }
      let id = localStorage.getItem(SESSION_ID);
      const previous = sessionStorage.getItem(SESSION_ID);
      if (previous && previous !== id) {
        for (const key of [...SESSION_SCOPED_KEYS, SESSION_ID, REMEMBER_ME_FLAG_KEY]) sessionStorage.removeItem(key);
        this.sessionOnly = null;
      }
      // Adopt temporary sessions created before tab sharing was introduced.
      if (!id && sessionStorage.getItem('qm_token') && !sessionStorage.getItem(SESSION_ID) && !localStorage.getItem('qm_token')) {
        id = crypto.randomUUID();
        sessionStorage.setItem(SESSION_ID, id);
        localStorage.setItem(SESSION_ID, id);
      }
      if (!id || localStorage.getItem('qm_token') ||
          (sessionStorage.getItem(SESSION_ID) === id && sessionStorage.getItem('qm_token'))) return;
      await new Promise(resolve => {
        const finish = () => {
          clearTimeout(timer);
          this.channel.removeEventListener('message', receive);
          resolve();
        };
        const receive = ({ data }) => {
          if (data?.type !== 'response' || data.id !== id || !data.token) return;
          try {
            if (localStorage.getItem(SESSION_ID) === id) {
              sessionStorage.setItem(SESSION_ID, id);
              sessionStorage.setItem('qm_token', data.token);
              if (data.user) sessionStorage.setItem('qm_user', data.user);
            }
          } finally { finish(); }
        };
        const timer = setTimeout(finish, 1200);
        this.channel.addEventListener('message', receive);
        this.channel.postMessage({ type: 'request', id });
      });
    } catch { /* Storage can be unavailable in private browsing. */ }
  }

  _useNativeStorage() {
    return this.isNative;
  }

  _isSessionScoped(key) {
    if (this.isNative || typeof window === 'undefined' || !SESSION_SCOPED_KEYS.has(key)) {
      return false;
    }
    if (this.sessionOnly !== null) return this.sessionOnly;
    try {
      // Older sessions stored the preference globally. Only migrate tabs that
      // actually have a temporary token, never another tab's preference.
      return sessionStorage.getItem(REMEMBER_ME_FLAG_KEY) === '1' ||
        sessionStorage.getItem('qm_token') !== null;
    } catch {
      return false;
    }
  }

  /**
   * Sets whether the current auth session should be tab-scoped (sessionStorage,
   * cleared when the browser/tab closes) rather than persisted across restarts.
   * No-op on native platforms.
   */
  setRememberMe(remember) {
    if (this.isNative || typeof window === 'undefined') return;
    this.sessionOnly = !remember;
    try {
      if (remember) {
        localStorage.removeItem(SESSION_ID);
        sessionStorage.removeItem(SESSION_ID);
      } else {
        const id = crypto.randomUUID();
        sessionStorage.setItem(SESSION_ID, id);
        localStorage.setItem(SESSION_ID, id);
      }
    } catch {}
    try {
      if (remember) sessionStorage.removeItem(REMEMBER_ME_FLAG_KEY);
      else sessionStorage.setItem(REMEMBER_ME_FLAG_KEY, '1');
    } catch { /* Keep the in-memory preference if storage is blocked. */ }
    try { localStorage.removeItem(REMEMBER_ME_FLAG_KEY); } catch {}
    // Never leave the previous login in the other storage area.
    for (const key of SESSION_SCOPED_KEYS) {
      try { (remember ? sessionStorage : localStorage).removeItem(key); } catch {}
    }
  }

  /**
   * Get value from storage
   * Handles both JSON stringified values and plain strings
   * This is important for backward compatibility with values stored directly in localStorage
   */
  async get(key) {
    try {
      if (this._isSessionScoped(key)) {
        const id = sessionStorage.getItem(SESSION_ID);
        if (id && id !== localStorage.getItem(SESSION_ID)) return null;
        const rawValue = sessionStorage.getItem(key);
        if (!rawValue || rawValue === 'null') return null;
        try {
          return JSON.parse(rawValue);
        } catch {
          return rawValue;
        }
      }

      const useNative = this._useNativeStorage();
      let rawValue = null;

      if (useNative) {
        const result = await Preferences.get({ key });
        rawValue = result?.value;
      } else {
        rawValue = localStorage.getItem(key);
      }
      
      if (!rawValue || rawValue === 'null') return null;
      
      // Try to parse as JSON, but fallback to raw value if it fails
      // This handles cases where values were stored as plain strings (like JWT tokens)
      // or were double-stringified
      try {
        // First, try to parse as JSON
        const parsed = JSON.parse(rawValue);
        return parsed;
      } catch (parseError) {
        // If JSON.parse fails, the value is likely stored as a plain string
        // This can happen with legacy data or when values were stored directly
        // Return the raw value as-is (it's already a string)
        return rawValue;
      }
    } catch (error) {
      // Silently handle errors to prevent breaking the app
      // Only log in development
      if (process.env.NODE_ENV === 'development') {
        console.warn(`Storage get error for key ${key}:`, error);
      }
      return null;
    }
  }

  /**
   * Set value in storage
   */
  async set(key, value) {
    const sessionOnly = this._isSessionScoped(key);
    try {
      const serialized = JSON.stringify(value);

      if (sessionOnly) {
        sessionStorage.setItem(key, serialized);
        // Make sure no persistent copy from a prior "remembered" session lingers.
        try { localStorage.removeItem(key); } catch {}
        return true;
      }

      const useNative = this._useNativeStorage();

      if (useNative) {
        await Preferences.set({ key, value: serialized });
        return true;
      } else {
        // Check size for localStorage
        const size = new Blob([serialized]).size;
        if (size > this.maxLocalStorageSize) {
          console.warn(`Value too large for localStorage (${size} bytes). Consider using IndexedDB.`);
          return false;
        }
        localStorage.setItem(key, serialized);
        return true;
      }
    } catch (error) {
      if (sessionOnly) return false;
      if (error.name === 'QuotaExceededError') {
        console.warn('Storage quota exceeded. Cleaning up old entries...');
        await this.cleanup();
        try {
          const useNative = this._useNativeStorage();
          if (useNative) {
            await Preferences.set({ key, value: JSON.stringify(value) });
          } else {
            localStorage.setItem(key, JSON.stringify(value));
          }
          return true;
        } catch (retryError) {
          console.error('Storage set error after cleanup:', retryError);
          return false;
        }
      }
      console.error(`Storage set error for key ${key}:`, error);
      return false;
    }
  }

  /**
   * Remove value from storage
   */
  async remove(key) {
    try {
      if (SESSION_SCOPED_KEYS.has(key) && typeof window !== 'undefined' && !this.isNative) {
        try { sessionStorage.removeItem(key); } catch {}
      }
      const useNative = this._useNativeStorage();
      if (useNative) {
        await Preferences.remove({ key });
      } else {
        localStorage.removeItem(key);
      }
      return true;
    } catch (error) {
      console.error(`Storage remove error for key ${key}:`, error);
      return false;
    }
  }

  /**
   * Clear all storage
   */
  async clear() {
    try {
      const useNative = this._useNativeStorage();
      if (useNative) {
        await Preferences.clear();
      } else {
        localStorage.clear();
      }
      return true;
    } catch (error) {
      console.error('Storage clear error:', error);
      return false;
    }
  }

  /**
   * Get all keys
   */
  async keys() {
    try {
      const useNative = this._useNativeStorage();
      if (useNative) {
        const { keys } = await Preferences.keys();
        return keys;
      } else {
        return Object.keys(localStorage);
      }
    } catch (error) {
      console.error('Storage keys error:', error);
      return [];
    }
  }

  /**
   * Check if key exists
   */
  async has(key) {
    try {
      const useNative = this._useNativeStorage();
      if (useNative) {
        const { value } = await Preferences.get({ key });
        return value !== null;
      } else {
        return localStorage.getItem(key) !== null;
      }
    } catch (error) {
      return false;
    }
  }

  /**
   * Cleanup old entries (helper for quota management)
   */
  async cleanup() {
    // This will be implemented by the cache manager
    return true;
  }
}

// Export singleton instance
export const storage = new UnifiedStorage();
export default storage;
