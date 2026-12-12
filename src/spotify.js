// Spotify Music Room & Personal-Tier Web API Client (OAuth 2.0 PKCE)
// Conforms strictly to Spotify Personal OpenAPI spec (open-api-schema-personal.yaml):
// - Uses ONLY /v1/me/player/currently-playing with minimal scope `user-read-currently-playing`
// - Handles 200, 204, 401 (refresh + re-auth), 403 (clear cause), and 429 (QUOTA_EXCEEDED stop vs Retry-After)
// - Quota-friendly polling (pauses when tab is hidden, caches last state)
import { db } from './firebase.js';
import { doc, onSnapshot, setDoc, serverTimestamp } from 'firebase/firestore';
import { getCurrentUser } from './auth.js';

// Minimal scope required by GET /v1/me/player/currently-playing
const SPOTIFY_SCOPES = 'user-read-currently-playing';
const TOKEN_STORAGE_KEY = 'adam_lina_spotify_token';
const VERIFIER_STORAGE_KEY = 'adam_lina_spotify_pkce_verifier';
const CLIENT_ID_STORAGE_KEY = 'adam_lina_spotify_client_id';
const POLL_INTERVAL_MS = 25000;
const MAX_RATE_LIMIT_RETRIES = 2;

let roomUnsub = null;
let nowPlayingPollTimer = null;
let retryTimeout = null;
let quotaExhausted = false;
let consecutiveRateLimitRetries = 0;
let lastPublishedTrackKey = null;
let currentStatusCallback = null;
let currentErrorCallback = null;

// ─── URL Parsing & Official Embed Helpers ───
export function parseSpotifyInput(raw) {
  if (!raw) return null;
  const trimmed = raw.trim();

  const urlMatch = trimmed.match(/open\.spotify\.com\/(?:intl-[a-z-]+\/)?(track|album|playlist|episode|show)\/([a-zA-Z0-9]+)/);
  if (urlMatch) {
    return {
      type: urlMatch[1],
      id: urlMatch[2],
      url: `https://open.spotify.com/${urlMatch[1]}/${urlMatch[2]}`
    };
  }

  const uriMatch = trimmed.match(/^spotify:(track|album|playlist|episode|show):([a-zA-Z0-9]+)$/);
  if (uriMatch) {
    return {
      type: uriMatch[1],
      id: uriMatch[2],
      url: `https://open.spotify.com/${uriMatch[1]}/${uriMatch[2]}`
    };
  }

  return null;
}

export function getSpotifyEmbedUrl(type, id) {
  return `https://open.spotify.com/embed/${type}/${id}?utm_source=generator&theme=0`;
}

// Public oEmbed lookup for display title & thumbnail in the shared room
export async function fetchSpotifyMeta(spotifyUrl, fallbackType = 'track') {
  try {
    const res = await fetch(`https://open.spotify.com/oembed?url=${encodeURIComponent(spotifyUrl)}`);
    if (!res.ok) throw new Error('oEmbed failed');
    const data = await res.json();
    return {
      title: data.title || `Spotify ${fallbackType}`,
      thumbnail: data.thumbnail_url || ''
    };
  } catch {
    return {
      title: `Spotify ${fallbackType.charAt(0).toUpperCase() + fallbackType.slice(1)}`,
      thumbnail: ''
    };
  }
}

// ─── Shared Firestore Spotify Music Room (room/spotify) ───
export function watchSpotifyRoom(callback) {
  if (roomUnsub) {
    roomUnsub();
    roomUnsub = null;
  }

  roomUnsub = onSnapshot(doc(db, 'room', 'spotify'), (snap) => {
    const data = snap.data() || {};
    if (data.clientId) {
      localStorage.setItem(CLIENT_ID_STORAGE_KEY, data.clientId);
    }
    callback({
      current: data.current || null,
      queue: Array.isArray(data.queue) ? data.queue : [],
      clientId: data.clientId || localStorage.getItem(CLIENT_ID_STORAGE_KEY) || ''
    });
  });

  return () => {
    if (roomUnsub) {
      roomUnsub();
      roomUnsub = null;
    }
  };
}

export async function playSpotifyInRoom(parsed, meta = {}) {
  const user = getCurrentUser();
  if (!user || !parsed) return;

  await setDoc(doc(db, 'room', 'spotify'), {
    current: {
      type: parsed.type,
      id: parsed.id,
      url: parsed.url,
      title: meta.title || `Spotify ${parsed.type}`,
      thumbnail: meta.thumbnail || '',
      startedBy: user.key,
      startedByName: user.name,
      startedAt: Date.now()
    },
    updatedAt: serverTimestamp()
  }, { merge: true });
}

export async function addToSpotifyQueue(currentQueue, parsed, meta = {}) {
  const user = getCurrentUser();
  if (!user || !parsed) return;

  const item = {
    uid: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    type: parsed.type,
    id: parsed.id,
    url: parsed.url,
    title: meta.title || `Spotify ${parsed.type}`,
    thumbnail: meta.thumbnail || '',
    addedBy: user.key,
    addedByName: user.name,
    addedAt: Date.now()
  };

  const nextQueue = [...(currentQueue || []), item].slice(-30);
  await setDoc(doc(db, 'room', 'spotify'), {
    queue: nextQueue,
    updatedAt: serverTimestamp()
  }, { merge: true });
}

export async function removeFromSpotifyQueue(currentQueue, uid) {
  const nextQueue = (currentQueue || []).filter(item => item.uid !== uid);
  await setDoc(doc(db, 'room', 'spotify'), {
    queue: nextQueue,
    updatedAt: serverTimestamp()
  }, { merge: true });
}

export async function saveSpotifyClientId(clientId) {
  const clean = (clientId || '').trim();
  localStorage.setItem(CLIENT_ID_STORAGE_KEY, clean);
  await setDoc(doc(db, 'room', 'spotify'), {
    clientId: clean,
    updatedAt: serverTimestamp()
  }, { merge: true });
}

export function getSavedSpotifyClientId() {
  return localStorage.getItem(CLIENT_ID_STORAGE_KEY) || '';
}

// ─── Redirect URI Helper (HTTPS in prod, 127.0.0.1 loopback in dev — never localhost) ───
export function getSpotifyRedirectUri() {
  if (window.location.protocol === 'https:') {
    return `${window.location.origin}/`;
  }
  const port = window.location.port || '3000';
  return `http://127.0.0.1:${port}/`;
}

// ─── OAuth 2.0 Authorization Code with PKCE ───
function generateRandomString(length = 64) {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';
  const array = new Uint8Array(length);
  crypto.getRandomValues(array);
  return Array.from(array, x => chars[x % chars.length]).join('');
}

async function generateCodeChallenge(verifier) {
  const data = new TextEncoder().encode(verifier);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return btoa(String.fromCharCode(...new Uint8Array(digest)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export async function startSpotifyPKCELogin(clientId) {
  const cleanId = (clientId || getSavedSpotifyClientId()).trim();
  if (!cleanId) throw new Error('Enter your Spotify App Client ID first.');

  if (window.location.hostname === 'localhost') {
    throw new Error(`Spotify does not allow "localhost" redirect URIs. Open via ${getSpotifyRedirectUri()} or https://adam-lina.web.app/ instead.`);
  }

  localStorage.setItem(CLIENT_ID_STORAGE_KEY, cleanId);
  const verifier = generateRandomString(64);
  sessionStorage.setItem(VERIFIER_STORAGE_KEY, verifier);
  localStorage.setItem(VERIFIER_STORAGE_KEY, verifier);
  const challenge = await generateCodeChallenge(verifier);

  const params = new URLSearchParams({
    client_id: cleanId,
    response_type: 'code',
    redirect_uri: getSpotifyRedirectUri(),
    scope: SPOTIFY_SCOPES,
    code_challenge_method: 'S256',
    code_challenge: challenge,
    state: 'adam_lina_spotify'
  });

  window.location.href = `https://accounts.spotify.com/authorize?${params.toString()}`;
}

export async function handleSpotifyRedirectIfPresent() {
  const params = new URLSearchParams(window.location.search);
  const code = params.get('code');
  const state = params.get('state');
  const error = params.get('error');

  if (state !== 'adam_lina_spotify') return { handled: false };

  window.history.replaceState({}, document.title, window.location.pathname);

  if (error || !code) {
    return { handled: true, error: error === 'access_denied' ? 'Spotify authorization was cancelled.' : (error || 'Authorization failed.') };
  }

  const clientId = getSavedSpotifyClientId();
  const verifier = sessionStorage.getItem(VERIFIER_STORAGE_KEY) || localStorage.getItem(VERIFIER_STORAGE_KEY);
  if (!clientId || !verifier) {
    return { handled: true, error: 'Missing PKCE verifier or Client ID. Please click Connect Account again.' };
  }

  try {
    const res = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        grant_type: 'authorization_code',
        code,
        redirect_uri: getSpotifyRedirectUri(),
        code_verifier: verifier
      })
    });
    const data = await res.json();
    if (!res.ok || !data.access_token) {
      throw new Error(data.error_description || 'Token exchange failed. Check that your Redirect URI matches Spotify Dashboard.');
    }

    saveTokenBundle(data);
    sessionStorage.removeItem(VERIFIER_STORAGE_KEY);
    localStorage.removeItem(VERIFIER_STORAGE_KEY);
    quotaExhausted = false;
    consecutiveRateLimitRetries = 0;
    return { handled: true, success: true };
  } catch (err) {
    return { handled: true, error: err.message };
  }
}

function saveTokenBundle(data) {
  const existing = getStoredToken();
  const bundle = {
    accessToken: data.access_token,
    refreshToken: data.refresh_token || existing?.refreshToken || '',
    expiresAt: Date.now() + ((data.expires_in || 3600) - 60) * 1000
  };
  localStorage.setItem(TOKEN_STORAGE_KEY, JSON.stringify(bundle));
  return bundle;
}

function getStoredToken() {
  try {
    return JSON.parse(localStorage.getItem(TOKEN_STORAGE_KEY) || 'null');
  } catch {
    return null;
  }
}

export function isSpotifyLinked() {
  const t = getStoredToken();
  return Boolean(t && (t.accessToken || t.refreshToken));
}

export async function disconnectSpotifyAccount() {
  stopSpotifyNowPlayingSync();
  localStorage.removeItem(TOKEN_STORAGE_KEY);
  sessionStorage.removeItem(VERIFIER_STORAGE_KEY);
  localStorage.removeItem(VERIFIER_STORAGE_KEY);
  lastPublishedTrackKey = null;
  quotaExhausted = false;
  consecutiveRateLimitRetries = 0;

  const user = getCurrentUser();
  if (user) {
    try {
      await setDoc(doc(db, 'presence', user.key), {
        spotifyNowPlaying: null
      }, { merge: true });
    } catch { /* ignore */ }
  }
}

async function refreshAccessToken() {
  const token = getStoredToken();
  const clientId = getSavedSpotifyClientId();
  if (!token?.refreshToken || !clientId) return null;

  try {
    const res = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        grant_type: 'refresh_token',
        refresh_token: token.refreshToken
      })
    });
    const data = await res.json();
    if (!res.ok || !data.access_token) {
      return null;
    }
    const updated = saveTokenBundle(data);
    return updated.accessToken;
  } catch {
    return null;
  }
}

async function getValidAccessToken() {
  const token = getStoredToken();
  if (!token) return null;
  if (token.accessToken && Date.now() < token.expiresAt) {
    return token.accessToken;
  }
  return await refreshAccessToken();
}

async function publishPresenceTrack(payload) {
  const user = getCurrentUser();
  if (!user) return;
  const key = payload ? `${payload.id}:${payload.isPlaying}` : 'none';
  if (key === lastPublishedTrackKey) return;
  lastPublishedTrackKey = key;

  try {
    await setDoc(doc(db, 'presence', user.key), {
      spotifyNowPlaying: payload
    }, { merge: true });
  } catch { /* ignore */ }
}

async function pollNowPlayingOnce(allowAuthRetry = true) {
  if (quotaExhausted || document.hidden) return;
  const user = getCurrentUser();
  if (!user) return;

  let accessToken = await getValidAccessToken();
  if (!accessToken) {
    // Refresh failed -> clear tokens, stop polling, ask user to re-authorize
    await disconnectSpotifyAccount();
    if (currentErrorCallback) {
      currentErrorCallback({
        code: 401,
        title: 'Spotify session expired',
        message: 'Please reconnect your Spotify account in Music → Link Spotify.'
      });
    }
    return;
  }

  try {
    // Endpoint verified in open-api-schema-personal.yaml
    const res = await fetch('https://api.spotify.com/v1/me/player/currently-playing?additional_types=track,episode', {
      headers: { Authorization: `Bearer ${accessToken}` }
    });

    // 204: Playback not active
    if (res.status === 204) {
      consecutiveRateLimitRetries = 0;
      await publishPresenceTrack(null);
      if (currentStatusCallback) currentStatusCallback(null);
      return;
    }

    // 200: Active playback object
    if (res.status === 200) {
      consecutiveRateLimitRetries = 0;
      const data = await res.json();
      let payload = null;
      if (data?.item && data.is_playing) {
        const isEpisode = data.currently_playing_type === 'episode';
        payload = {
          isPlaying: true,
          id: data.item.id,
          type: isEpisode ? 'episode' : 'track',
          title: data.item.name,
          artist: isEpisode
            ? (data.item.show?.name || 'Spotify Podcast')
            : (data.item.artists || []).map(a => a.name).join(', '),
          albumArt: isEpisode
            ? (data.item.images?.[1]?.url || data.item.images?.[0]?.url || '')
            : (data.item.album?.images?.[1]?.url || data.item.album?.images?.[0]?.url || ''),
          url: data.item.external_urls?.spotify || `https://open.spotify.com/${isEpisode ? 'episode' : 'track'}/${data.item.id}`
        };
      }
      await publishPresenceTrack(payload);
      if (currentStatusCallback) currentStatusCallback(payload);
      return;
    }

    // 401: Unauthorized — refresh token once; if refresh fails, prompt re-authorization
    if (res.status === 401) {
      if (allowAuthRetry) {
        const refreshed = await refreshAccessToken();
        if (refreshed) {
          await pollNowPlayingOnce(false);
          return;
        }
      }
      await disconnectSpotifyAccount();
      if (currentErrorCallback) {
        currentErrorCallback({
          code: 401,
          title: 'Spotify re-authorization required',
          message: 'Your Spotify token expired. Reconnect in Music → Link Spotify.'
        });
      }
      return;
    }

    // 403: Forbidden — explain exact Personal-tier causes and stop polling
    if (res.status === 403) {
      stopSpotifyNowPlayingSync();
      if (currentErrorCallback) {
        currentErrorCallback({
          code: 403,
          title: 'Spotify access blocked (403)',
          message: 'Check that the app owner has Spotify Premium, your email is added in User Management (max 5 users), and scopes were approved.'
        });
      }
      return;
    }

    // 429: Too Many Requests — inspect body reason for QUOTA_EXCEEDED vs Retry-After rate limit
    if (res.status === 429) {
      let body = null;
      try { body = await res.json(); } catch { /* ignore */ }
      const reason = body?.error?.reason || body?.reason || '';

      if (reason === 'QUOTA_EXCEEDED') {
        quotaExhausted = true;
        stopSpotifyNowPlayingSync();
        if (currentErrorCallback) {
          currentErrorCallback({
            code: 429,
            reason: 'QUOTA_EXCEEDED',
            title: 'Spotify quota reached',
            message: 'Personal app request quota was exceeded. Live Now Playing polling has paused.'
          });
        }
        return;
      }

      // Standard rate limit: wait Retry-After and retry at most MAX_RATE_LIMIT_RETRIES times
      if (consecutiveRateLimitRetries < MAX_RATE_LIMIT_RETRIES) {
        consecutiveRateLimitRetries += 1;
        const retryAfterSec = Math.max(2, parseInt(res.headers.get('Retry-After') || '5', 10) || 5);
        clearTimeout(retryTimeout);
        retryTimeout = setTimeout(() => pollNowPlayingOnce(allowAuthRetry), retryAfterSec * 1000);
      } else {
        stopSpotifyNowPlayingSync();
        if (currentErrorCallback) {
          currentErrorCallback({
            code: 429,
            title: 'Spotify rate limit reached',
            message: 'Live Now Playing paused briefly. Try reconnecting in a few minutes.'
          });
        }
      }
      return;
    }

    // Any other unexpected HTTP error (5xx / 4xx)
    if (currentErrorCallback) {
      currentErrorCallback({
        code: res.status,
        title: `Spotify error (${res.status})`,
        message: 'Could not reach Spotify playback right now.'
      });
    }
  } catch {
    // Transient network error — wait for next scheduled poll
  }
}

export function startSpotifyNowPlayingSync(onUpdate, onError) {
  stopSpotifyNowPlayingSync();
  if (!isSpotifyLinked()) return;

  currentStatusCallback = onUpdate || null;
  currentErrorCallback = onError || null;
  quotaExhausted = false;
  consecutiveRateLimitRetries = 0;

  pollNowPlayingOnce(true);
  nowPlayingPollTimer = setInterval(() => pollNowPlayingOnce(true), POLL_INTERVAL_MS);
}

export function stopSpotifyNowPlayingSync() {
  if (nowPlayingPollTimer) {
    clearInterval(nowPlayingPollTimer);
    nowPlayingPollTimer = null;
  }
  if (retryTimeout) {
    clearTimeout(retryTimeout);
    retryTimeout = null;
  }
}
