import { icon } from './icons';
import { scenarioHref } from './scenario-catalog';

type LibrarySlot = {
  id: string;
  number: string;
  title: string;
  preview: string;
  image: string;
  portrait?: string;
  saved?: { label: string; percent: number; time?: string };
};

function saveCard({ id, number, title, preview, image, portrait, saved }: LibrarySlot) {
  const tag = saved ? 'button' : 'a';
  const attributes = saved ? 'type="button" data-action="open"' : `href="${scenarioHref(id)}"`;
  return `
    <${tag} class="save-card" ${attributes} data-scenario="${id}" aria-labelledby="title-${id}" aria-describedby="meta-${id}">
      <span class="save-art">
        <img class="save-scene" src="${image}" alt="" width="1672" height="941" />
        ${portrait ? `<img class="save-portrait" src="${portrait}" alt="" />` : ''}
      </span>
      <span class="save-copy">
        <span class="save-meta">
          <span class="slot-number">No. ${number}</span>
          ${saved ? `<span class="save-badge">${icon('bookmarkCheck')}セーブ済み</span>` : ''}
        </span>
        <strong class="save-title" id="title-${id}">${title}</strong>
        <span class="save-preview">${preview}</span>
        ${saved ? `<span class="save-meter" style="--progress: ${saved.percent}%" aria-hidden="true"></span>` : ''}
      </span>
      <span class="save-strip" id="meta-${id}">
        <span class="save-status">
          <span class="save-progress">${saved?.label ?? '冒頭から'}</span>
          ${saved?.time ? `<span class="save-time">${saved.time}</span>` : ''}
        </span>
        <span class="load-slot">ロード ${icon('chevronRight')}</span>
      </span>
    </${tag}>`;
}

export function libraryMarkup(slots: readonly LibrarySlot[], controls = '') {
  const label = slots.some(({ saved }) => saved) ? 'セーブデータ' : 'シナリオ';
  return `
    <main class="library" aria-labelledby="library-title">
      <div class="library-backdrop" aria-hidden="true"></div>
      <header class="load-header">
        <div class="load-heading">
          <h1 id="library-title" lang="en">LOAD</h1>
          <p>${label}を選択</p>
        </div>
      </header>
      <div class="save-grid" aria-label="${label}">
        ${slots.map(saveCard).join('')}
      </div>
      <footer class="library-controls">
        <p class="keyboard-help">
          <span class="save-keys-vertical"><kbd>↑</kbd><kbd>↓</kbd></span>
          <span class="save-keys-horizontal"><kbd>←</kbd><kbd>→</kbd></span>
          選択 <kbd class="load-key">Enter</kbd> ロード
        </p>
        <div class="action-group">
          <button class="command" type="button" data-action="title">${icon('chevronLeft')}<span>タイトルへ</span></button>
          ${controls}
        </div>
      </footer>
    </main>`;
}

export function handleLibraryKeys(root: HTMLElement, event: KeyboardEvent, selectSound?: () => void) {
  if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
  const slots = Array.from(root.querySelectorAll<HTMLElement>('.save-card'));
  if (!slots.length) return;
  if (['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(event.key)) {
    event.preventDefault();
    selectSound?.();
    const index = Math.max(0, slots.findIndex((slot) => slot === document.activeElement));
    const direction = event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1 : -1;
    slots[(index + direction + slots.length) % slots.length].focus();
  } else if (event.key === 'Enter' && !event.repeat &&
             !(event.target instanceof Element && event.target.closest('button, input, a, select, textarea'))) {
    event.preventDefault();
    slots[0].click();
  }
}
