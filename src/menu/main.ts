import '../style.css';
import { mountLibraryShaders } from '../library-shaders';
import { handleLibraryKeys, libraryMarkup } from '../library-view';
import { scenarioCatalog, scenarioId, type ScenarioId } from '../scenario-catalog';
import { changeScreen } from '../screen-transition';
import { titleMarkup } from '../title-view';

const root = document.querySelector<HTMLDivElement>('#app')!;
const motion = matchMedia('(prefers-reduced-motion: reduce)');
let stopShaders: (() => void) | undefined;

const login = document.querySelector<HTMLDialogElement>('.login-dialog')!;
const selection = login.querySelector<HTMLParagraphElement>('#login-selection')!;
const loginStatus = login.querySelector<HTMLParagraphElement>('#login-status')!;
const loginLink = login.querySelector<HTMLAnchorElement>('#login-link')!;
const errors = new Map([
  ['failed', 'ログインできませんでした。もう一度お試しください。'],
  ['denied', 'このGoogleアカウントではログインできません。'],
  ['unavailable', 'ログインの準備中です。時間をおいてお試しください。'],
]);
let opener: HTMLElement | null = null;

function renderTitle(focus = false) {
  stopShaders?.();
  stopShaders = undefined;
  root.innerHTML = titleMarkup();
  if (focus) root.querySelector<HTMLElement>('.title-start')?.focus({ preventScroll: true });
}

function startLibraryShaders() {
  const library = root.querySelector<HTMLElement>('.library');
  if (library) stopShaders = mountLibraryShaders(library, motion);
}

function renderLibrary(focus = false) {
  stopShaders?.();
  root.innerHTML = libraryMarkup(Object.values(scenarioCatalog));
  startLibraryShaders();
  if (focus) root.querySelector<HTMLElement>('.save-card')?.focus({ preventScroll: true });
}

function showLogin(id?: ScenarioId, error = '') {
  selection.hidden = !id;
  selection.textContent = id ? `「${scenarioCatalog[id].title}」を開く` : '';
  loginStatus.textContent = errors.get(error) ?? '';
  loginStatus.hidden = !loginStatus.textContent;
  loginLink.href = '/api/auth/login' + (id ? '?scene=' + id : '');
  loginLink.hidden = error === 'unavailable';
  opener = id ? root.querySelector<HTMLElement>(`.save-card[data-scenario="${id}"]`) : null;
  login.showModal();
}

root.addEventListener('click', (event) => {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0 ||
      !(event.target instanceof Element)) return;
  const button = event.target.closest<HTMLButtonElement>('button[data-action]');
  if (button?.dataset.action === 'select-scenarios') {
    changeScreen(() => renderLibrary(true));
    return;
  }
  if (button?.dataset.action === 'title') {
    changeScreen(() => renderTitle(true));
    return;
  }
  const card = event.target.closest<HTMLElement>('.save-card');
  const id = scenarioId(card?.dataset.scenario);
  if (!id) return;
  event.preventDefault();
  showLogin(id);
});

login.addEventListener('close', () => {
  const url = new URL(location.href);
  url.searchParams.delete('scene');
  url.searchParams.delete('login');
  if (url.href !== location.href) history.replaceState(history.state, '', url);
  opener?.focus({ preventScroll: true });
  opener = null;
});

document.addEventListener('keydown', (event) => {
  if (login.open || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
  if (event.key === 'Escape' && root.querySelector('.save-grid')) {
    event.preventDefault();
    changeScreen(() => renderTitle(true));
  } else {
    handleLibraryKeys(root, event);
  }
});
window.addEventListener('pagehide', () => {
  stopShaders?.();
  stopShaders = undefined;
});
window.addEventListener('pageshow', (event) => {
  if (event.persisted) startLibraryShaders();
});

const query = new URLSearchParams(location.search);
const selected = scenarioId(query.get('scene'));
const loginError = query.get('login') ?? '';
if (selected || errors.has(loginError)) {
  renderLibrary();
  showLogin(selected, loginError);
} else {
  renderTitle();
}
