// Pictionary & Free-Draw Co-op Game State Manager
import { db } from './firebase.js';
import { doc, onSnapshot, setDoc, updateDoc } from 'firebase/firestore';

const WORD_POOL = [
  // Cozy & Romantic
  { word: 'sunset', cat: 'Cozy' }, { word: 'heart', cat: 'Love' },
  { word: 'moonlight', cat: 'Cozy' }, { word: 'love letter', cat: 'Love' },
  { word: 'candle', cat: 'Cozy' }, { word: 'teddy bear', cat: 'Cozy' },
  { word: 'rose', cat: 'Love' }, { word: 'ring', cat: 'Love' },
  { word: 'fireplace', cat: 'Cozy' }, { word: 'blanket', cat: 'Cozy' },
  { word: 'stargazing', cat: 'Cozy' }, { word: 'hug', cat: 'Love' },
  // Food & Treats
  { word: 'ice cream', cat: 'Food' }, { word: 'pizza', cat: 'Food' },
  { word: 'coffee', cat: 'Food' }, { word: 'cupcake', cat: 'Food' },
  { word: 'donut', cat: 'Food' }, { word: 'strawberry', cat: 'Food' },
  { word: 'cookie', cat: 'Food' }, { word: 'burger', cat: 'Food' },
  { word: 'popcorn', cat: 'Food' }, { word: 'croissant', cat: 'Food' },
  { word: 'sushi', cat: 'Food' }, { word: 'pancakes', cat: 'Food' },
  { word: 'cherry', cat: 'Food' }, { word: 'boba tea', cat: 'Food' },
  { word: 'watermelon', cat: 'Food' }, { word: 'chocolate', cat: 'Food' },
  // Nature & Magic
  { word: 'rainbow', cat: 'Nature' }, { word: 'moon', cat: 'Nature' },
  { word: 'star', cat: 'Nature' }, { word: 'flower', cat: 'Nature' },
  { word: 'tree', cat: 'Nature' }, { word: 'butterfly', cat: 'Nature' },
  { word: 'cloud', cat: 'Nature' }, { word: 'sun', cat: 'Nature' },
  { word: 'mountain', cat: 'Nature' }, { word: 'ocean wave', cat: 'Nature' },
  { word: 'mushroom', cat: 'Nature' }, { word: 'cactus', cat: 'Nature' },
  { word: 'volcano', cat: 'Nature' }, { word: 'snowflake', cat: 'Nature' },
  // Animals
  { word: 'cat', cat: 'Animal' }, { word: 'dog', cat: 'Animal' },
  { word: 'bird', cat: 'Animal' }, { word: 'fish', cat: 'Animal' },
  { word: 'duck', cat: 'Animal' }, { word: 'frog', cat: 'Animal' },
  { word: 'penguin', cat: 'Animal' }, { word: 'panda', cat: 'Animal' },
  { word: 'jellyfish', cat: 'Animal' }, { word: 'owl', cat: 'Animal' },
  { word: 'bunny', cat: 'Animal' }, { word: 'whale', cat: 'Animal' },
  // Fun & Objects
  { word: 'balloon', cat: 'Fun' }, { word: 'gift', cat: 'Fun' },
  { word: 'music', cat: 'Fun' }, { word: 'guitar', cat: 'Fun' },
  { word: 'book', cat: 'Object' }, { word: 'umbrella', cat: 'Object' },
  { word: 'rocket', cat: 'Space' }, { word: 'crown', cat: 'Fun' },
  { word: 'glasses', cat: 'Object' }, { word: 'lightbulb', cat: 'Object' },
  { word: 'clock', cat: 'Object' }, { word: 'camera', cat: 'Object' },
  { word: 'diamond', cat: 'Object' }, { word: 'ship', cat: 'Travel' },
  { word: 'airplane', cat: 'Travel' }, { word: 'car', cat: 'Travel' },
  { word: 'ghost', cat: 'Fun' }, { word: 'headphones', cat: 'Fun' },
  { word: 'cinema', cat: 'Movie' }, { word: 'castle', cat: 'Fantasy' },
  { word: 'hot air balloon', cat: 'Travel' }, { word: 'compass', cat: 'Travel' },
  { word: 'telescope', cat: 'Space' }, { word: 'planet', cat: 'Space' }
];

export const MAX_WRONG_GUESSES = 3;

let gameUnsubscribe = null;

export function initDoodleGame(onStateUpdate) {
  if (gameUnsubscribe) {
    gameUnsubscribe();
  }

  const stateDocRef = doc(db, 'doodleGame', 'state');

  gameUnsubscribe = onSnapshot(stateDocRef, (snap) => {
    if (snap.exists()) {
      const data = snap.data();
      onStateUpdate({
        mode: 'pictionary',
        category: '',
        hintRevealed: false,
        wrongWords: [],
        streak: 0,
        ...data
      });
    } else {
      initializeGameDb();
    }
  });

  return () => {
    if (gameUnsubscribe) {
      gameUnsubscribe();
      gameUnsubscribe = null;
    }
  };
}

function getRandomEntry(excludeWord = '') {
  const filtered = WORD_POOL.filter(item => item.word !== excludeWord);
  return filtered[Math.floor(Math.random() * filtered.length)];
}

async function initializeGameDb() {
  const stateDocRef = doc(db, 'doodleGame', 'state');
  const picked = getRandomEntry();
  try {
    await setDoc(stateDocRef, {
      mode: 'pictionary',
      drawer: 'adam',
      guesser: 'lina',
      word: picked.word,
      category: picked.cat,
      hintRevealed: false,
      wrongWords: [],
      streak: 0,
      status: 'drawing',
      score: { adam: 0, lina: 0 },
      wrongGuesses: 0,
      version: Date.now()
    });
  } catch (err) {
    console.error('Error initializing game state:', err);
  }
}

export async function switchDoodleMode(mode, currentState) {
  const stateDocRef = doc(db, 'doodleGame', 'state');
  try {
    if (mode === 'freedraw') {
      await updateDoc(stateDocRef, {
        mode: 'freedraw',
        freeDrawVersion: currentState?.freeDrawVersion || Date.now()
      });
    } else {
      await updateDoc(stateDocRef, {
        mode: 'pictionary'
      });
    }
  } catch (err) {
    console.error('Error switching doodle mode:', err);
  }
}

export async function startNewGameRound(currentState) {
  const stateDocRef = doc(db, 'doodleGame', 'state');

  const oldDrawer = currentState?.drawer || 'adam';
  const oldGuesser = currentState?.guesser || 'lina';
  const picked = getRandomEntry(currentState?.word);

  try {
    await setDoc(stateDocRef, {
      mode: 'pictionary',
      drawer: oldGuesser,
      guesser: oldDrawer,
      word: picked.word,
      category: picked.cat,
      hintRevealed: false,
      wrongWords: [],
      streak: currentState?.streak || 0,
      status: 'drawing',
      score: currentState?.score || { adam: 0, lina: 0 },
      wrongGuesses: 0,
      version: Date.now(),
      freeDrawVersion: currentState?.freeDrawVersion || Date.now()
    });
  } catch (err) {
    console.error('Error starting new game round:', err);
  }
}

export async function skipCurrentWord(currentState) {
  const stateDocRef = doc(db, 'doodleGame', 'state');
  const picked = getRandomEntry(currentState?.word);
  try {
    await updateDoc(stateDocRef, {
      word: picked.word,
      category: picked.cat,
      hintRevealed: false,
      wrongWords: [],
      wrongGuesses: 0,
      version: Date.now()
    });
  } catch (err) {
    console.error('Error skipping word:', err);
  }
}

export async function revealHint() {
  const stateDocRef = doc(db, 'doodleGame', 'state');
  try {
    await updateDoc(stateDocRef, { hintRevealed: true });
  } catch (err) {
    console.error('Error revealing hint:', err);
  }
}

export async function submitDrawing() {
  const stateDocRef = doc(db, 'doodleGame', 'state');
  try {
    await updateDoc(stateDocRef, { status: 'guessing' });
  } catch (err) {
    console.error('Error submitting drawing:', err);
  }
}

export async function submitGuess(guess, currentState) {
  if (!guess || !currentState) return false;

  const clean = (str) => str.toLowerCase().replace(/[^a-z0-9]/g, '');
  const cleanedGuess = clean(guess);
  const cleanedWord = clean(currentState.word);

  const stateDocRef = doc(db, 'doodleGame', 'state');

  if (cleanedGuess === cleanedWord) {
    const guesser = currentState.guesser;
    const newScore = { ...(currentState.score || { adam: 0, lina: 0 }) };
    newScore[guesser] = (newScore[guesser] || 0) + 1;

    try {
      await updateDoc(stateDocRef, {
        status: 'correct',
        score: newScore,
        streak: (currentState.streak || 0) + 1
      });
      return true;
    } catch (err) {
      console.error('Error updating state to correct guess:', err);
      return false;
    }
  } else {
    const nextWrong = (currentState.wrongGuesses || 0) + 1;
    const wrongWords = [...(currentState.wrongWords || []), guess.trim()].slice(-5);
    try {
      if (nextWrong >= MAX_WRONG_GUESSES) {
        await updateDoc(stateDocRef, {
          status: 'failed',
          wrongGuesses: nextWrong,
          wrongWords,
          streak: 0
        });
      } else {
        await updateDoc(stateDocRef, {
          wrongGuesses: nextWrong,
          wrongWords
        });
      }
    } catch (err) {
      console.error('Error updating wrong guess count:', err);
    }
    return false;
  }
}

export function buildWordHintPattern(word, revealFirst = false) {
  if (!word) return '';
  return word
    .split(' ')
    .map((part, idx) =>
      part
        .split('')
        .map((ch, i) => (revealFirst && idx === 0 && i === 0 ? ch.toUpperCase() : '_'))
        .join(' ')
    )
    .join('   ');
}

export async function resetWholeGame() {
  const stateDocRef = doc(db, 'doodleGame', 'state');
  const picked = getRandomEntry();
  try {
    await setDoc(stateDocRef, {
      mode: 'pictionary',
      drawer: 'adam',
      guesser: 'lina',
      word: picked.word,
      category: picked.cat,
      hintRevealed: false,
      wrongWords: [],
      streak: 0,
      status: 'drawing',
      score: { adam: 0, lina: 0 },
      wrongGuesses: 0,
      version: Date.now(),
      freeDrawVersion: Date.now()
    });
  } catch (err) {
    console.error('Error resetting whole game:', err);
  }
}
