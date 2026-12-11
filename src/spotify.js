// Spotify Full Interactive Music Player & Personal-Tier Web API Client (OAuth 2.0 PKCE)
// Conforms strictly to Spotify Personal OpenAPI spec (open-api-schema-personal.yaml):
// - Verified Web API endpoints ONLY:
//     GET  /v1/me/player
//     PUT  /v1/me/player (transfer playback)
//     GET  /v1/me/player/devices
//     GET  /v1/me/player/currently-playing
//     PUT  /v1/me/player/play
//     PUT  /v1/me/player/pause
//     POST /v1/me/player/next
//     POST /v1/me/player/previous
//     PUT  /v1/me/player/seek
//     PUT  /v1/me/player/volume
//     PUT  /v1/me/player/shuffle
//     PUT  /v1/me/player/repeat
//     GET  /v1/me/tracks (Liked Songs)
//     GET  /v1/me/playlists (User Playlists)
//     GET  /v1/playlists/{playlist_id}/items (User-owned Playlist Items)
//     GET  /v1/search (Catalog Search, limit <= 10 per type)
// - Plus official Spotify Web Playback SDK (https://sdk.scdn.co/spotify-player.js)
//   for full-length in-browser streaming & manipulation (Premium users).
import { db } from './firebase.js';
import { doc, onSnapshot, setDoc, serverTimestamp } from 'firebase/firestore';
import { getCurrentUser } from './auth.js';

const REQUIRED_LIBRARY_SCOPES = ['user-library-read', 'playlist-read-private'];
const REQUIRED_PLAYBACK_SCOPES = [
  'streaming',
  'user-read-email',
  'user-read-private',
  'user-read-playback-state',
  'user-modify-playback-state'
];
const SPOTIFY_SCOPES = [
  'user-read-currently-playing',
  ...REQUIRED_LIBRARY_SCOPES,
  ...REQUIRED_PLAYBACK_SCOPES
].join(' ');

const TOKEN_STORAGE_KEY = 'adam_lina_spotify_token';
const VERIFIER_STORAGE_KEY = 'adam_lina_spotify_pkce_verifier';
const CLIENT_ID_STORAGE_KEY = 'adam_lina_spotify_client_id';
const POLL_INTERVAL_MS = 25000;
const MAX_RATE_LIMIT_RETRIES = 2;
const CACHE_TTL_MS = 3 * 60 * 1000;

let roomUnsub = null;
let nowPlayingPollTimer = null;
let retryTimeout = null;
let quotaExhausted = false;
let lastPublishedTrackKey = null;
let currentStatusCallback = null;
let currentErrorCallback = null;

// Web Playback SDK state
let sdkScriptPromise = null;
let webPlayer = null;
let webPlayerDeviceId = null;
let webPlayerReady = false;
let webPlayerState = null;
let activeTargetDeviceId = null;
let playerStateListeners = new Set();

// Short-lived in-memory response cache (never stored permanently)
const apiCache = new Map();

function getCached(key) {
  const entry = apiCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    apiCache.delete(key);
    return null;
  }
  return entry.value;
}

function setCached(key, value) {
  apiCache.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
  if (apiCache.size > 40) {
    const oldestKey = apiCache.keys().next().value;
    apiCache.delete(oldestKey);
  }
}

export function clearSpotifySessionCache() {
  apiCache.clear();
}

// ─── URL Parsing & Helpers ───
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

export function formatTrackDuration(ms) {
  const totalSec = Math.max(0, Math.floor((ms || 0) / 1000));
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${min}:${sec < 10 ? '0' : ''}${sec}`;
}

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
let lastRoomStateSyncKey = '';
let lastRoomStateSyncAt = 0;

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
      clientId: data.clientId || localStorage.getItem(CLIENT_ID_STORAGE_KEY) || '',
      hostKey: data.hostKey || '',
      hostName: data.hostName || '',
      sharedLiked: Array.isArray(data.sharedLiked) ? data.sharedLiked : [],
      sharedPlaylists: Array.isArray(data.sharedPlaylists) ? data.sharedPlaylists : [],
      remoteCommand: data.remoteCommand || null
    });
  });

  return () => {
    if (roomUnsub) {
      roomUnsub();
      roomUnsub = null;
    }
  };
}

export async function publishSharedRoomLibrary({ liked, playlists } = {}) {
  const user = getCurrentUser();
  if (!user) return;
  const patch = {
    hostKey: user.key,
    hostName: user.name,
    updatedAt: serverTimestamp()
  };
  if (Array.isArray(liked)) {
    patch.sharedLiked = liked.slice(0, 30).map(t => ({
      type: 'track',
      id: t.id,
      title: t.title,
      artist: t.artist || '',
      album: t.album || '',
      thumbnail: t.thumbnail || '',
      durationMs: t.durationMs || 0,
      url: t.url
    }));
  }
  if (Array.isArray(playlists)) {
    patch.sharedPlaylists = playlists.slice(0, 16).map(p => ({
      type: 'playlist',
      id: p.id,
      title: p.title,
      artist: p.artist || '',
      thumbnail: p.thumbnail || '',
      trackCount: p.trackCount ?? null,
      url: p.url
    }));
  }
  try {
    await setDoc(doc(db, 'room', 'spotify'), patch, { merge: true });
  } catch { /* ignore */ }
}

export async function sendRoomRemoteCommand(action, payload = {}) {
  const user = getCurrentUser();
  if (!user || !action) return;
  try {
    await setDoc(doc(db, 'room', 'spotify'), {
      remoteCommand: {
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        action,
        ...payload,
        by: user.key,
        byName: user.name,
        ts: Date.now()
      }
    }, { merge: true });
  } catch { /* ignore */ }
}

async function syncHostPlaybackToRoom(normalized) {
  const user = getCurrentUser();
  if (!user || !normalized?.track?.id) return;

  const key = `${normalized.track.id}:${normalized.isPlaying}:${Math.floor((normalized.positionMs || 0) / 3000)}`;
  const now = Date.now();
  if (key === lastRoomStateSyncKey && (now - lastRoomStateSyncAt) < 2500) return;
  lastRoomStateSyncKey = key;
  lastRoomStateSyncAt = now;

  try {
    await setDoc(doc(db, 'room', 'spotify'), {
      hostKey: user.key,
      hostName: user.name,
      current: {
        type: normalized.track.type || 'track',
        id: normalized.track.id,
        url: normalized.track.url,
        title: normalized.track.title,
        artist: normalized.track.artist || '',
        thumbnail: normalized.track.thumbnail || '',
        durationMs: normalized.durationMs || 0,
        positionMs: normalized.positionMs || 0,
        isPlaying: Boolean(normalized.isPlaying),
        syncedAt: now,
        startedBy: user.key,
        startedByName: user.name,
        startedAt: now
      },
      updatedAt: serverTimestamp()
    }, { merge: true });
  } catch { /* ignore */ }
}

// Zero-login public catalog search (iTunes Search API) so unlinked guests can browse & play without any email/login
export async function searchPublicMusicCatalog(rawQuery) {
  const q = (rawQuery || '').trim().slice(0, 120);
  if (!q) return { ok: true, data: { tracks: [], albums: [], playlists: [] } };

  const cacheKey = `public_search:${q.toLowerCase()}`;
  const cached = getCached(cacheKey);
  if (cached) return { ok: true, data: cached };

  try {
    const res = await fetch(`https://itunes.apple.com/search?media=music&entity=song&limit=14&term=${encodeURIComponent(q)}`);
    if (!res.ok) throw new Error('Search unavailable');
    const data = await res.json();
    const tracks = (data.results || [])
      .filter(r => r.trackId && r.trackName)
      .map(r => ({
        type: 'track',
        source: 'public',
        id: `pub_${r.trackId}`,
        title: r.trackName,
        artist: r.artistName || '',
        album: r.collectionName || '',
        thumbnail: (r.artworkUrl100 || '').replace('100x100', '400x400'),
        durationMs: r.trackTimeMillis || 30000,
        previewUrl: r.previewUrl || '',
        url: r.trackViewUrl || ''
      }));
    const payload = { tracks, albums: [], playlists: [] };
    setCached(cacheKey, payload);
    return { ok: true, data: payload };
  } catch {
    return {
      ok: false,
      error: { title: 'Search unavailable', message: 'Could not reach the music catalog right now.' }
    };
  }
}

export async function playSpotifyInRoom(parsed, meta = {}) {
  const user = getCurrentUser();
  if (!user || !parsed) return;

  const currentPayload = {
    type: parsed.type,
    id: parsed.id,
    url: parsed.url || '',
    source: meta.source || 'spotify',
    previewUrl: meta.previewUrl || '',
    title: meta.title || `Spotify ${parsed.type}`,
    artist: meta.artist || '',
    thumbnail: meta.thumbnail || '',
    durationMs: meta.durationMs || 0,
    positionMs: 0,
    isPlaying: true,
    syncedAt: Date.now(),
    startedBy: user.key,
    startedByName: user.name,
    startedAt: Date.now()
  };

  await setDoc(doc(db, 'room', 'spotify'), {
    current: currentPayload,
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
    artist: meta.artist || '',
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
    clearSpotifySessionCache();
    quotaExhausted = false;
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
    scope: data.scope || existing?.scope || '',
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

function hasScopes(requiredList) {
  const t = getStoredToken();
  if (!t || !t.scope) return false;
  const granted = new Set(t.scope.split(/\s+/).filter(Boolean));
  return requiredList.every(s => granted.has(s));
}

export function hasSpotifyLibraryScopes() {
  return hasScopes(REQUIRED_LIBRARY_SCOPES);
}

export function hasSpotifyPlaybackScopes() {
  return hasScopes(REQUIRED_PLAYBACK_SCOPES);
}

export async function disconnectSpotifyAccount() {
  stopSpotifyNowPlayingSync();
  destroySpotifyWebPlayer();
  localStorage.removeItem(TOKEN_STORAGE_KEY);
  sessionStorage.removeItem(VERIFIER_STORAGE_KEY);
  localStorage.removeItem(VERIFIER_STORAGE_KEY);
  clearSpotifySessionCache();
  lastPublishedTrackKey = null;
  quotaExhausted = false;

  const user = getCurrentUser();
  if (user) {
    try {
      await setDoc(doc(db, 'presence', user.key), {
        spotifyNowPlaying: null
      }, { merge: true });
      await setDoc(doc(db, 'room', 'spotify'), {
        hostKey: '',
        hostName: '',
        sharedLiked: [],
        sharedPlaylists: []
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

// ─── Unified Spotify Personal Web API Requester (GET / PUT / POST) ───
async function spotifyPersonalRequest(
  pathAndQuery,
  { method = 'GET', body = undefined, allowAuthRetry = true, rateLimitRetries = 0, expectScopeGroup = '' } = {}
) {
  if (quotaExhausted) {
    return {
      ok: false,
      error: {
        code: 429,
        reason: 'QUOTA_EXCEEDED',
        title: 'Spotify quota reached',
        message: 'Personal app request quota was exceeded. Requests are paused automatically.'
      }
    };
  }

  const accessToken = await getValidAccessToken();
  if (!accessToken) {
    await disconnectSpotifyAccount();
    return {
      ok: false,
      error: {
        code: 401,
        needsReauth: true,
        title: 'Spotify session expired',
        message: 'Please reconnect your Spotify account.'
      }
    };
  }

  const headers = { Authorization: `Bearer ${accessToken}` };
  const fetchOpts = { method, headers };
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    fetchOpts.body = JSON.stringify(body);
  }

  let res;
  try {
    res = await fetch(`https://api.spotify.com/v1${pathAndQuery}`, fetchOpts);
  } catch {
    return {
      ok: false,
      error: {
        code: 0,
        title: 'Network error',
        message: 'Could not reach Spotify. Check your connection and try again.'
      }
    };
  }

  if (res.status === 204 || res.status === 202) {
    return { ok: true, status: res.status, data: null };
  }

  if (res.status >= 200 && res.status < 300) {
    const text = await res.text();
    let parsed = null;
    if (text) {
      try { parsed = JSON.parse(text); } catch { parsed = null; }
    }
    return { ok: true, status: res.status, data: parsed };
  }

  // 401: Unauthorized — refresh once; if refresh fails, clear tokens and request re-auth
  if (res.status === 401) {
    if (allowAuthRetry) {
      const refreshed = await refreshAccessToken();
      if (refreshed) {
        return spotifyPersonalRequest(pathAndQuery, {
          method,
          body,
          allowAuthRetry: false,
          rateLimitRetries,
          expectScopeGroup
        });
      }
    }
    await disconnectSpotifyAccount();
    return {
      ok: false,
      error: {
        code: 401,
        needsReauth: true,
        title: 'Spotify re-authorization required',
        message: 'Your Spotify session expired. Click Reconnect to sign in again.'
      }
    };
  }

  // 403: Forbidden — distinguish missing scopes vs Premium requirement vs allowlist
  if (res.status === 403) {
    let errBody = null;
    try { errBody = await res.json(); } catch { /* ignore */ }
    const errReason = errBody?.error?.reason || '';
    const missingLibrary = expectScopeGroup === 'library' && !hasSpotifyLibraryScopes();
    const missingPlayback = expectScopeGroup === 'playback' && !hasSpotifyPlaybackScopes();

    if (missingLibrary || missingPlayback) {
      return {
        ok: false,
        error: {
          code: 403,
          needsScopes: true,
          title: missingPlayback ? 'Full player permission needed' : 'Library permission needed',
          message: missingPlayback
            ? 'Reconnect Spotify once to enable Play, Pause, Seek, Next/Prev & Volume controls.'
            : 'Reconnect Spotify once to approve Liked Songs and Playlists access.'
        }
      };
    }

    if (errReason === 'PREMIUM_REQUIRED' || expectScopeGroup === 'playback') {
      return {
        ok: false,
        error: {
          code: 403,
          premiumRequired: true,
          title: 'Spotify Premium required',
          message: 'Controlling playback requires Spotify Premium (and your email on the app User Management allowlist).'
        }
      };
    }

    return {
      ok: false,
      error: {
        code: 403,
        title: 'Spotify access blocked (403)',
        message: 'Check that the app owner has Spotify Premium, your email is in User Management (max 5 users), and scopes were approved.'
      }
    };
  }

  // 404: Not Found (no active device OR Spotify editorial playlist)
  if (res.status === 404) {
    let errBody = null;
    try { errBody = await res.json(); } catch { /* ignore */ }
    const isNoDevice = errBody?.error?.reason === 'NO_ACTIVE_DEVICE' || expectScopeGroup === 'playback';
    return {
      ok: false,
      error: {
        code: 404,
        noActiveDevice: isNoDevice,
        title: isNoDevice ? 'No active Spotify device' : 'Unavailable in Personal Web API',
        message: isNoDevice
          ? 'Wait a moment for the browser player to connect, or open Spotify on your phone/PC and pick it in Devices.'
          : 'Spotify-owned editorial playlists cannot list tracks via Personal API — use Play to stream the playlist.'
      }
    };
  }

  // 400: Bad Request
  if (res.status === 400) {
    return {
      ok: false,
      error: {
        code: 400,
        title: 'Invalid request',
        message: 'Spotify rejected that request. Check your query or active device.'
      }
    };
  }

  // 429: Too Many Requests — check body reason for QUOTA_EXCEEDED vs Retry-After
  if (res.status === 429) {
    let errBody = null;
    try { errBody = await res.json(); } catch { /* ignore */ }
    const reason = errBody?.error?.reason || errBody?.reason || '';

    if (reason === 'QUOTA_EXCEEDED') {
      quotaExhausted = true;
      stopSpotifyNowPlayingSync();
      return {
        ok: false,
        error: {
          code: 429,
          reason: 'QUOTA_EXCEEDED',
          title: 'Spotify quota reached',
          message: 'Personal app request quota was exceeded. Requests have paused automatically.'
        }
      };
    }

    if (rateLimitRetries < MAX_RATE_LIMIT_RETRIES) {
      const retryAfterSec = Math.min(10, Math.max(2, parseInt(res.headers.get('Retry-After') || '3', 10) || 3));
      await new Promise(r => setTimeout(r, retryAfterSec * 1000));
      return spotifyPersonalRequest(pathAndQuery, {
        method,
        body,
        allowAuthRetry,
        rateLimitRetries: rateLimitRetries + 1,
        expectScopeGroup
      });
    }

    return {
      ok: false,
      error: {
        code: 429,
        title: 'Spotify rate limit reached',
        message: 'Too many requests right now. Wait a moment and try again.'
      }
    };
  }

  return {
    ok: false,
    error: {
      code: res.status,
      title: `Spotify error (${res.status})`,
      message: 'Spotify could not complete that request right now.'
    }
  };
}

// ─── Spotify Web Playback SDK (Full-Length In-Browser Player) ───
function emitPlayerState(state) {
  webPlayerState = state;
  playerStateListeners.forEach(fn => {
    try { fn(state); } catch { /* ignore */ }
  });
}

export function onSpotifyPlayerStateChange(listener) {
  playerStateListeners.add(listener);
  if (webPlayerState) listener(webPlayerState);
  return () => playerStateListeners.delete(listener);
}

export function getSpotifyWebPlayerInfo() {
  return {
    ready: webPlayerReady,
    deviceId: webPlayerDeviceId,
    activeTargetDeviceId: activeTargetDeviceId || webPlayerDeviceId,
    state: webPlayerState
  };
}

export function setActiveSpotifyDevice(deviceId) {
  activeTargetDeviceId = deviceId || webPlayerDeviceId || null;
}

function loadSpotifyWebPlaybackSDK() {
  if (window.Spotify?.Player) return Promise.resolve();
  if (sdkScriptPromise) return sdkScriptPromise;

  sdkScriptPromise = new Promise((resolve, reject) => {
    const prevReady = window.onSpotifyWebPlaybackSDKReady;
    window.onSpotifyWebPlaybackSDKReady = () => {
      if (typeof prevReady === 'function') prevReady();
      resolve();
    };
    const script = document.createElement('script');
    script.src = 'https://sdk.scdn.co/spotify-player.js';
    script.async = true;
    script.onerror = () => {
      sdkScriptPromise = null;
      reject(new Error('Could not load Spotify Web Playback SDK.'));
    };
    document.head.appendChild(script);
  });
  return sdkScriptPromise;
}

export async function initSpotifyWebPlayer({ onReady, onError } = {}) {
  if (!isSpotifyLinked() || !hasSpotifyPlaybackScopes()) {
    return { ready: false, reason: 'missing_scopes' };
  }
  if (webPlayer && webPlayerReady && webPlayerDeviceId) {
    if (onReady) onReady(webPlayerDeviceId);
    return { ready: true, deviceId: webPlayerDeviceId };
  }

  try {
    await loadSpotifyWebPlaybackSDK();
  } catch (err) {
    if (onError) onError({ title: 'Web Player unavailable', message: err.message });
    return { ready: false, reason: 'sdk_load_failed' };
  }

  if (webPlayer) {
    try { webPlayer.disconnect(); } catch { /* ignore */ }
    webPlayer = null;
  }

  return new Promise((resolve) => {
    let settled = false;
    const finish = (val) => {
      if (!settled) { settled = true; resolve(val); }
    };

    webPlayer = new window.Spotify.Player({
      name: "Adam & Lina's Space",
      getOAuthToken: async (cb) => {
        const token = await getValidAccessToken();
        if (token) cb(token);
      },
      volume: 0.75
    });

    webPlayer.addListener('ready', ({ device_id }) => {
      webPlayerDeviceId = device_id;
      webPlayerReady = true;
      if (!activeTargetDeviceId) activeTargetDeviceId = device_id;
      if (onReady) onReady(device_id);
      finish({ ready: true, deviceId: device_id });
    });

    webPlayer.addListener('not_ready', () => {
      webPlayerReady = false;
    });

    webPlayer.addListener('initialization_error', ({ message }) => {
      webPlayerReady = false;
      if (onError) {
        onError({
          title: 'Browser playback unsupported',
          message: `${message} (Mobile Safari doesn't support Spotify DRM streaming — use Spotify Connect device picker or the Embed fallback.)`
        });
      }
      finish({ ready: false, reason: 'init_error' });
    });

    webPlayer.addListener('authentication_error', async ({ message }) => {
      webPlayerReady = false;
      const refreshed = await refreshAccessToken();
      if (!refreshed && onError) {
        onError({ title: 'Spotify auth error', message: message || 'Please reconnect your Spotify account.' });
      }
      finish({ ready: false, reason: 'auth_error' });
    });

    webPlayer.addListener('account_error', () => {
      webPlayerReady = false;
      if (onError) {
        onError({
          code: 403,
          premiumRequired: true,
          title: 'Spotify Premium required',
          message: 'Full in-browser playback requires a Spotify Premium account. You can still use the Embed preview.'
        });
      }
      finish({ ready: false, reason: 'account_error' });
    });

    webPlayer.addListener('player_state_changed', (sdkState) => {
      if (!sdkState) {
        emitPlayerState(null);
        return;
      }
      const cur = sdkState.track_window?.current_track;
      const normalized = {
        source: 'sdk',
        isPlaying: !sdkState.paused,
        positionMs: sdkState.position || 0,
        durationMs: sdkState.duration || cur?.duration_ms || 0,
        shuffle: Boolean(sdkState.shuffle),
        repeatMode: sdkState.repeat_mode === 2 ? 'track' : sdkState.repeat_mode === 1 ? 'context' : 'off',
        updatedAt: Date.now(),
        track: cur ? {
          id: cur.id,
          uri: cur.uri,
          type: cur.type || 'track',
          title: cur.name,
          artist: (cur.artists || []).map(a => a.name).join(', '),
          album: cur.album?.name || '',
          thumbnail: cur.album?.images?.[0]?.url || cur.album?.images?.[1]?.url || '',
          url: `https://open.spotify.com/${cur.type || 'track'}/${cur.id}`
        } : null
      };
      emitPlayerState(normalized);
      syncHostPlaybackToRoom(normalized);

      // Keep Firestore live presence synced immediately from SDK state without extra polling!
      if (normalized.track && normalized.isPlaying) {
        const presencePayload = {
          isPlaying: true,
          id: normalized.track.id,
          type: normalized.track.type,
          title: normalized.track.title,
          artist: normalized.track.artist,
          albumArt: normalized.track.thumbnail,
          url: normalized.track.url
        };
        publishPresenceTrack(presencePayload);
        if (currentStatusCallback) currentStatusCallback(presencePayload);
      } else if (!normalized.isPlaying) {
        publishPresenceTrack(null);
        if (currentStatusCallback) currentStatusCallback(null);
      }
    });

    webPlayer.connect();
    // Safety timeout in case browser blocks EME/DRM silently
    setTimeout(() => finish({ ready: webPlayerReady, deviceId: webPlayerDeviceId }), 8000);
  });
}

export function destroySpotifyWebPlayer() {
  if (webPlayer) {
    try { webPlayer.disconnect(); } catch { /* ignore */ }
    webPlayer = null;
  }
  webPlayerDeviceId = null;
  webPlayerReady = false;
  activeTargetDeviceId = null;
  emitPlayerState(null);
}

export async function activateSpotifyAudioElement() {
  if (webPlayer && typeof webPlayer.activateElement === 'function') {
    try { await webPlayer.activateElement(); } catch { /* ignore */ }
  }
}

// ─── Verified Personal Web API Playback Manipulation Controls ───
function isUsingBrowserWebPlayer() {
  return Boolean(webPlayer && webPlayerReady && webPlayerDeviceId && (!activeTargetDeviceId || activeTargetDeviceId === webPlayerDeviceId));
}

function getDeviceQuery() {
  const dev = activeTargetDeviceId || webPlayerDeviceId;
  return dev ? `?device_id=${encodeURIComponent(dev)}` : '';
}

export async function fetchSpotifyDevices() {
  const res = await spotifyPersonalRequest('/me/player/devices', { expectScopeGroup: 'playback' });
  if (!res.ok) return res;
  return { ok: true, data: res.data?.devices || [] };
}

export async function fetchSpotifyPlaybackState() {
  const res = await spotifyPersonalRequest('/me/player?additional_types=track,episode', { expectScopeGroup: 'playback' });
  if (!res.ok) return res;
  if (!res.data || res.status === 204) return { ok: true, data: null };

  const d = res.data;
  const item = d.item;
  const isEpisode = d.currently_playing_type === 'episode';
  const normalized = {
    source: 'api',
    isPlaying: Boolean(d.is_playing),
    positionMs: d.progress_ms || 0,
    durationMs: item?.duration_ms || 0,
    shuffle: Boolean(d.shuffle_state),
    repeatMode: d.repeat_state || 'off',
    volumePercent: d.device?.volume_percent ?? null,
    deviceId: d.device?.id || null,
    deviceName: d.device?.name || '',
    updatedAt: Date.now(),
    track: item ? {
      id: item.id,
      uri: item.uri,
      type: isEpisode ? 'episode' : 'track',
      title: item.name,
      artist: isEpisode
        ? (item.show?.name || 'Spotify Podcast')
        : (item.artists || []).map(a => a.name).join(', '),
      album: item.album?.name || '',
      thumbnail: isEpisode
        ? (item.images?.[1]?.url || item.images?.[0]?.url || '')
        : (item.album?.images?.[1]?.url || item.album?.images?.[0]?.url || ''),
      url: item.external_urls?.spotify || `https://open.spotify.com/${isEpisode ? 'episode' : 'track'}/${item.id}`
    } : null
  };
  emitPlayerState(normalized);
  return { ok: true, data: normalized };
}

export async function transferSpotifyPlayback(deviceId, play = true) {
  if (!deviceId) return { ok: false, error: { title: 'No device selected', message: 'Select a Spotify device first.' } };
  activeTargetDeviceId = deviceId;
  return spotifyPersonalRequest('/me/player', {
    method: 'PUT',
    body: { device_ids: [deviceId], play },
    expectScopeGroup: 'playback'
  });
}

export async function startFullSpotifyPlayback({ type, id, uris, positionMs = 0 } = {}) {
  await activateSpotifyAudioElement();

  // Ensure browser player is initialized if available
  if (!webPlayerReady && !activeTargetDeviceId && hasSpotifyPlaybackScopes()) {
    await initSpotifyWebPlayer();
  }

  const targetDevice = activeTargetDeviceId || webPlayerDeviceId;
  let body = {};
  if (Array.isArray(uris) && uris.length > 0) {
    body = { uris, position_ms: Math.max(0, Math.floor(positionMs)) };
  } else if (type === 'track' && id) {
    body = { uris: [`spotify:track:${id}`], position_ms: Math.max(0, Math.floor(positionMs)) };
  } else if ((type === 'album' || type === 'playlist') && id) {
    body = { context_uri: `spotify:${type}:${id}`, position_ms: Math.max(0, Math.floor(positionMs)) };
  } else if (type === 'episode' && id) {
    body = { uris: [`spotify:episode:${id}`], position_ms: Math.max(0, Math.floor(positionMs)) };
  }

  const query = targetDevice ? `?device_id=${encodeURIComponent(targetDevice)}` : '';
  let res = await spotifyPersonalRequest(`/me/player/play${query}`, {
    method: 'PUT',
    body,
    expectScopeGroup: 'playback'
  });

  // If browser device wasn't active yet, transfer playback to it and retry once
  if (!res.ok && res.error?.code === 404 && targetDevice) {
    await transferSpotifyPlayback(targetDevice, false);
    await new Promise(r => setTimeout(r, 350));
    res = await spotifyPersonalRequest(`/me/player/play${query}`, {
      method: 'PUT',
      body,
      expectScopeGroup: 'playback'
    });
  }

  return res;
}

export async function toggleSpotifyPlayPause() {
  await activateSpotifyAudioElement();
  if (isUsingBrowserWebPlayer() && webPlayerState?.source === 'sdk') {
    await webPlayer.togglePlay();
    return { ok: true };
  }

  if (webPlayerState?.isPlaying) {
    return spotifyPersonalRequest(`/me/player/pause${getDeviceQuery()}`, {
      method: 'PUT',
      expectScopeGroup: 'playback'
    });
  }
  return spotifyPersonalRequest(`/me/player/play${getDeviceQuery()}`, {
    method: 'PUT',
    expectScopeGroup: 'playback'
  });
}

export async function skipSpotifyNext() {
  await activateSpotifyAudioElement();
  if (isUsingBrowserWebPlayer() && webPlayerState?.source === 'sdk') {
    await webPlayer.nextTrack();
    return { ok: true };
  }
  return spotifyPersonalRequest(`/me/player/next${getDeviceQuery()}`, {
    method: 'POST',
    expectScopeGroup: 'playback'
  });
}

export async function skipSpotifyPrevious() {
  await activateSpotifyAudioElement();
  if (isUsingBrowserWebPlayer() && webPlayerState?.source === 'sdk') {
    await webPlayer.previousTrack();
    return { ok: true };
  }
  return spotifyPersonalRequest(`/me/player/previous${getDeviceQuery()}`, {
    method: 'POST',
    expectScopeGroup: 'playback'
  });
}

export async function seekSpotifyPosition(positionMs) {
  const safeMs = Math.max(0, Math.floor(positionMs || 0));
  if (isUsingBrowserWebPlayer() && webPlayerState?.source === 'sdk') {
    await webPlayer.seek(safeMs);
    return { ok: true };
  }
  const dev = activeTargetDeviceId || webPlayerDeviceId;
  const devPart = dev ? `&device_id=${encodeURIComponent(dev)}` : '';
  return spotifyPersonalRequest(`/me/player/seek?position_ms=${safeMs}${devPart}`, {
    method: 'PUT',
    expectScopeGroup: 'playback'
  });
}

export async function setSpotifyVolume(volumePercent) {
  const pct = Math.min(100, Math.max(0, Math.round(volumePercent)));
  if (isUsingBrowserWebPlayer()) {
    try {
      await webPlayer.setVolume(pct / 100);
      return { ok: true };
    } catch { /* fallback to REST */ }
  }
  const dev = activeTargetDeviceId || webPlayerDeviceId;
  const devPart = dev ? `&device_id=${encodeURIComponent(dev)}` : '';
  return spotifyPersonalRequest(`/me/player/volume?volume_percent=${pct}${devPart}`, {
    method: 'PUT',
    expectScopeGroup: 'playback'
  });
}

export async function setSpotifyShuffle(enabled) {
  const dev = activeTargetDeviceId || webPlayerDeviceId;
  const devPart = dev ? `&device_id=${encodeURIComponent(dev)}` : '';
  return spotifyPersonalRequest(`/me/player/shuffle?state=${enabled ? 'true' : 'false'}${devPart}`, {
    method: 'PUT',
    expectScopeGroup: 'playback'
  });
}

export async function setSpotifyRepeat(mode) {
  const valid = ['off', 'context', 'track'].includes(mode) ? mode : 'off';
  const dev = activeTargetDeviceId || webPlayerDeviceId;
  const devPart = dev ? `&device_id=${encodeURIComponent(dev)}` : '';
  return spotifyPersonalRequest(`/me/player/repeat?state=${valid}${devPart}`, {
    method: 'PUT',
    expectScopeGroup: 'playback'
  });
}

// ─── Catalog Browse / Search (GET /v1/search — Personal API limit max 10) ───
function normalizeTrack(t) {
  if (!t || !t.id) return null;
  return {
    type: 'track',
    id: t.id,
    title: t.name || 'Untitled track',
    artist: (t.artists || []).map(a => a.name).join(', '),
    album: t.album?.name || '',
    thumbnail: t.album?.images?.[1]?.url || t.album?.images?.[0]?.url || t.album?.images?.[2]?.url || '',
    durationMs: t.duration_ms || 0,
    url: t.external_urls?.spotify || `https://open.spotify.com/track/${t.id}`
  };
}

function normalizeAlbum(a) {
  if (!a || !a.id) return null;
  return {
    type: 'album',
    id: a.id,
    title: a.name || 'Untitled album',
    artist: (a.artists || []).map(ar => ar.name).join(', '),
    thumbnail: a.images?.[1]?.url || a.images?.[0]?.url || '',
    subtitle: a.release_date ? `Album · ${a.release_date.slice(0, 4)}` : 'Album',
    url: a.external_urls?.spotify || `https://open.spotify.com/album/${a.id}`
  };
}

function normalizePlaylist(p) {
  if (!p || !p.id) return null;
  const totalTracks = p.items?.total ?? p.tracks?.total ?? null;
  return {
    type: 'playlist',
    id: p.id,
    title: p.name || 'Untitled playlist',
    artist: p.owner?.display_name ? `By ${p.owner.display_name}` : 'Spotify Playlist',
    thumbnail: p.images?.[0]?.url || '',
    trackCount: totalTracks,
    url: p.external_urls?.spotify || `https://open.spotify.com/playlist/${p.id}`
  };
}

export async function searchSpotifyCatalog(rawQuery, filterType = 'all') {
  const q = (rawQuery || '').trim().slice(0, 120);
  if (!q) return { ok: true, data: { tracks: [], albums: [], playlists: [] } };

  const typeParam = filterType === 'track'
    ? 'track'
    : filterType === 'album'
      ? 'album'
      : filterType === 'playlist'
        ? 'playlist'
        : 'track,album,playlist';

  const cacheKey = `search:${typeParam}:${q.toLowerCase()}`;
  const cached = getCached(cacheKey);
  if (cached) return { ok: true, data: cached };

  // Personal OpenAPI spec: /search limit maximum is 10 per item type
  const params = new URLSearchParams({
    q,
    type: typeParam,
    limit: '10'
  });

  const res = await spotifyPersonalRequest(`/search?${params.toString()}`);
  if (!res.ok) return res;

  const normalized = {
    tracks: (res.data?.tracks?.items || []).map(normalizeTrack).filter(Boolean),
    albums: (res.data?.albums?.items || []).map(normalizeAlbum).filter(Boolean),
    playlists: (res.data?.playlists?.items || []).map(normalizePlaylist).filter(Boolean)
  };
  setCached(cacheKey, normalized);
  return { ok: true, data: normalized };
}

// ─── User's Liked Songs (GET /v1/me/tracks — scope: user-library-read) ───
export async function fetchMyLikedTracks(offset = 0, limit = 25, forceRefresh = false) {
  const safeLimit = Math.min(50, Math.max(1, limit));
  const cacheKey = `liked:${offset}:${safeLimit}`;
  if (!forceRefresh) {
    const cached = getCached(cacheKey);
    if (cached) return { ok: true, data: cached };
  }

  const res = await spotifyPersonalRequest(`/me/tracks?limit=${safeLimit}&offset=${offset}`, {
    expectScopeGroup: 'library'
  });
  if (!res.ok) return res;

  const items = (res.data?.items || [])
    .map(entry => {
      const norm = normalizeTrack(entry?.track);
      if (norm) norm.addedAt = entry.added_at || '';
      return norm;
    })
    .filter(Boolean);

  const payload = {
    items,
    total: res.data?.total || items.length,
    nextOffset: offset + items.length,
    hasMore: Boolean(res.data?.next)
  };
  setCached(cacheKey, payload);
  return { ok: true, data: payload };
}

// ─── User's Playlists (GET /v1/me/playlists — scope: playlist-read-private) ───
export async function fetchMyPlaylists(offset = 0, limit = 20, forceRefresh = false) {
  const safeLimit = Math.min(50, Math.max(1, limit));
  const cacheKey = `playlists:${offset}:${safeLimit}`;
  if (!forceRefresh) {
    const cached = getCached(cacheKey);
    if (cached) return { ok: true, data: cached };
  }

  const res = await spotifyPersonalRequest(`/me/playlists?limit=${safeLimit}&offset=${offset}`, {
    expectScopeGroup: 'library'
  });
  if (!res.ok) return res;

  const items = (res.data?.items || []).map(normalizePlaylist).filter(Boolean);
  const payload = {
    items,
    total: res.data?.total || items.length,
    nextOffset: offset + items.length,
    hasMore: Boolean(res.data?.next)
  };
  setCached(cacheKey, payload);
  return { ok: true, data: payload };
}

// ─── Playlist Items (GET /v1/playlists/{playlist_id}/items — Personal OpenAPI verified) ───
export async function fetchPlaylistItems(playlistId, offset = 0, limit = 30) {
  if (!playlistId) return { ok: true, data: { items: [], hasMore: false } };
  const safeLimit = Math.min(50, Math.max(1, limit));
  const cacheKey = `pl_items:${playlistId}:${offset}:${safeLimit}`;
  const cached = getCached(cacheKey);
  if (cached) return { ok: true, data: cached };

  const res = await spotifyPersonalRequest(
    `/playlists/${encodeURIComponent(playlistId)}/items?limit=${safeLimit}&offset=${offset}&additional_types=track`,
    { expectScopeGroup: 'library' }
  );
  if (!res.ok) return res;

  const items = (res.data?.items || [])
    .map(entry => normalizeTrack(entry?.item || entry?.track))
    .filter(Boolean);

  const payload = {
    items,
    total: res.data?.total || items.length,
    nextOffset: offset + items.length,
    hasMore: Boolean(res.data?.next)
  };
  setCached(cacheKey, payload);
  return { ok: true, data: payload };
}

// ─── Live Now Playing Sync (GET /v1/me/player/currently-playing) ───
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

  // When the Web Playback SDK is actively streaming in this tab, player_state_changed handles live updates!
  if (webPlayerReady && webPlayerState?.source === 'sdk' && webPlayerState?.isPlaying) {
    return;
  }

  const res = await spotifyPersonalRequest('/me/player/currently-playing?additional_types=track,episode', {
    allowAuthRetry
  });

  if (!res.ok) {
    if (res.error.code === 401 || res.error.code === 403 || res.error.reason === 'QUOTA_EXCEEDED') {
      stopSpotifyNowPlayingSync();
    }
    if (res.error.code !== 0 && currentErrorCallback) {
      currentErrorCallback(res.error);
    }
    return;
  }

  if (res.status === 204 || !res.data) {
    await publishPresenceTrack(null);
    if (currentStatusCallback) currentStatusCallback(null);
    return;
  }

  const data = res.data;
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
}

export function startSpotifyNowPlayingSync(onUpdate, onError) {
  stopSpotifyNowPlayingSync();
  if (!isSpotifyLinked()) return;

  currentStatusCallback = onUpdate || null;
  currentErrorCallback = onError || null;
  quotaExhausted = false;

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
