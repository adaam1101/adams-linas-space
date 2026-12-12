// Canvas drawing & Firestore sync module (smooth curves, undo, co-op free draw, PNG export)
import { db } from './firebase.js';
import {
  collection,
  addDoc,
  query,
  where,
  onSnapshot,
  getDocs,
  deleteDoc,
  doc
} from 'firebase/firestore';

let strokesUnsubscribe = null;

// Initialize local drawing event listeners on a canvas
export function initCanvasDrawing(canvas, getDrawingSettings, onStrokeComplete) {
  const ctx = canvas.getContext('2d');
  let isDrawing = false;
  let currentPoints = [];

  function getNormalizedPos(e) {
    const rect = canvas.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    const x = Math.max(0, Math.min(rect.width, clientX - rect.left));
    const y = Math.max(0, Math.min(rect.height, clientY - rect.top));
    return {
      x: x / (rect.width || 1),
      y: y / (rect.height || 1)
    };
  }

  function startDrawing(e) {
    if (e.touches) e.preventDefault();
    const settings = getDrawingSettings();
    if (settings.canDraw === false) return;
    isDrawing = true;
    currentPoints = [getNormalizedPos(e)];
    drawCurrentStrokeLocal(true);
  }

  function draw(e) {
    if (!isDrawing) return;
    if (e.touches) e.preventDefault();

    const pos = getNormalizedPos(e);
    const lastPos = currentPoints[currentPoints.length - 1];
    if (!lastPos || Math.hypot(lastPos.x - pos.x, lastPos.y - pos.y) > 0.0025) {
      currentPoints.push(pos);
      drawCurrentStrokeLocal(false);
    }
  }

  function stopDrawing() {
    if (!isDrawing) return;
    isDrawing = false;

    if (currentPoints.length > 0) {
      const settings = getDrawingSettings();
      onStrokeComplete({
        points: currentPoints,
        color: settings.color,
        width: settings.width,
        isEraser: settings.isEraser || false,
        author: settings.author || ''
      });
    }
    currentPoints = [];
  }

  function drawCurrentStrokeLocal(isNewStroke = false) {
    if (currentPoints.length === 0) return;
    const settings = getDrawingSettings();
    const W = canvas.width;
    const H = canvas.height;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = settings.width * (W / 600);

    if (settings.isEraser) {
      ctx.globalCompositeOperation = 'destination-out';
    } else {
      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = settings.color;
    }

    ctx.beginPath();
    if (isNewStroke || currentPoints.length === 1) {
      const pt = currentPoints[0];
      ctx.moveTo(pt.x * W, pt.y * H);
      ctx.lineTo(pt.x * W + 0.01, pt.y * H + 0.01);
    } else if (currentPoints.length === 2) {
      const p0 = currentPoints[0];
      const p1 = currentPoints[1];
      ctx.moveTo(p0.x * W, p0.y * H);
      ctx.lineTo(p1.x * W, p1.y * H);
    } else {
      const len = currentPoints.length;
      const p0 = currentPoints[len - 3];
      const p1 = currentPoints[len - 2];
      const p2 = currentPoints[len - 1];
      const mid1X = ((p0.x + p1.x) / 2) * W;
      const mid1Y = ((p0.y + p1.y) / 2) * H;
      const mid2X = ((p1.x + p2.x) / 2) * W;
      const mid2Y = ((p1.y + p2.y) / 2) * H;
      ctx.moveTo(mid1X, mid1Y);
      ctx.quadraticCurveTo(p1.x * W, p1.y * H, mid2X, mid2Y);
    }

    ctx.stroke();
    ctx.restore();
  }

  canvas.addEventListener('mousedown', startDrawing);
  canvas.addEventListener('mousemove', draw);
  window.addEventListener('mouseup', stopDrawing);

  canvas.addEventListener('touchstart', startDrawing, { passive: false });
  canvas.addEventListener('touchmove', draw, { passive: false });
  window.addEventListener('touchend', stopDrawing);
  window.addEventListener('touchcancel', stopDrawing);

  return () => {
    canvas.removeEventListener('mousedown', startDrawing);
    canvas.removeEventListener('mousemove', draw);
    window.removeEventListener('mouseup', stopDrawing);
    canvas.removeEventListener('touchstart', startDrawing);
    canvas.removeEventListener('touchmove', draw);
    window.removeEventListener('touchend', stopDrawing);
    window.removeEventListener('touchcancel', stopDrawing);
  };
}

// Smoothly redraw all strokes on canvas using quadratic midpoint interpolation
export function drawStrokes(canvas, strokes) {
  const ctx = canvas.getContext('2d');
  const W = canvas.width;
  const H = canvas.height;

  ctx.clearRect(0, 0, W, H);

  strokes.forEach(stroke => {
    if (!stroke.points || stroke.points.length === 0) return;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = (stroke.width || 4) * (W / 600);

    if (stroke.isEraser) {
      ctx.globalCompositeOperation = 'destination-out';
    } else {
      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = stroke.color || '#ffffff';
    }

    const pts = stroke.points;
    ctx.beginPath();

    if (pts.length === 1) {
      ctx.moveTo(pts[0].x * W, pts[0].y * H);
      ctx.lineTo(pts[0].x * W + 0.01, pts[0].y * H + 0.01);
    } else if (pts.length === 2) {
      ctx.moveTo(pts[0].x * W, pts[0].y * H);
      ctx.lineTo(pts[1].x * W, pts[1].y * H);
    } else {
      ctx.moveTo(pts[0].x * W, pts[0].y * H);
      for (let i = 1; i < pts.length - 1; i++) {
        const midX = ((pts[i].x + pts[i + 1].x) / 2) * W;
        const midY = ((pts[i].y + pts[i + 1].y) / 2) * H;
        ctx.quadraticCurveTo(pts[i].x * W, pts[i].y * H, midX, midY);
      }
      const last = pts[pts.length - 1];
      ctx.lineTo(last.x * W, last.y * H);
    }

    ctx.stroke();
    ctx.restore();
  });
}

// Sync strokes from database matching a specific round version
export function syncIncomingStrokes(version, onStrokesReceived) {
  if (strokesUnsubscribe) {
    strokesUnsubscribe();
    strokesUnsubscribe = null;
  }

  if (!version) return () => {};

  const q = query(
    collection(db, 'doodleStrokes'),
    where('version', '==', version)
  );

  strokesUnsubscribe = onSnapshot(q, (snapshot) => {
    const strokes = [];
    snapshot.forEach(d => {
      strokes.push({ id: d.id, ...d.data() });
    });
    strokes.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    onStrokesReceived(strokes);
  });

  return () => {
    if (strokesUnsubscribe) {
      strokesUnsubscribe();
      strokesUnsubscribe = null;
    }
  };
}

export async function pushStrokeToDb(strokeData, version) {
  try {
    await addDoc(collection(db, 'doodleStrokes'), {
      ...strokeData,
      version,
      createdAt: Date.now()
    });
  } catch (err) {
    console.error('Error saving stroke:', err);
  }
}

export async function undoLastStrokeInDb(strokesList, authorKey = null) {
  if (!Array.isArray(strokesList) || strokesList.length === 0) return false;
  let target = null;
  for (let i = strokesList.length - 1; i >= 0; i--) {
    if (!authorKey || !strokesList[i].author || strokesList[i].author === authorKey) {
      target = strokesList[i];
      break;
    }
  }
  if (!target || !target.id) return false;
  try {
    await deleteDoc(doc(db, 'doodleStrokes', target.id));
    return true;
  } catch (err) {
    console.error('Error undoing stroke:', err);
    return false;
  }
}

export async function clearStrokesInDb(version) {
  if (!version) return;
  try {
    const q = query(
      collection(db, 'doodleStrokes'),
      where('version', '==', version)
    );
    const snap = await getDocs(q);
    const promises = [];
    snap.forEach(d => promises.push(deleteDoc(d.ref)));
    await Promise.all(promises);
  } catch (err) {
    console.error('Error clearing strokes in DB:', err);
  }
}

// Export the drawing on a dark midnight background as a crisp PNG file
export function downloadCanvasAsPng(canvas, filename = 'adam-lina-doodle.png') {
  const temp = document.createElement('canvas');
  temp.width = canvas.width;
  temp.height = canvas.height;
  const tctx = temp.getContext('2d');
  tctx.fillStyle = '#0d0b16';
  tctx.fillRect(0, 0, temp.width, temp.height);
  tctx.drawImage(canvas, 0, 0);

  const link = document.createElement('a');
  link.download = filename;
  link.href = temp.toDataURL('image/png');
  link.click();
}
