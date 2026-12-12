// Real-time chat module for Adam & Lina's Space
import { db } from './firebase.js';
import {
  collection,
  addDoc,
  query,
  orderBy,
  limit,
  onSnapshot,
  serverTimestamp,
  doc,
  setDoc,
  deleteDoc,
  updateDoc
} from 'firebase/firestore';
import { getCurrentUser, getPartnerKey } from './auth.js';

const MESSAGES_LIMIT = 200;
let messagesUnsubscribe = null;
let typingUnsubscribe = null;
let typingTimeout = null;

export function initChat(onMessage, onTyping) {
  destroyChat();

  const messagesQuery = query(
    collection(db, 'messages'),
    orderBy('createdAt', 'desc'),
    limit(MESSAGES_LIMIT)
  );

  messagesUnsubscribe = onSnapshot(messagesQuery, (snapshot) => {
    const messages = [];
    snapshot.forEach((d) => {
      messages.push({ id: d.id, ...d.data() });
    });
    messages.reverse();
    onMessage(messages);
  });

  const partnerKey = getPartnerKey();
  if (partnerKey) {
    typingUnsubscribe = onSnapshot(doc(db, 'typing', partnerKey), (snap) => {
      const data = snap.data();
      onTyping(data?.isTyping || false, partnerKey);
    });
  }
}

export async function sendMessage(text, replyTo = null) {
  const user = getCurrentUser();
  if (!user || !text.trim()) return;

  const msgData = {
    text: text.trim(),
    sender: user.key,
    senderName: user.name,
    createdAt: serverTimestamp(),
    clientTime: Date.now(),
    type: 'text'
  };

  if (replyTo) {
    msgData.replyTo = replyTo;
  }

  await addDoc(collection(db, 'messages'), msgData);
  await setTyping(false);
}

export async function sendVoiceMessage(audioBase64Url, durationSec = 0, replyTo = null) {
  const user = getCurrentUser();
  if (!user || !audioBase64Url) return;

  const msgData = {
    audioUrl: audioBase64Url,
    durationSec,
    sender: user.key,
    senderName: user.name,
    createdAt: serverTimestamp(),
    clientTime: Date.now(),
    type: 'audio'
  };

  if (replyTo) {
    msgData.replyTo = replyTo;
  }

  await addDoc(collection(db, 'messages'), msgData);
}

export async function sendImageMessage(imageDataUrl, caption = '', replyTo = null) {
  const user = getCurrentUser();
  if (!user || !imageDataUrl) return;

  const msgData = {
    imageUrl: imageDataUrl,
    text: caption.trim(),
    sender: user.key,
    senderName: user.name,
    createdAt: serverTimestamp(),
    clientTime: Date.now(),
    type: 'image'
  };

  if (replyTo) {
    msgData.replyTo = replyTo;
  }

  await addDoc(collection(db, 'messages'), msgData);
}

export async function deleteMessage(messageId) {
  const user = getCurrentUser();
  if (!user || !messageId) return;
  await deleteDoc(doc(db, 'messages', messageId));
}

export async function toggleReaction(messageId, currentReactions = {}, emoji) {
  const user = getCurrentUser();
  if (!user) return;

  const newReactions = { ...currentReactions };
  if (newReactions[user.key] === emoji) {
    delete newReactions[user.key];
  } else {
    newReactions[user.key] = emoji;
  }

  await updateDoc(doc(db, 'messages', messageId), {
    reactions: newReactions
  });
}

export async function setTyping(isTyping) {
  const user = getCurrentUser();
  if (!user) return;

  if (typingTimeout) clearTimeout(typingTimeout);

  try {
    if (isTyping) {
      await setDoc(doc(db, 'typing', user.key), { isTyping: true, updatedAt: Date.now() });
      typingTimeout = setTimeout(() => setTyping(false), 3000);
    } else {
      await deleteDoc(doc(db, 'typing', user.key));
    }
  } catch {
    // Non-critical
  }
}

export function destroyChat() {
  if (messagesUnsubscribe) {
    messagesUnsubscribe();
    messagesUnsubscribe = null;
  }
  if (typingUnsubscribe) {
    typingUnsubscribe();
    typingUnsubscribe = null;
  }
  if (typingTimeout) {
    clearTimeout(typingTimeout);
    typingTimeout = null;
  }
}

// Client-side image compression to stay well below Firestore 1MB doc limit
export function compressImageToDataUrl(file, maxDim = 960, quality = 0.78) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image file'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file'));
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);

        let dataUrl = canvas.toDataURL('image/webp', quality);
        if (!dataUrl.startsWith('data:image/webp')) {
          dataUrl = canvas.toDataURL('image/jpeg', quality);
        }
        // If still large (> 320KB), reduce quality
        if (dataUrl.length > 320 * 1024) {
          dataUrl = canvas.toDataURL('image/jpeg', 0.58);
        }
        resolve(dataUrl);
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

export function getMessageTimestampMs(msg) {
  if (msg?.createdAt?.toMillis) return msg.createdAt.toMillis();
  if (typeof msg?.clientTime === 'number') return msg.clientTime;
  if (msg?.createdAt) return new Date(msg.createdAt).getTime();
  return Date.now();
}

export function formatTime(timestamp, fallbackMs = null) {
  if (!timestamp && !fallbackMs) return '';
  const date = timestamp?.toDate
    ? timestamp.toDate()
    : new Date(fallbackMs || timestamp);
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function formatDateDivider(ms) {
  const d = new Date(ms);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);

  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
}
