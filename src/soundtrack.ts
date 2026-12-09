import type { Ambience, ScenarioMusic, SceneEffect } from './scenarios';
import { routeOutput } from './voice/devices';

type Music = 'menu' | ScenarioMusic;
export type SoundEffect = 'select' | 'back' | 'save' | SceneEffect;

type SoundPreferences = { musicVolume: number; effectsVolume: number; outputDeviceId: string };
type PlayingSound = { source: AudioBufferSourceNode; level: GainNode };
type Loop = { url?: string; pending?: AbortController; playing?: PlayingSound };
type PlaybackMode = 'normal' | 'conversation' | 'hidden';

const MEDIA = '/media/audio/';
const FADE_SECONDS = 0.45;
const MUSIC_SCALE: Record<PlaybackMode, number> = { normal: 1, conversation: 0.3, hidden: 0 };

function ramp(gain: GainNode, value: number, seconds: number) {
  const now = gain.context.currentTime;
  const old = gain.gain.value;
  gain.gain.cancelScheduledValues(now);
  gain.gain.setValueAtTime(old, now);
  gain.gain.linearRampToValueAtTime(value, now + seconds);
}

function startSound(buffer: AudioBuffer, output: GainNode, loop = false): PlayingSound {
  const context = output.context;
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.loop = loop;
  const level = context.createGain();
  level.gain.value = loop ? 0 : 1;
  source.connect(level).connect(output);
  source.onended = () => {
    source.disconnect();
    level.disconnect();
  };
  source.start();
  if (loop) ramp(level, 1, FADE_SECONDS);
  return { source, level };
}

function fadeOut(sound: PlayingSound | undefined, seconds = FADE_SECONDS) {
  if (!sound) return;
  ramp(sound.level, 0, seconds);
  sound.source.stop(sound.level.context.currentTime + seconds);
}

async function loadAudioBuffer(context: AudioContext, url: string, signal: AbortSignal) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error('音源を読み込めませんでした。');
  return context.decodeAudioData(await response.arrayBuffer());
}

export function createSoundtrack(preferences: SoundPreferences) {
  const musicLoop: Loop = {};
  const ambienceLoop: Loop = {};
  const effects = new Map<SoundEffect, Promise<AudioBuffer>>();
  let graph: {
    context: AudioContext; music: GainNode; effects: GainNode;
    storyOutput: GainNode; controlOutput: GainNode;
    lifetime: AbortController; route: ReturnType<typeof routeOutput>;
  } | undefined;
  let music: Music = 'menu';
  let ambience: Ambience | undefined;
  let mode: PlaybackMode = 'normal';
  let pauseVersion = 0;
  let cueVersion = 0;
  let playingCue: PlayingSound | undefined;

  function musicLevel() {
    return preferences.musicVolume * MUSIC_SCALE[mode];
  }

  function changeLoop(loop: Loop, url: string | undefined, output: GainNode, context: AudioContext) {
    if (loop.url === url) return;
    loop.pending?.abort();
    loop.url = url;
    if (!url) {
      fadeOut(loop.playing);
      loop.playing = undefined;
      return;
    }

    const pending = new AbortController();
    loop.pending = pending;
    void loadAudioBuffer(context, url, pending.signal).then((buffer) => {
      if (pending.signal.aborted) return;
      fadeOut(loop.playing);
      loop.playing = startSound(buffer, output, true);
    }).catch(() => {
      if (!pending.signal.aborted) {
        fadeOut(loop.playing);
        loop.playing = undefined;
        loop.url = undefined;
      }
    }).finally(() => {
      if (loop.pending === pending) loop.pending = undefined;
    });
  }

  function syncLoops() {
    if (graph?.context.state !== 'running' || mode === 'hidden') return;
    const { music: musicBus, effects: effectBus, context } = graph;
    changeLoop(musicLoop, preferences.musicVolume ? MEDIA + 'bgm/' + music + '.mp3' : undefined, musicBus, context);
    if (mode === 'normal') {
      changeLoop(ambienceLoop, preferences.effectsVolume && ambience ? MEDIA + 'ambient/' + ambience + '.mp3' : undefined, effectBus, context);
    }
  }

  function effectBuffer(name: SoundEffect, current: NonNullable<typeof graph>) {
    const cached = effects.get(name);
    if (cached) return cached;
    const audio = loadAudioBuffer(current.context, MEDIA + 'se/' + name + '.mp3', current.lifetime.signal);
    effects.set(name, audio);
    void audio.catch(() => { if (effects.get(name) === audio) effects.delete(name); });
    return audio;
  }

  function play(effect: SoundEffect, cue?: number) {
    const current = graph;
    if (!current || document.hidden || !preferences.effectsVolume || (cue !== undefined && mode !== 'normal')) return;
    const issued = performance.now();
    const version = pauseVersion;
    void effectBuffer(effect, current).then((buffer) => {
      if (graph !== current || document.hidden || !preferences.effectsVolume) return;
      if (cue === undefined) {
        if (performance.now() - issued <= 700) startSound(buffer, current.controlOutput);
        return;
      }
      if (mode !== 'normal' || version !== pauseVersion || cue !== cueVersion) return;
      const sound = startSound(buffer, current.effects);
      playingCue = sound;
      sound.source.addEventListener('ended', () => {
        if (playingCue === sound) playingCue = undefined;
      }, { once: true });
    }).catch(() => undefined);
  }

  return {
    unlock() {
      if (typeof AudioContext === 'undefined') return;
      try {
        if (!graph) {
          const context = new AudioContext();
          const lifetime = new AbortController();
          const master = context.createGain();
          const storyOutput = context.createGain();
          storyOutput.gain.value = mode === 'normal' ? 1 : 0;
          const controlOutput = context.createGain();
          controlOutput.gain.value = preferences.effectsVolume;
          const musicBus = context.createGain();
          musicBus.gain.value = musicLevel();
          const effectBus = context.createGain();
          effectBus.gain.value = preferences.effectsVolume;
          musicBus.connect(master);
          effectBus.connect(storyOutput);
          storyOutput.connect(master);
          controlOutput.connect(master);
          const route = routeOutput(context, master, lifetime.signal);
          graph = { context, lifetime, storyOutput, controlOutput, music: musicBus, effects: effectBus, route };
          if (preferences.outputDeviceId) void route(preferences.outputDeviceId).catch(() => undefined);
        }
        if (graph.context.state === 'running') syncLoops();
        else void graph.context.resume().then(syncLoops).catch(() => undefined);
      } catch {
        // Reading remains available when the browser cannot open an audio output.
      }
    },
    scene(nextMusic: Music, nextAmbience?: Ambience) {
      music = nextMusic;
      ambience = nextAmbience;
      syncLoops();
    },
    setPlaybackMode(nextMode: PlaybackMode) {
      if (mode === nextMode) return;
      mode = nextMode;
      pauseVersion++;
      if (graph) {
        ramp(graph.storyOutput, mode === 'normal' ? 1 : 0, 0.14);
        ramp(graph.music, musicLevel(), 0.14);
      }
      syncLoops();
    },
    effect: play,
    cue(effect?: SoundEffect) {
      cueVersion++;
      fadeOut(playingCue, 0.045);
      playingCue = undefined;
      if (effect) play(effect, cueVersion);
    },
    updateVolumes() {
      if (!graph) return;
      ramp(graph.music, musicLevel(), 0.05);
      ramp(graph.effects, preferences.effectsVolume, 0.05);
      ramp(graph.controlOutput, preferences.effectsVolume, 0.05);
      syncLoops();
    },
    async setOutputDevice(id: string) {
      await graph?.route(id);
    },
    close() {
      if (!graph) return;
      graph.lifetime.abort();
      musicLoop.pending?.abort();
      ambienceLoop.pending?.abort();
      void graph.context.close().catch(() => undefined);
      graph = undefined;
      effects.clear();
    },
  };
}
