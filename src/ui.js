// UI Helpers: Toast notifications, custom confirm dialog, image lightbox, theme switcher

const THEME_KEY = 'adam_lina_ambient_theme';

export const THEMES = [
  { id: 'aurora', name: 'Midnight Aurora', swatch: 'linear-gradient(135deg, #a78bfa, #f472b6, #2dd4bf)' },
  { id: 'velvet', name: 'Rose Velvet', swatch: 'linear-gradient(135deg, #fb7185, #c084fc, #f43f5e)' },
  { id: 'ocean', name: 'Starry Ocean', swatch: 'linear-gradient(135deg, #38bdf8, #818cf8, #2dd4bf)' },
  { id: 'ember', name: 'Cozy Candlelight', swatch: 'linear-gradient(135deg, #fbbf24, #fb7185, #f97316)' }
];

export function getSavedTheme() {
  return localStorage.getItem(THEME_KEY) || 'aurora';
}

export function applyTheme(themeId) {
  const valid = THEMES.some(t => t.id === themeId) ? themeId : 'aurora';
  document.documentElement.setAttribute('data-theme', valid);
  localStorage.setItem(THEME_KEY, valid);
  return valid;
}

export function showToast({
  title = '',
  message = '',
  icon = '✨',
  variant = 'default', // 'default' | 'love' | 'online' | 'error' | 'success'
  duration = 3800,
  actionLabel = null,
  onAction = null
} = {}) {
  let container = document.getElementById('toast-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toast-container';
    container.className = 'toast-container';
    document.body.appendChild(container);
  }

  const toast = document.createElement('div');
  toast.className = `toast toast-${variant}`;

  const iconEl = document.createElement('span');
  iconEl.className = 'toast-icon';
  iconEl.textContent = icon;

  const bodyEl = document.createElement('div');
  bodyEl.className = 'toast-body';

  if (title) {
    const titleEl = document.createElement('div');
    titleEl.className = 'toast-title';
    titleEl.textContent = title;
    bodyEl.appendChild(titleEl);
  }
  if (message) {
    const msgEl = document.createElement('div');
    msgEl.className = 'toast-msg';
    msgEl.textContent = message;
    bodyEl.appendChild(msgEl);
  }

  toast.appendChild(iconEl);
  toast.appendChild(bodyEl);

  if (actionLabel && typeof onAction === 'function') {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'toast-action';
    btn.textContent = actionLabel;
    btn.addEventListener('click', () => {
      onAction();
      dismiss();
    });
    toast.appendChild(btn);
  }

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'toast-close';
  closeBtn.innerHTML = '&times;';
  closeBtn.addEventListener('click', dismiss);
  toast.appendChild(closeBtn);

  container.appendChild(toast);

  // Trigger enter transition
  requestAnimationFrame(() => toast.classList.add('show'));

  let timeoutId = setTimeout(dismiss, duration);

  function dismiss() {
    clearTimeout(timeoutId);
    toast.classList.remove('show');
    setTimeout(() => toast.remove(), 280);
  }

  return dismiss;
}

export function showConfirm({
  title = 'Are you sure?',
  message = '',
  confirmText = 'Confirm',
  cancelText = 'Cancel',
  danger = false
} = {}) {
  return new Promise((resolve) => {
    const overlay = document.createElement('div');
    overlay.className = 'custom-modal-overlay show';
    overlay.innerHTML = `
      <div class="custom-modal-card glass-card">
        <h3>${escapeText(title)}</h3>
        <p>${escapeText(message)}</p>
        <div class="custom-modal-actions">
          <button type="button" class="btn-secondary" data-act="cancel">${escapeText(cancelText)}</button>
          <button type="button" class="${danger ? 'btn-danger' : 'btn-primary-sm'}" data-act="confirm">${escapeText(confirmText)}</button>
        </div>
      </div>
    `;

    const cleanup = (result) => {
      overlay.classList.remove('show');
      setTimeout(() => overlay.remove(), 200);
      resolve(result);
    };

    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) cleanup(false);
    });
    overlay.querySelector('[data-act="cancel"]').addEventListener('click', () => cleanup(false));
    overlay.querySelector('[data-act="confirm"]').addEventListener('click', () => cleanup(true));

    document.body.appendChild(overlay);
  });
}

export function openImageLightbox(src, caption = '') {
  const overlay = document.createElement('div');
  overlay.className = 'lightbox-overlay show';
  overlay.innerHTML = `
    <button type="button" class="lightbox-close" aria-label="Close">&times;</button>
    <div class="lightbox-inner">
      <img src="${src}" alt="Shared photo" />
      ${caption ? `<p class="lightbox-caption">${escapeText(caption)}</p>` : ''}
    </div>
  `;

  const close = () => {
    overlay.classList.remove('show');
    setTimeout(() => overlay.remove(), 200);
  };

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay || e.target.classList.contains('lightbox-close')) close();
  });

  const onKey = (e) => {
    if (e.key === 'Escape') {
      document.removeEventListener('keydown', onKey);
      close();
    }
  };
  document.addEventListener('keydown', onKey);
  document.body.appendChild(overlay);
}

export function formatRelativeTime(timestamp, referenceNowMs = Date.now()) {
  if (!timestamp) return 'a while ago';
  const ms = typeof timestamp === 'number'
    ? timestamp
    : (timestamp.toMillis ? timestamp.toMillis() : new Date(timestamp).getTime());
  const diffSec = Math.max(0, Math.floor((referenceNowMs - ms) / 1000));
  if (diffSec < 60) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays === 1) return 'yesterday';
  return `${diffDays}d ago`;
}

export function escapeText(str) {
  const div = document.createElement('div');
  div.textContent = str ?? '';
  return div.innerHTML;
}
