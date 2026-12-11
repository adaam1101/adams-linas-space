// Spotify Music Lounge & Personal-Tier Web API Client (OAuth 2.0 PKCE)
// Conforms strictly to Spotify Personal OpenAPI spec (open-api-schema-personal.yaml):
// - Verified endpoints ONLY:
//     GET /v1/me/player/currently-playing
//     GET /v1/me/tracks (Liked Songs, limit <= 50)
//     GET /v1/me/playlists (User Playlists, limit <= 50)
//     GET /v1/playlists/{playlist_id}/items (User-owned Playlist Items)
//     GET /v1/search (Catalog Search, limit <= 10 per type)
// - Minimal scopes ONLY: user-read-currently-playing, user-library-read, playlist-read-private
// - Handles 200, 204, 400, 401 (refresh + re-auth), 403 (allowlist / Premium / scopes),
//   404 (Spotify editorial playlists), and 429 (QUOTA_EXCEEDED stop vs Retry-After)
// - Short in-memory session cache only (never stores user library permanently)
import { db } from './firebase.js';
import { doc, onSnapshot, setDoc, serverTimestamp } from 'firebase/firestore';
import { getCurrentUser } from './auth.js';

const REQUIRED_LIBRARY_SCOPES = ['user-library-read', 'playlist-read-private'];
const SPOTIFY_SCOPES = ['user-read-currently-playing', ...REQUIRED_LIBRARY_SCOPES].join(' ');
const TOKEN_STORAGE_KEY = 'adam_lina_spotify_token';
const VERIFIER_STORAGE_KEY = 'adam_lina_spotify_pkce_verifier';
const CLIENT_ID_STORAGE_KEY = 'adam_lina_spotify_client_id';
const POLL_INTERVAL_MS = 25000;
const MAX_RATE_LIMIT_RETRIES = 2;
const CACHE_TTL_MS = 3 * 60 * 1000; // 3-minute in-memory cache to respect Personal quotas

let roomUnsub = null;
let nowPlayingPollTimer = null;
let retryTimeout = null;
let quotaExhausted = false;
let consecutiveRateLimitRetries = 0;
let lastPublishedTrackKey = null;
let currentStatusCallback = null;
let currentErrorCallback = null;

// Short-lived in-memory response cache (cleared on disconnect / refresh)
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
  // Keep memory footprint tiny
  if (apiCache.size > 40) {
    const oldestKey = apiCache.keys().next().value;
    apiCache.delete(oldestKey);
  }
}

export function clearSpotifySessionCache() {
  apiCache.clear();
}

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

export function formatTrackDuration(ms) {
  const totalSec = Math.max(0, Math.floor((ms || 0) / 1000));
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${min}:${sec < 10 ? '0' : ''}${sec}`;
}

// Public oEmbed lookup for display title & thumbnail when pasting raw Spotify URLs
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
    clearSpotifySessionCache();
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

export function hasSpotifyLibraryScopes() {
  const t = getStoredToken();
  if (!t || !t.scope) return false;
  const granted = new Set(t.scope.split(/\s+/).filter(Boolean));
  return REQUIRED_LIBRARY_SCOPES.every(s => granted.has(s));
}

export async function disconnectSpotifyAccount() {
  stopSpotifyNowPlayingSync();
  localStorage.removeItem(TOKEN_STORAGE_KEY);
  sessionStorage.removeItem(VERIFIER_STORAGE_KEY);
  localStorage.removeItem(VERIFIER_STORAGE_KEY);
  clearSpotifySessionCache();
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

// ─── Unified Spotify Personal Web API Fetcher (handles 200/204/400/401/403/404/429) ───
async function spotifyPersonalGet(pathAndQuery, { allowAuthRetry = true, rateLimitRetries = 0, expectLibraryScope = false } = {}) {
  if (quotaExhausted) {
    return {
      ok: false,
      error: {
        code: 429,
        reason: 'QUOTA_EXCEEDED',
        title: 'Spotify quota reached',
        message: 'Personal app request quota was exceeded. Requests are paused until quota resets.'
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

  let res;
  try {
    res = await fetch(`https://api.spotify.com/v1${pathAndQuery}`, {
      headers: { Authorization: `Bearer ${accessToken}` }
    });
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

  if (res.status === 204) {
    return { ok: true, status: 204, data: null };
  }

  if (res.status === 200) {
    const data = await res.json();
    return { ok: true, status: 200, data };
  }

  // 401: Unauthorized — refresh once; if refresh fails, clear tokens and request re-auth
  if (res.status === 401) {
    if (allowAuthRetry) {
      const refreshed = await refreshAccessToken();
      if (refreshed) {
        return spotifyPersonalGet(pathAndQuery, { allowAuthRetry: false, rateLimitRetries, expectLibraryScope });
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

  // 403: Forbidden — distinguish missing newly-added library scopes vs allowlist / Premium
  if (res.status === 403) {
    const missingScopes = expectLibraryScope && !hasSpotifyLibraryScopes();
    return {
      ok: false,
      error: {
        code: 403,
        needsScopes: missingScopes,
        title: missingScopes ? 'Library permission needed' : 'Spotify access blocked (403)',
        message: missingScopes
          ? 'Reconnect Spotify once to approve Liked Songs and Playlists access.'
          : 'Check that the app owner has Spotify Premium, your email is in User Management (max 5 users), and all scopes were approved.'
      }
    };
  }

  // 404: Not Found (e.g. Spotify-owned editorial playlist on /playlists/{id}/items)
  if (res.status === 404) {
    return {
      ok: false,
      error: {
        code: 404,
        title: 'Unavailable in Personal Web API',
        message: 'Spotify-owned editorial playlists cannot list tracks via Personal API — use Play Playlist to listen in the embed player.'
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
        message: 'Try a shorter or simpler search query.'
      }
    };
  }

  // 429: Too Many Requests — check body reason for QUOTA_EXCEEDED vs Retry-After
  if (res.status === 429) {
    let body = null;
    try { body = await res.json(); } catch { /* ignore */ }
    const reason = body?.error?.reason || body?.reason || '';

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
      return spotifyPersonalGet(pathAndQuery, { allowAuthRetry, rateLimitRetries: rateLimitRetries + 1, expectLibraryScope });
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

  const res = await spotifyPersonalGet(`/search?${params.toString()}`);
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

  const res = await spotifyPersonalGet(`/me/tracks?limit=${safeLimit}&offset=${offset}`, {
    expectLibraryScope: true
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

  const res = await spotifyPersonalGet(`/me/playlists?limit=${safeLimit}&offset=${offset}`, {
    expectLibraryScope: true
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

  const res = await spotifyPersonalGet(
    `/playlists/${encodeURIComponent(playlistId)}/items?limit=${safeLimit}&offset=${offset}&additional_types=track`,
    { expectLibraryScope: true }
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

  const res = await spotifyPersonalGet('/me/player/currently-playing?additional_types=track,episode', {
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

  consecutiveRateLimitRetries = 0;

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
