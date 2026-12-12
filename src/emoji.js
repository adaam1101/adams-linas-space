// Categorized Emoji data and picker for Adam & Lina's Space

export const EMOJI_CATEGORIES = [
  {
    id: 'love',
    icon: '💕',
    label: 'Love',
    emojis: [
      '🥰', '😍', '😘', '💕', '❤️', '💖', '💗', '💓',
      '💞', '💘', '💝', '🫶', '🫂', '💌', '🥺', '🥹',
      '🌹', '💐', '✨', '🌙', '⭐', '🦋', '🧸', '💍'
    ]
  },
  {
    id: 'faces',
    icon: '😊',
    label: 'Faces',
    emojis: [
      '😊', '😂', '🤣', '😅', '😇', '🤩', '🥳', '😎',
      '😏', '😌', '😴', '🤗', '🤔', '🙄', '😮', '😱',
      '😢', '😭', '😤', '🤯', '🙈', '🙉', '🙊', '💀'
    ]
  },
  {
    id: 'movie',
    icon: '🍿',
    label: 'Movie Night',
    emojis: [
      '🍿', '🎬', '🎥', '📺', '🎧', '🎶', '🎵', '🔥',
      '👀', '👻', '🎭', '🕯️', '🛋️', '🏠', '☕', '🧋',
      '🍕', '🍔', '🍫', '🍰', '🧁', '🍪', '🍓', '🍦'
    ]
  },
  {
    id: 'gestures',
    icon: '🙌',
    label: 'Vibes',
    emojis: [
      '👍', '👎', '👏', '🙌', '🤝', '💪', '✌️', '🤞',
      '👋', '🫡', '💯', '🎉', '🎊', '🎈', '🎁', '🏆',
      '🎨', '🖌️', '🌸', '🌺', '🌻', '🌈', '💫', '🌟'
    ]
  }
];

export const EMOJIS = EMOJI_CATEGORIES.flatMap(c => c.emojis);

export function createEmojiPicker(container, onSelect) {
  container.innerHTML = '';

  const tabsRow = document.createElement('div');
  tabsRow.className = 'emoji-tabs';

  const grid = document.createElement('div');
  grid.className = 'emoji-grid';

  let activeCategory = EMOJI_CATEGORIES[0].id;

  function renderCategory(catId) {
    activeCategory = catId;
    const cat = EMOJI_CATEGORIES.find(c => c.id === catId) || EMOJI_CATEGORIES[0];
    tabsRow.querySelectorAll('.emoji-tab-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.cat === catId);
    });
    grid.innerHTML = '';
    cat.emojis.forEach(emoji => {
      const btn = document.createElement('button');
      btn.className = 'emoji-btn';
      btn.textContent = emoji;
      btn.type = 'button';
      btn.addEventListener('click', () => onSelect(emoji));
      grid.appendChild(btn);
    });
  }

  EMOJI_CATEGORIES.forEach(cat => {
    const tab = document.createElement('button');
    tab.type = 'button';
    tab.className = 'emoji-tab-btn';
    tab.dataset.cat = cat.id;
    tab.title = cat.label;
    tab.textContent = cat.icon;
    tab.addEventListener('click', (e) => {
      e.stopPropagation();
      renderCategory(cat.id);
    });
    tabsRow.appendChild(tab);
  });

  container.appendChild(tabsRow);
  container.appendChild(grid);
  renderCategory(activeCategory);
}
