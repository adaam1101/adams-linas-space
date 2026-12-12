// Shared Movie Watchlist & Cozy Bucket List module (uses room/watchlist)
import { db } from './firebase.js';
import { doc, onSnapshot, setDoc, serverTimestamp } from 'firebase/firestore';
import { getCurrentUser } from './auth.js';

let watchlistUnsubscribe = null;

export function watchWatchlist(callback) {
  if (watchlistUnsubscribe) {
    watchlistUnsubscribe();
    watchlistUnsubscribe = null;
  }

  watchlistUnsubscribe = onSnapshot(doc(db, 'room', 'watchlist'), (snap) => {
    const data = snap.data();
    callback(Array.isArray(data?.items) ? data.items : []);
  });

  return () => {
    if (watchlistUnsubscribe) {
      watchlistUnsubscribe();
      watchlistUnsubscribe = null;
    }
  };
}

export async function addWatchlistItem(currentItems, { title, category = 'Movie', link = '' }) {
  const user = getCurrentUser();
  if (!user || !title.trim()) return;

  const newItem = {
    id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    title: title.trim(),
    category,
    link: link.trim(),
    watched: false,
    lovedBy: [user.key],
    addedBy: user.key,
    addedByName: user.name,
    addedAt: Date.now()
  };

  const nextItems = [newItem, ...(currentItems || [])].slice(0, 60);
  await setDoc(doc(db, 'room', 'watchlist'), {
    items: nextItems,
    updatedAt: serverTimestamp()
  });
}

export async function toggleWatchlistWatched(currentItems, itemId) {
  const nextItems = (currentItems || []).map(item =>
    item.id === itemId ? { ...item, watched: !item.watched } : item
  );
  await setDoc(doc(db, 'room', 'watchlist'), {
    items: nextItems,
    updatedAt: serverTimestamp()
  });
}

export async function toggleWatchlistLove(currentItems, itemId) {
  const user = getCurrentUser();
  if (!user) return;

  const nextItems = (currentItems || []).map(item => {
    if (item.id !== itemId) return item;
    const loved = Array.isArray(item.lovedBy) ? [...item.lovedBy] : [];
    const idx = loved.indexOf(user.key);
    if (idx >= 0) loved.splice(idx, 1);
    else loved.push(user.key);
    return { ...item, lovedBy: loved };
  });

  await setDoc(doc(db, 'room', 'watchlist'), {
    items: nextItems,
    updatedAt: serverTimestamp()
  });
}

export async function removeWatchlistItem(currentItems, itemId) {
  const nextItems = (currentItems || []).filter(item => item.id !== itemId);
  await setDoc(doc(db, 'room', 'watchlist'), {
    items: nextItems,
    updatedAt: serverTimestamp()
  });
}
