import './style.css';
import { mountAvatar, type Avatar } from './avatar';
import { flower, icon } from './icons';
import { mountLibraryShaders } from './library-shaders';
import { handleLibraryKeys, libraryMarkup } from './library-view';
import { getScenario, scenarios, stageAt, type CharacterExpression, type Line, type Scenario } from './scenarios';
import { changeScreen } from './screen-transition';
import { createSoundtrack, type SoundEffect } from './soundtrack';
import { titleMarkup } from './title-view';
import { typeCaption, typeLine } from './typewriter';
import { connectVoice, voiceConfig, type VoiceConnection } from './voice/client';
import { audioOutputPicker, openMicrophone, routeOutput, stopTracks, supportsOutputSelection } from './voice/devices';
import { DAILY_CALL_LIMIT_MESSAGE, type VoiceEvent } from './voice/protocol';

const root = document.querySelector<HTMLDivElement>('#app')!;
const account = await fetch('/api/auth/session', { cache: 'no-store' }).then(async (response) => {
  if (!response.ok) throw new Error('Account session unavailable');
  return response.json() as Promise<{ id: string; email: string }>;
}).catch((error: unknown) => {
  root.innerHTML = '<main class="username-screen"><form class="username-form" action="/">' +
    '<p role="status">ログイン情報を確認できませんでした。</p><button class="primary-button">ログインに戻る</button></form></main>';
  throw error;
});
const localKey = (key: string) => `${key}.${account.id}`;
const SAVE_KEY = localKey('haru-no-hi.saves.v2');
const OLD_SAVE_KEY = localKey('haru-no-hi.saves.v1');
const OLD_STORY_LENGTH = 7;
const PREF_KEY = localKey('haru-no-hi.preferences.v1');
const USERNAME_KEY = localKey('haru-no-hi.username');
const USERNAME_LIMIT = 32;
const AUTO_START_MS = 2_400;
const AUTO_MIN_READ_MS = 1_500;
const portraits = {
  neutral: '/media/haru/neutral.webp',
  smile: '/media/haru/smile.webp',
  angry: '/media/haru/angry.webp',
  sad: '/media/haru/sad.webp',
  surprised: '/media/haru/surprised.webp',
} satisfies Record<CharacterExpression, string>;
const storySound = import.meta.env.VITE_STORY_SOUND === 'true';
const volumeSettings = ([
  { id: 'volume', key: 'volume', label: '通話の音量' },
  { id: 'music-volume', key: 'musicVolume', label: 'BGMの音量' },
  { id: 'effects-volume', key: 'effectsVolume', label: '効果音の音量' },
] as const).filter(({ key }) => key === 'volume' || storySound);
const controlSounds: Partial<Record<string, SoundEffect | false>> = {
  library: false, previous: false, next: false, save: false, 'toggle-message': false,
  'username-form': false, 'settings-name': false, 'close-modal': 'back', 'cancel-voice': 'back',
};
function readLocal(key: string): unknown {
  try { return JSON.parse(localStorage.getItem(key) ?? 'null'); }
  catch { return null; }
}

function writeLocal(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)); }
  catch { /* Progress still works for the open tab. */ }
}

function usernameValue(value: unknown): string {
  const text = typeof value === 'string' ? value.trim() : '';
  return text.length <= USERNAME_LIMIT ? text : '';
}

const LEGACY_OWNER = 'haru-no-hi.legacy-account';
if (!readLocal(LEGACY_OWNER)) {
  for (const key of ['haru-no-hi.saves.v2', 'haru-no-hi.saves.v1', 'haru-no-hi.preferences.v1', 'haru-no-hi.username']) {
    const value = readLocal(key);
    if (value !== null && readLocal(localKey(key)) === null) writeLocal(localKey(key), value);
  }
  writeLocal(LEGACY_OWNER, account.id);
}
let username = usernameValue(readLocal(USERNAME_KEY));

function speakerName(speaker: NonNullable<Line['speaker']>): string {
  if (speaker === 'ハル') return speaker;
  return username.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function saveUsername(input: HTMLInputElement): boolean {
  const value = usernameValue(input.value);
  input.value = value;
  if (!input.reportValidity()) return false;
  username = value;
  writeLocal(USERNAME_KEY, username);
  return true;
}

function readSaves(fallback?: Record<string, number>): Record<string, number> {
  const stored = readLocal(SAVE_KEY) as Record<string, unknown> | null;
  const legacy = readLocal(OLD_SAVE_KEY) as Record<string, unknown> | null;
  return Object.fromEntries(scenarios.map((scene) => {
    const saved = stored?.[scene.id];
    if (typeof saved === 'number' && Number.isInteger(saved)) {
      return [scene.id, Math.min(scene.lines.length + 1, Math.max(0, saved))];
    }
    const old = legacy?.[scene.id];
    if (fallback?.[scene.id] !== undefined || typeof old !== 'number' || !Number.isInteger(old) || old <= 0) {
      return [scene.id, fallback?.[scene.id] ?? 0];
    }
    if (old >= OLD_STORY_LENGTH) return [scene.id, scene.lines.length + Number(old > OLD_STORY_LENGTH)];
    return [scene.id, Math.max(0, scene.lines.findIndex((line) => line.legacyStep === old))];
  }));
}
let saves = readSaves();
writeLocal(SAVE_KEY, saves);

function volumePreference(value: unknown, fallback: number) {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : fallback;
}

const storedPreferences = readLocal(PREF_KEY) as {
  volume?: number; musicVolume?: number; effectsVolume?: number;
  captions?: boolean; inputDeviceId?: string; outputDeviceId?: string;
} | null;
const prefs = {
  volume: volumePreference(storedPreferences?.volume, 0.82),
  musicVolume: volumePreference(storedPreferences?.musicVolume, 0.5),
  effectsVolume: volumePreference(storedPreferences?.effectsVolume, 0.6),
  captions: storedPreferences?.captions !== false,
  inputDeviceId: typeof storedPreferences?.inputDeviceId === 'string' ? storedPreferences.inputDeviceId : '',
  outputDeviceId: typeof storedPreferences?.outputDeviceId === 'string' ? storedPreferences.outputDeviceId : '',
};
const soundtrack = storySound ? createSoundtrack(prefs) : undefined;
const audioDeviceKinds = ['audioinput', 'audiooutput'] as const;
const audioDevices: Record<(typeof audioDeviceKinds)[number], MediaDeviceInfo[]> = { audioinput: [], audiooutput: [] };
let defaultMicrophoneLabel = '';
let pickedOutput: MediaDeviceInfo | undefined;

type VoiceRun = {
  abort: AbortController;
  phase: 'pending' | 'active' | 'error' | 'closed';
  status: string;
  context?: AudioContext;
  gain?: GainNode;
  input?: MediaStream;
  inputDeviceId?: string;
  inputChange?: Promise<void>;
  setOutputDevice?: ReturnType<typeof routeOutput>;
  connection?: VoiceConnection;
  caption: ReturnType<typeof typeCaption>;
  hasSpoken: boolean;
  muted: boolean;
  frame?: number;
};

let scenario: Scenario | undefined;
let step = 0;
let avatar: Avatar | undefined;
let voice: VoiceRun | undefined;
let modal: HTMLDialogElement | undefined;
let modalOpener: HTMLElement | undefined;
let auto = false;
let autoTimer: number | undefined;
let autoRemaining = 0;
let autoDeadline = 0;
let messageHidden = false;
let saveNoticeTimer: number | undefined;
let typewriter: ReturnType<typeof typeLine>;
let stopLibraryShaders: (() => void) | undefined;
const motionPreference = matchMedia('(prefers-reduced-motion: reduce)');

motionPreference.addEventListener('change', () => { if (motionPreference.matches) typewriter?.reveal(); });

function settingsButton() {
  return `<button class="command" type="button" data-action="settings" title="設定">${icon('settings')}<span>コンフィグ</span></button>`;
}

function showLibrary(markup: string) {
  stopLibraryShaders?.();
  root.innerHTML = markup;
  stopLibraryShaders = mountLibraryShaders(root.querySelector<HTMLElement>('.library')!, motionPreference);
}

function renderTitle(focus = false) {
  stopLibraryShaders?.();
  stopLibraryShaders = undefined;
  soundtrack?.scene('menu');
  soundtrack?.cue();
  syncSoundtrack();
  root.innerHTML = titleMarkup(true);
  if (focus) root.querySelector<HTMLElement>('.title-start')?.focus({ preventScroll: true });
}

function renderUsername() {
  showLibrary(`
    <main class="library username-screen">
      <div class="library-backdrop" aria-hidden="true"></div>
      <form class="username-form" id="username-form">
        <label for="username">Username</label>
        <input id="username" name="username" type="text" autocomplete="nickname" required maxlength="${USERNAME_LIMIT}" autofocus />
        <button type="submit" class="primary-button">はじめる ${icon('chevronRight')}</button>
      </form>
    </main>`);
  root.querySelector<HTMLElement>('#username')?.focus({ preventScroll: true });
}

function renderLibrary(focusId?: string) {
  soundtrack?.scene('menu');
  soundtrack?.cue();
  syncSoundtrack();
  const slots = scenarios.map((scene) => {
    const sceneStep = saves[scene.id];
    const count = scene.lines.length;
    const label = sceneStep === 0 ? '冒頭から' :
      sceneStep === count ? '音声会話から' :
      sceneStep > count ? 'エピローグから' : 'つづきから';
    const percent = Math.min(100, Math.round(sceneStep / count * 100));
    const remaining = scene.lines.slice(sceneStep).reduce((sum, line) => sum + line.autoMs, 0);
    const time = remaining < 60_000 ? '会話まで1分未満' : `会話まで約${Math.round(remaining / 60_000)}分`;
    const preview = sceneStep === 0 ? scene.preview : scene.lines[sceneStep]?.text ??
      (sceneStep === count ? scene.invitation : scene.closing.text);
    const shot = stageAt(scene, sceneStep);
    return {
      id: scene.id, number: scene.number, title: scene.title, preview, image: shot.backdrop.image,
      portrait: shot.character ? portraits[shot.expression] : undefined,
      saved: { label, percent, time: remaining ? time : undefined },
    };
  });
  showLibrary(libraryMarkup(slots, settingsButton()));
  if (focusId) root.querySelector<HTMLElement>(`[data-scenario="${focusId}"]`)?.focus({ preventScroll: true });
}

function openInitialSelection(focusTitle = false) {
  const url = new URL(location.href);
  const selected = getScenario(url.searchParams.get('scene'));
  if (!selected) return renderTitle(focusTitle);

  url.searchParams.delete('scene');
  history.replaceState(history.state, '', url);
  enter(selected);
}

function persist() {
  if (!scenario) return;
  saves = readSaves(saves);
  saves[scenario.id] = step;
  writeLocal(SAVE_KEY, saves);
}

function enter(scene: Scenario) {
  closeModal();
  endVoice();
  stopLibraryShaders?.();
  stopLibraryShaders = undefined;
  avatar?.dispose();
  scenario = scene;
  step = saves[scene.id];
  auto = false;
  messageHidden = false;
  const shot = stageAt(scene, step);
  const portrait = portraits[shot.expression];
  window.scrollTo(0, 0);
  root.innerHTML = `
    <main class="story" aria-label="${scene.title}" data-character="false">
      <div class="scene-backdrops" data-image="${shot.backdrop.image}" aria-hidden="true">
        <img class="scene-photo" src="${shot.backdrop.image}" alt="" />
      </div>
      <div class="avatar" aria-hidden="true">
        <div class="avatar-art">
          <img class="avatar-poster" src="${portrait}" alt="" />
          <canvas class="avatar-source"></canvas>
          <canvas class="avatar-canvas"></canvas>
        </div>
      </div>
      <div class="story-bottom">
        <div class="dialogue-stage">
          <div class="side-portrait" aria-hidden="true"><img src="${portrait}" alt="" /></div>
          <div class="visually-hidden" id="script-announcer" aria-live="polite" aria-atomic="true"></div>
          <section id="dialogue" class="dialogue" aria-label="物語" tabindex="-1"></section>
        </div>
        <div class="conversation-choices" role="group" aria-label="会話の選択肢" hidden>
          <button class="conversation-choice talk-choice" type="button" data-action="talk">${icon('mic')}ハルと話す</button>
          <button class="conversation-choice" type="button" data-action="ending">つづきを読む</button>
        </div>
        <footer class="story-controls" aria-label="物語の操作">
          <span class="save-notice" id="save-notice" role="status"></span>
          <div class="command-list">
            <div class="step-tools">
              <button type="button" class="command command-icon" data-action="previous" aria-label="前へ" title="前へ">${icon('chevronLeft')}</button>
              <button type="button" class="command command-icon" data-action="next" aria-label="次の台詞" title="次の台詞">${icon('chevronRight')}</button>
            </div>
            <button type="button" class="command" data-action="auto" aria-label="オート" aria-pressed="false">${icon('play')}<span>オート</span></button>
            <button type="button" class="command" data-action="save">${icon('bookmark')}<span>セーブ</span></button>
            <button type="button" class="command" data-action="library">${icon('folderOpen')}<span>ロード</span></button>
            <button type="button" class="command" data-action="history">${icon('history')}<span>バックログ</span></button>
            ${settingsButton()}
            <button type="button" class="command command-icon display-toggle" data-action="toggle-message" aria-pressed="false" aria-label="台詞欄を隠す" title="台詞欄を隠す">${icon('eyeOff')}</button>
          </div>
        </footer>
      </div>
    </main>`;
  avatar = mountAvatar(root.querySelector<HTMLElement>('.avatar')!, import.meta.env.VITE_AVATAR_MODEL === 'true');
  const images = new Set(scene.lines.flatMap((line) => [line.backdrop.image, portraits[line.expression]]));
  images.delete(shot.backdrop.image);
  images.delete(portrait);
  for (const src of images) {
    const preload = new Image();
    preload.src = src;
    void preload.decode().catch(() => undefined);
  }
  drawDialogue();
  root.querySelector<HTMLElement>('#dialogue')?.focus();
}

function goToLibrary() {
  const exited = scenario?.id;
  closeModal();
  endVoice();
  syncSoundtrack();
  soundtrack?.effect('back');
  typewriter?.cancel();
  auto = false;
  scheduleAuto();
  clearTimeout(saveNoticeTimer);
  changeScreen(() => {
    avatar?.dispose();
    avatar = undefined;
    scenario = undefined;
    messageHidden = false;
    saves = readSaves(saves);
    renderLibrary(exited);
  });
}

function goToStep(next: number, focus = true) {
  if (!scenario) return;
  step = Math.max(0, Math.min(scenario.lines.length + 1, next));
  persist();
  drawDialogue(focus);
}

function advanceDialogue(): boolean {
  if (typewriter?.reveal()) return true;
  if (!scenario || step >= scenario.lines.length) return false;
  goToStep(step + 1);
  return true;
}

function rewindDialogue() {
  if (step === 0) return;
  soundtrack?.effect('back');
  goToStep(step - 1);
}

function reading(line: Line, total: number) {
  const speaker = line.speaker ? `<span class="speaker ${line.speaker === 'あなた' ? 'speaker-player' : ''}">${speakerName(line.speaker)}</span>` : '<span></span>';
  const next = step === total - 1 ? '会話へ' : '次へ';
  return `
    <div class="dialogue-top">${speaker}</div>
    <p class="dialogue-line" aria-hidden="true">${line.speaker ? '「' + line.text + '」' : line.text}</p>
    <div class="dialogue-actions reading-actions">
      <button class="text-advance" type="button" data-action="next">${next}<i aria-hidden="true"></i></button>
    </div>`;
}

function gate(scene: Scenario) {
  return `
    <div class="dialogue-top"><span class="speaker">ハル</span><span class="gate-tag">${icon('mic')}音声会話</span></div>
    <p class="dialogue-line" aria-hidden="true">「${scene.invitation}」</p>`;
}

function voicePanel(run: VoiceRun) {
  const pending = run.phase === 'pending';
  const active = run.phase === 'active';
  const line = active
    ? `<p class="dialogue-line live-caption" ${prefs.captions ? 'id="voice-caption" aria-label="ハルの字幕"' : 'aria-hidden="true"'}></p>`
    : '<p class="dialogue-line" id="voice-status" role="status"></p>';
  const micButton = `<button class="quiet-button mic-toggle" type="button" data-action="mute" aria-pressed="${run.muted}">${icon(run.muted ? 'micOff' : 'mic')}<span>${run.muted ? 'マイクをオン' : 'ミュート'}</span></button>`;
  return `
    <div class="dialogue-top"><span class="speaker">ハル</span></div>
    ${line}
    <div class="dialogue-actions">
      <div class="action-group">
        ${active ? micButton : ''}
        ${active ? '<p class="voice-status" id="voice-status" role="status"></p>' : ''}
      </div>
      <div class="action-group">
        ${pending
          ? '<button class="quiet-button" type="button" data-action="cancel-voice">キャンセル</button>'
          : active
            ? `<button class="primary-button" type="button" data-action="ending">会話を終える${icon('arrowRight')}</button>`
            : `<button class="quiet-button" type="button" data-action="ending">つづきを読む</button>
               <button class="primary-button" type="button" data-action="talk">${icon('mic')}もう一度つなぐ</button>`}
      </div>
    </div>`;
}

function ending(scene: Scenario) {
  return `
    <div class="dialogue-top"><span class="speaker speaker-narration">エピローグ</span>${flower}</div>
    <p class="dialogue-line" aria-hidden="true">${scene.closing.text}</p>
    <div class="dialogue-actions">
      <button class="quiet-button" type="button" data-action="restart">最初から読む</button>
      <button class="primary-button" type="button" data-action="library">シナリオ選択へ${icon('arrowRight')}</button>
    </div>`;
}

function showBackdrop(story: HTMLElement, image: string) {
  const deck = story.querySelector<HTMLElement>('.scene-backdrops')!;
  if (deck.dataset.image === image) return;
  deck.dataset.image = image;
  const next = new Image();
  next.className = 'scene-photo';
  next.alt = '';
  next.src = image;

  const reveal = () => {
    if (!deck.isConnected || deck.dataset.image !== image) return;
    const previous = deck.lastElementChild;
    if (deck.childElementCount > 1) deck.firstElementChild?.remove();
    next.addEventListener('animationend', () => previous?.remove(), { once: true });
    deck.append(next);
  };
  if (next.complete && next.naturalWidth > 0) reveal();
  else next.addEventListener('load', reveal, { once: true });
}

function drawDialogue(focus = false) {
  if (!scenario) return;
  const dialogue = root.querySelector<HTMLElement>('#dialogue')!;
  const count = scenario.lines.length;
  const line = scenario.lines[step];
  const isGate = step === count;
  const isEnding = step > count;
  const story = root.querySelector<HTMLElement>('.story')!;
  const shot = stageAt(scenario, step);
  const phase = isEnding ? 'ending' : isGate ? voice?.phase ?? 'gate' : 'reading';
  soundtrack?.scene(scenario.music, shot.ambience);
  syncSoundtrack();
  story.dataset.character = String(shot.character);
  story.dataset.framing = shot.framing;
  story.dataset.mode = isGate ? 'conversation' : isEnding ? 'ending' : 'reading';
  story.dataset.speaker = isGate || line?.speaker === 'ハル' ? 'haru' : '';
  story.querySelector<HTMLElement>('.conversation-choices')!.hidden = phase !== 'gate';
  showBackdrop(story, shot.backdrop.image);
  const changed = dialogue.dataset.step !== String(step) || dialogue.dataset.phase !== phase;
  if (changed) {
    const portrait = portraits[shot.expression];
    for (const image of story.querySelectorAll<HTMLImageElement>('.avatar-poster, .side-portrait img')) {
      if (image.getAttribute('src') !== portrait) image.src = portrait;
    }
    avatar?.cue(line?.motion ?? (phase === 'gate' ? 'tilt' : undefined), phase === 'active');
    soundtrack?.cue(isEnding ? scenario.closing.effect : line?.effect);
  }
  dialogue.dataset.step = String(step);
  dialogue.dataset.phase = phase;
  const content = isEnding ? ending(scenario) : isGate ? (voice ? voicePanel(voice) : gate(scenario)) : reading(line, count);
  typewriter?.cancel();
  typewriter = undefined;
  dialogue.innerHTML = `<div class="dialogue-content">${content}</div>`;
  voice?.caption.attach(dialogue.querySelector<HTMLElement>('#voice-caption'));
  const text = dialogue.querySelector<HTMLElement>('.dialogue-line');
  if (changed) {
    pauseAuto();
    root.querySelector('#script-announcer')!.textContent = text?.textContent ?? '';
    if (text && !motionPreference.matches) {
      typewriter = typeLine(text, () => {
        typewriter = undefined;
        scheduleAuto();
      });
    }
    autoRemaining = line ? Math.max(AUTO_MIN_READ_MS, line.autoMs - (typewriter?.duration ?? 0)) : 0;
  }
  updateStoryControls(story);
  updateVoiceText();
  if (focus && !modal && !messageHidden) dialogue.focus({ preventScroll: true });
}

function updateStoryControls(story: HTMLElement) {
  const reading = Boolean(scenario?.lines[step]);
  if (!reading || messageHidden) auto = false;
  const toolbar = story.querySelector<HTMLElement>('.command-list')!;
  const autoButton = toolbar.querySelector<HTMLButtonElement>('[data-action="auto"]')!;
  autoButton.disabled = !reading || messageHidden;
  autoButton.setAttribute('aria-pressed', String(auto));
  autoButton.querySelector('span')!.textContent = auto ? 'オート中' : 'オート';
  toolbar.querySelector<HTMLButtonElement>('[data-action="previous"]')!.disabled = !reading || step === 0 || messageHidden;
  toolbar.querySelector<HTMLButtonElement>('[data-action="next"]')!.disabled = !reading || messageHidden;
  toolbar.querySelector<HTMLButtonElement>('[data-action="toggle-message"]')!.disabled = voice?.phase === 'pending' || voice?.phase === 'active';
  scheduleAuto();
}

function pauseAuto() {
  if (autoTimer === undefined) return;
  clearTimeout(autoTimer);
  autoTimer = undefined;
  autoRemaining = Math.max(0, autoDeadline - performance.now());
}

function canAutoAdvance() {
  return auto && Boolean(scenario?.lines[step]) && !typewriter && !modal?.open && !document.hidden;
}

function scheduleAuto() {
  if (!canAutoAdvance()) {
    pauseAuto();
    return;
  }
  if (autoTimer !== undefined) return;
  autoDeadline = performance.now() + autoRemaining;
  autoTimer = window.setTimeout(() => {
    autoTimer = undefined;
    autoRemaining = 0;
    if (canAutoAdvance()) goToStep(step + 1, false);
  }, autoRemaining);
}

function toggleMessage() {
  if (voice?.phase === 'pending' || voice?.phase === 'active') return;
  const story = root.querySelector<HTMLElement>('.story');
  if (!story) return;
  const button = story.querySelector<HTMLButtonElement>('[data-action="toggle-message"]')!;
  messageHidden = !messageHidden;
  soundtrack?.effect(messageHidden ? 'back' : 'select');
  story.dataset.messageHidden = String(messageHidden);
  story.querySelector<HTMLElement>('.dialogue-stage')!.inert = messageHidden;
  const label = messageHidden ? '台詞欄を表示' : '台詞欄を隠す';
  button.innerHTML = icon(messageHidden ? 'eye' : 'eyeOff');
  button.setAttribute('aria-label', label);
  button.setAttribute('aria-pressed', String(messageHidden));
  button.title = label;
  (messageHidden ? button : story.querySelector<HTMLElement>('#dialogue'))?.focus({ preventScroll: true });
  updateStoryControls(story);
}

function saveNow() {
  persist();
  soundtrack?.effect('save');
  const notice = root.querySelector<HTMLElement>('#save-notice');
  if (!notice) return;
  clearTimeout(saveNoticeTimer);
  notice.textContent = 'セーブしました';
  saveNoticeTimer = window.setTimeout(() => { notice.textContent = ''; }, 2_300);
}

function updateVoiceText() {
  if (!voice) return;
  const text = root.querySelector<HTMLElement>('#voice-status');
  if (text) text.textContent = voice.status;
}

function syncSoundtrack() {
  const inConversation = voice?.phase === 'pending' || voice?.phase === 'active';
  const mode = inConversation ? 'conversation' : 'normal';
  soundtrack?.setPlaybackMode(document.hidden ? 'hidden' : mode);
}

function releaseAudio(run: VoiceRun) {
  run.abort.abort();
  run.caption.attach(null);
  stopTracks(run.input);
  if (run.frame !== undefined) cancelAnimationFrame(run.frame);
  if (run.context && run.context.state !== 'closed') void run.context.close().catch(() => undefined);
  run.context = undefined;
  run.gain = undefined;
  run.input = undefined;
  run.setOutputDevice = undefined;
  avatar?.level(0);
}

function endVoice() {
  if (!voice) return;
  releaseAudio(voice);
  voice = undefined;
}

function listeningStatus(run: VoiceRun) {
  if (run.muted) return 'マイクはミュート中です';
  return run.hasSpoken ? '通話中' : '接続済み・ハルの応答待ち';
}

function displayVoiceEvent(run: VoiceRun, update: VoiceEvent) {
  if (run !== voice || run.abort.signal.aborted) return;
  switch (update.type) {
    case 'status':
      run.status = update.message;
      break;
    case 'ready':
      run.phase = 'active';
      run.status = listeningStatus(run);
      drawDialogue(true);
      run.connection?.setMuted(run.muted);
      break;
    case 'text':
      if (prefs.captions) run.caption.append(update.text);
      return;
    case 'error':
    case 'closed':
      run.phase = update.type;
      run.status = update.message;
      releaseAudio(run);
      drawDialogue(true);
      break;
  }
  updateVoiceText();
}

function readOutput(run: VoiceRun, analyser: AnalyserNode) {
  const samples = new Float32Array(analyser.fftSize);
  let speaking = false;
  let filtered = 0;
  const frame = () => {
    if (run !== voice || run.abort.signal.aborted) return;
    analyser.getFloatTimeDomainData(samples);
    const rms = Math.sqrt(samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length);
    const level = Math.min(1, Math.max(0, (rms - 0.009) * 10));
    filtered += (level - filtered) * 0.36;
    avatar?.level(filtered);
    if (run.phase === 'active' && (speaking ? filtered < 0.045 : filtered > 0.12)) {
      speaking = !speaking;
      if (speaking) run.hasSpoken = true;
      run.status = speaking ? 'ハルが話しています' : listeningStatus(run);
      updateVoiceText();
    }
    run.frame = requestAnimationFrame(frame);
  };
  frame();
}

function friendlyError(error: unknown): string {
  if (error instanceof DOMException) {
    if (error.name === 'NotAllowedError' || error.name === 'SecurityError') return 'ブラウザでマイクへのアクセスを許可してください。';
    if (error.name === 'NotFoundError' || error.name === 'NotReadableError') return '使えるマイクが見つかりませんでした。接続を確認してください。';
    if (error.name === 'OverconstrainedError') return '選んだマイクが見つかりません。コンフィグでマイクを選び直してください。';
  }
  return error instanceof Error ? error.message : '音声会話を開始できませんでした。';
}

function useMicrophone(run: VoiceRun, stream: MediaStream, deviceId: string) {
  const previous = run.input;
  run.input = stream;
  run.inputDeviceId = deviceId;
  for (const track of stream.getAudioTracks()) {
    track.enabled = run.phase === 'active' && !run.muted;
    track.addEventListener('ended', () => {
      if (run.input === stream) displayVoiceEvent(run, { type: 'error', message: 'マイクとの接続が切れました。' });
    }, { once: true });
  }
  stopTracks(previous);
}

function changeMicrophone(run: VoiceRun, deviceId: string): Promise<void> {
  const previous = run.inputChange?.catch(() => undefined) ?? Promise.resolve();
  const change = previous.then(async () => {
    const connection = run.connection;
    if (!connection || run.abort.signal.aborted || run.inputDeviceId === deviceId) return;
    const stream = await openMicrophone(deviceId);
    try {
      if (run.abort.signal.aborted) return;
      await connection.replaceInput(stream);
      if (!run.abort.signal.aborted) useMicrophone(run, stream, deviceId);
    } finally {
      if (run.input !== stream) stopTracks(stream);
    }
  });
  run.inputChange = change;
  return change;
}

async function talk(activatedAudio?: AudioContext) {
  if (!scenario || step !== scenario.lines.length || voice?.phase === 'pending' || voice?.phase === 'active') {
    if (activatedAudio) void activatedAudio.close().catch(() => undefined);
    return;
  }
  endVoice();
  const current = scenario;
  const run: VoiceRun = {
    phase: 'pending', status: '音声会話の準備をしています…',
    abort: new AbortController(), hasSpoken: false, muted: false, caption: typeCaption(motionPreference),
  };
  voice = run;
  drawDialogue(true);

  try {
    run.context = activatedAudio;
    if (!navigator.mediaDevices?.getUserMedia || typeof AudioContext === 'undefined') {
      throw new Error('このブラウザからマイクを使えません。HTTPS で開いてください。');
    }
    const context = activatedAudio ?? new AudioContext({ latencyHint: 'interactive' });
    run.context = context;
    void context.resume().catch(() => undefined);
    const signal = run.abort.signal;
    const config = await voiceConfig(signal);
    if (!config.available) throw new Error('音声会話の接続先が設定されていません。');
    if (config.inUse) throw new Error('このアカウントで通話中です。先にもう一方の通話を終了してください。');
    if (config.dailyRemainingMs <= 0) {
      throw new Error(DAILY_CALL_LIMIT_MESSAGE);
    }

    run.status = 'マイクへのアクセスを待っています…';
    updateVoiceText();
    const inputDeviceId = prefs.inputDeviceId;
    const input = await openMicrophone(inputDeviceId);
    if (run.abort.signal.aborted) {
      stopTracks(input);
      return;
    }
    useMicrophone(run, input, inputDeviceId);
    const analyser = context.createAnalyser();
    analyser.fftSize = 512;
    const gain = context.createGain();
    gain.gain.value = prefs.volume;
    analyser.connect(gain);
    run.gain = gain;
    run.setOutputDevice = routeOutput(context, gain, run.abort.signal);
    if (prefs.outputDeviceId && supportsOutputSelection()) {
      try { await run.setOutputDevice(prefs.outputDeviceId); }
      catch { throw new Error('設定した出力先を使えません。コンフィグで出力先を選び直してください。'); }
    }
    if (run.abort.signal.aborted) return;
    run.status = '対話モデルに接続しています…';
    updateVoiceText();
    readOutput(run, analyser);
    run.connection = await connectVoice(config.transport, {
      scenarioId: current.id, input, context, output: analyser, signal,
      event: (event) => displayVoiceEvent(run, event),
    });
    if (signal.aborted) return;
    if (run.phase === 'active') run.connection.setMuted(run.muted);
    if (prefs.inputDeviceId !== inputDeviceId) {
      await changeMicrophone(run, prefs.inputDeviceId).catch((error) => {
        if (run.abort.signal.aborted) return;
        run.status = friendlyError(error);
        updateVoiceText();
      });
    }
  } catch (error) {
    displayVoiceEvent(run, { type: 'error', message: friendlyError(error) });
  }
}

function openModal(title: string, content: string) {
  closeModal();
  modalOpener = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
  const dialog = document.createElement('dialog');
  dialog.className = 'modal';
  dialog.setAttribute('aria-labelledby', 'modal-title');
  dialog.innerHTML = `
    <div class="modal-heading"><h2 id="modal-title">${title}</h2>
      <button class="quiet-button icon-button" type="button" data-action="close-modal" aria-label="閉じる">${icon('x')}</button></div>
    ${content}`;
  root.append(dialog);
  modal = dialog;
  dialog.addEventListener('close', () => {
    dialog.remove();
    if (modal !== dialog) return;
    modal = undefined;
    modalOpener?.focus({ preventScroll: true });
    modalOpener = undefined;
    scheduleAuto();
  });
  dialog.showModal();
  dialog.addEventListener('cancel', () => soundtrack?.effect('back'), { once: true });
  scheduleAuto();
  return dialog;
}

function closeModal() {
  if (!modal?.open) return;
  modal.close();
  scheduleAuto();
}

function isSpecificDevice(device: MediaDeviceInfo) {
  return Boolean(device.deviceId && device.deviceId !== 'default');
}

function populateDeviceSelect(select: HTMLSelectElement, devices: MediaDeviceInfo[], selected: string, canSelect = true) {
  const microphone = select.id === 'settings-microphone';
  const defaultDevice = devices.find((device) => !isSpecificDevice(device) && device.label);
  const defaultLabel = defaultDevice?.label.replace(/^(?:default|既定|デフォルト)\s*[-–—:：]\s*/i, '') || (microphone ? defaultMicrophoneLabel : '');
  const options = (canSelect ? devices.filter(isSpecificDevice) : []).map((device, index) => new Option(
    device.label || (microphone ? 'マイク ' : '出力先 ') + (index + 1), device.deviceId,
  ));
  const defaultOption = new Option(defaultLabel ? `システム既定（${defaultLabel}）` : 'システム既定', '');
  if (selected && !options.some((option) => option.value === selected)) {
    options.push(new Option('保存済みのデバイス', selected));
  }
  select.replaceChildren(defaultOption, ...options);
  select.value = selected;
}

function openSettings() {
  const media = navigator.mediaDevices;
  const canCapture = Boolean(media?.getUserMedia);
  const outputAvailable = supportsOutputSelection();
  const pickOutput = outputAvailable ? audioOutputPicker() : undefined;
  const dialog = openModal('設定', `
    <form class="settings-account" method="post" action="/api/auth/logout" aria-label="アカウント">
      <span id="settings-account-email"></span>
      <button class="quiet-button" type="submit">ログアウト</button>
    </form>
    <form class="settings-field" id="settings-name">
      <label for="settings-username">Username</label>
      <div class="settings-name-row">
        <input id="settings-username" type="text" autocomplete="nickname" required maxlength="${USERNAME_LIMIT}" />
        <button type="submit" class="primary-button">保存</button>
      </div>
    </form>
    <div class="settings-field">
      <label for="settings-microphone">${icon('mic')}マイク</label>
      <select id="settings-microphone" ${canCapture ? '' : 'disabled'}></select>
    </div>
    <div class="settings-field">
      <label for="settings-output">${icon('volume')}音声の出力先</label>
      <select id="settings-output" ${outputAvailable ? '' : 'disabled'}></select>
      ${outputAvailable ? '' : '<p class="device-hint">出力先は端末のサウンド設定で変更できます。</p>'}
    </div>
    <p class="device-hint" id="device-detection-hint" aria-live="polite"></p>
    <div class="settings-device-actions">
      ${canCapture ? '<button type="button" class="quiet-button" id="show-devices" aria-describedby="device-detection-hint">マイクを許可して一覧を表示</button>' : ''}
      ${pickOutput ? '<button type="button" class="quiet-button" id="choose-output">出力先を選択…</button>' : ''}
    </div>
    ${volumeSettings.map(({ id, key, label }) => {
      const value = Math.round(prefs[key] * 100);
      return `<label class="settings-row" for="${id}">
        <span>${icon('volume')}${label}</span><output for="${id}">${value}%</output>
      </label>
      <input id="${id}" type="range" min="0" max="100" value="${value}" />`;
    }).join('')}
    <label class="settings-row captions-option">
      <span>通話の字幕</span><input type="checkbox" id="captions" ${prefs.captions ? 'checked' : ''} />
    </label>
    <p class="settings-status" role="status"></p>
    <p class="audio-credits"><a href="/third-party-licenses.txt" target="_blank" rel="noopener">音素材のクレジット</a></p>`);
  const status = dialog.querySelector<HTMLElement>('.settings-status')!;
  dialog.querySelector('#settings-account-email')!.textContent = account.email;
  dialog.querySelector('.settings-account')!.addEventListener('submit', endVoice);
  const name = dialog.querySelector<HTMLInputElement>('#settings-username')!;
  name.value = username;
  dialog.querySelector('#settings-name')!.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!saveUsername(name)) return;
    soundtrack?.effect('save');
    const player = root.querySelector<HTMLElement>('.speaker-player');
    if (player) player.textContent = username;
    status.textContent = 'Username を保存しました。';
  });

  const microphone = dialog.querySelector<HTMLSelectElement>('#settings-microphone')!;
  const output = dialog.querySelector<HTMLSelectElement>('#settings-output')!;
  const showDevices = dialog.querySelector<HTMLButtonElement>('#show-devices');
  const chooseOutput = dialog.querySelector<HTMLButtonElement>('#choose-output');
  const hint = dialog.querySelector<HTMLElement>('#device-detection-hint')!;
  const watch = new AbortController();
  let microphoneBusy = false;
  let outputBusy = false;
  let permission: PermissionStatus | undefined;
  let scan = 0;

  function paintDevices() {
    const { audioinput: inputs, audiooutput: listedOutputs } = audioDevices;
    const outputs = pickedOutput && !listedOutputs.some((device) => device.deviceId === pickedOutput?.deviceId)
      ? [...listedOutputs, pickedOutput] : listedOutputs;
    if (!microphoneBusy) populateDeviceSelect(microphone, inputs, prefs.inputDeviceId, canCapture);
    if (!outputBusy) populateDeviceSelect(output, outputs, outputAvailable ? prefs.outputDeviceId : '', outputAvailable);
    const microphoneKnown = Boolean(defaultMicrophoneLabel) || inputs.some((device) => device.label || isSpecificDevice(device));
    if (showDevices && !showDevices.disabled) {
      showDevices.textContent = microphoneKnown || permission?.state === 'granted'
        ? '音声デバイスを再検出' : 'マイクを許可して一覧を表示';
    }
    if (!canCapture) {
      hint.textContent = isSecureContext ? 'このブラウザではマイクを使えません。' : 'HTTPS または localhost で開くとマイクを使えます。';
    } else if (permission?.state === 'denied') {
      hint.textContent = 'ブラウザのサイト設定でマイクを許可すると、機器を検出できます。';
    } else if (!microphoneKnown) {
      hint.textContent = permission?.state === 'granted'
        ? 'マイクを接続して、音声デバイスを再検出してください。'
        : 'マイクを許可すると、ブラウザが検出したマイクと出力先を表示できます。';
    } else {
      hint.textContent = '';
    }
  }

  async function refreshDevices(liveMicrophone = false) {
    const request = ++scan;
    try {
      const devices = await media?.enumerateDevices?.() ?? [];
      if (!dialog.open || request !== scan) return false;
      for (const kind of audioDeviceKinds) {
        const available = devices.filter((device) => device.kind === kind);
        // Some browsers return anonymous defaults again when the temporary mic is released.
        if (liveMicrophone || available.some((device) => device.label || isSpecificDevice(device)) ||
            (!available.length && permission?.state === 'granted')) {
          audioDevices[kind] = available;
        }
      }
      if (permission?.state === 'denied') {
        audioDevices.audioinput = [];
        defaultMicrophoneLabel = '';
      }
      paintDevices();
      return true;
    } catch {
      if (dialog.open && request === scan) status.textContent = 'デバイス一覧を取得できませんでした。';
      return false;
    }
  }

  const refreshIfVisible = () => {
    if (dialog.open && !document.hidden && !showDevices?.disabled) void refreshDevices(Boolean(voice?.input));
  };
  dialog.addEventListener('close', () => watch.abort(), { once: true });
  media?.addEventListener('devicechange', refreshIfVisible, { signal: watch.signal });
  document.addEventListener('visibilitychange', refreshIfVisible, { signal: watch.signal });
  paintDevices();
  refreshIfVisible();
  void navigator.permissions?.query({ name: 'microphone' }).then((state) => {
    if (!dialog.open) return;
    permission = state;
    const checkPermission = () => {
      if (state.state === 'denied') {
        audioDevices.audioinput = [];
        audioDevices.audiooutput = [];
        defaultMicrophoneLabel = '';
      }
      paintDevices();
      refreshIfVisible();
    };
    state.addEventListener('change', checkPermission, { signal: watch.signal });
    checkPermission();
  }, () => undefined);

  showDevices?.addEventListener('click', async () => {
    showDevices.disabled = true;
    showDevices.textContent = '検出中…';
    status.textContent = '';
    let temporary: MediaStream | undefined;
    try {
      if (!voice?.input) temporary = await openMicrophone();
      if (!dialog.open) return;
      const track = (temporary ?? voice?.input)?.getAudioTracks()[0];
      if (track && (temporary || !voice?.inputDeviceId)) defaultMicrophoneLabel = track.label;
      if (await refreshDevices(Boolean(track))) status.textContent = '音声デバイスの一覧を更新しました。';
    } catch (error) {
      status.textContent = friendlyError(error);
    } finally {
      stopTracks(temporary);
      showDevices.disabled = false;
      if (dialog.open) paintDevices();
    }
  });

  microphone.addEventListener('change', async () => {
    const deviceId = microphone.value;
    microphoneBusy = microphone.disabled = true;
    try {
      if (voice?.connection) await changeMicrophone(voice, deviceId);
      prefs.inputDeviceId = deviceId;
      writeLocal(PREF_KEY, prefs);
      status.textContent = 'マイクの設定を保存しました。';
    } catch (error) {
      microphone.value = prefs.inputDeviceId;
      status.textContent = friendlyError(error);
    } finally {
      microphoneBusy = microphone.disabled = false;
      refreshIfVisible();
    }
  });

  async function saveOutput(selection: () => Promise<string>) {
    outputBusy = output.disabled = true;
    if (chooseOutput) chooseOutput.disabled = true;
    try {
      const deviceId = await selection();
      await soundtrack?.setOutputDevice(deviceId);
      try {
        await voice?.setOutputDevice?.(deviceId);
      } catch (error) {
        await soundtrack?.setOutputDevice(prefs.outputDeviceId).catch(() => undefined);
        throw error;
      }
      prefs.outputDeviceId = deviceId;
      writeLocal(PREF_KEY, prefs);
      status.textContent = '出力先の設定を保存しました。';
    } catch {
      output.value = prefs.outputDeviceId;
      status.textContent = '選んだ出力先を設定できませんでした。';
    } finally {
      outputBusy = output.disabled = false;
      if (chooseOutput) chooseOutput.disabled = false;
      refreshIfVisible();
    }
  }

  output.addEventListener('change', () => {
    const id = output.value;
    void saveOutput(() => Promise.resolve(id));
  });
  chooseOutput?.addEventListener('click', () => {
    void saveOutput(async () => {
      pickedOutput = await pickOutput!();
      return pickedOutput.deviceId;
    });
  });

  const captions = dialog.querySelector<HTMLInputElement>('#captions')!;
  for (const { id, key } of volumeSettings) {
    const slider = dialog.querySelector<HTMLInputElement>('#' + id)!;
    const value = dialog.querySelector<HTMLOutputElement>(`output[for="${id}"]`)!;
    slider.addEventListener('input', () => {
      prefs[key] = Number(slider.value) / 100;
      value.textContent = slider.value + '%';
      if (key === 'volume') {
        if (voice?.gain && voice.context) voice.gain.gain.setTargetAtTime(prefs.volume, voice.context.currentTime, 0.03);
      } else soundtrack?.updateVolumes();
      writeLocal(PREF_KEY, prefs);
    });
    if (key === 'effectsVolume') slider.addEventListener('change', () => soundtrack?.effect('select'));
  }
  captions.addEventListener('change', () => {
    prefs.captions = captions.checked;
    soundtrack?.effect('select');
    writeLocal(PREF_KEY, prefs);
    if (voice) drawDialogue();
  });
}

function openHistory() {
  if (!scenario) return;
  const lines: Line[] = scenario.lines.slice(0, step + 1);
  if (step >= scenario.lines.length) lines.push({ speaker: 'ハル', text: scenario.invitation });
  if (step > scenario.lines.length) lines.push(scenario.closing);
  const log = lines.map((line) => `<li>${line.speaker ? '<strong>' + speakerName(line.speaker) + '</strong>' : ''}<p>${line.text}</p></li>`).join('');
  const dialog = openModal('バックログ', `<ol class="history-list">${log}</ol>`);
  const list = dialog.querySelector('.history-list')!;
  list.scrollTop = list.scrollHeight;
}

root.addEventListener('submit', (event) => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement) || form.id !== 'username-form') return;
  event.preventDefault();
  const input = form.querySelector<HTMLInputElement>('#username')!;
  if (!saveUsername(input)) return;
  soundtrack?.effect('select');
  changeScreen(() => openInitialSelection(true));
});

function unlockSoundtrack(event: Event) {
  if (event.isTrusted) soundtrack?.unlock();
}

root.addEventListener('click', (event) => {
  unlockSoundtrack(event);
  if (!(event.target instanceof Element)) return;
  const button = event.target.closest<HTMLButtonElement>('button');
  if (!button || button.disabled) return;
  const action = button.dataset.action ?? button.form?.id ?? '';
  const sound = controlSounds[action] ?? 'select';
  if (sound) soundtrack?.effect(sound);
}, { capture: true });
document.addEventListener('keydown', unlockSoundtrack, { capture: true });

root.addEventListener('click', (event) => {
  if (!(event.target instanceof Element)) return;
  const button = event.target.closest<HTMLButtonElement>('button[data-action]');
  if (!button) {
    if (messageHidden && event.target.closest('.story')) toggleMessage();
    else if (event.target.closest('#dialogue') && !getSelection()?.toString()) advanceDialogue();
    return;
  }
  if (button.disabled) return;
  const action = button.dataset.action!;
  switch (action) {
    case 'select-scenarios': changeScreen(() => renderLibrary(scenarios[0].id)); break;
    case 'title': changeScreen(() => renderTitle(true)); break;
    case 'open': {
      const scene = getScenario(button.dataset.scenario ?? null);
      if (scene) changeScreen(() => enter(scene));
      break;
    }
    case 'library': goToLibrary(); break;
    case 'previous': rewindDialogue(); break;
    case 'next': advanceDialogue(); break;
    case 'auto': {
      const story = root.querySelector<HTMLElement>('.story');
      if (story) {
        auto = !auto;
        if (auto) autoRemaining = AUTO_START_MS;
        updateStoryControls(story);
      }
      break;
    }
    case 'save': saveNow(); break;
    case 'toggle-message': toggleMessage(); break;
    case 'talk': void talk(); break;
    case 'mute':
      if (voice?.connection) {
        voice.muted = !voice.muted;
        voice.connection.setMuted(voice.muted);
        voice.status = listeningStatus(voice);
        drawDialogue(true);
      }
      break;
    case 'ending':
      endVoice();
      if (scenario) goToStep(scenario.lines.length + 1);
      break;
    case 'cancel-voice': endVoice(); drawDialogue(true); break;
    case 'restart': goToStep(0); break;
    case 'settings': openSettings(); break;
    case 'history': openHistory(); break;
    case 'close-modal': closeModal(); break;
  }
});

document.addEventListener('keydown', (event) => {
  if (modal || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
  if (!scenario) {
    if (event.key === 'Escape' && root.querySelector('.save-grid')) {
      event.preventDefault();
      changeScreen(() => renderTitle(true));
    } else {
      handleLibraryKeys(root, event, () => soundtrack?.effect('select'));
    }
    return;
  }
  const onControl = event.target instanceof Element && event.target.closest('button, input, a, select, textarea');
  if (messageHidden) {
    if (event.key === 'Escape' || (!onControl && (event.key === 'Enter' || event.key === ' '))) {
      event.preventDefault();
      toggleMessage();
    }
    return;
  }
  if (event.key === 'Escape') {
    if (voice) { endVoice(); drawDialogue(true); }
    else goToLibrary();
    return;
  }
  if (event.repeat) return;
  if (event.key === 'ArrowRight' || (!onControl && (event.key === 'Enter' || event.key === ' '))) {
    if (advanceDialogue()) event.preventDefault();
  }
  if (event.key === 'ArrowLeft' && step < scenario.lines.length) {
    event.preventDefault();
    rewindDialogue();
  }
});

document.addEventListener('visibilitychange', () => {
  scheduleAuto();
  syncSoundtrack();
});
window.addEventListener('pagehide', (event) => {
  auto = false;
  scheduleAuto();
  typewriter?.cancel();
  endVoice();
  if (event.persisted) {
    soundtrack?.setPlaybackMode('hidden');
  } else {
    stopLibraryShaders?.();
    soundtrack?.close();
  }
});
window.addEventListener('pageshow', (event) => {
  if (!event.persisted) return;
  drawDialogue();
  syncSoundtrack();
});
window.addEventListener('storage', (event) => {
  if (event.key === SAVE_KEY) saves = readSaves();
});
if (username) openInitialSelection();
else renderUsername();
