type AudioContextWithSink = AudioContext & { setSinkId?(deviceId: string): Promise<void> };
type MediaDevicesWithPicker = MediaDevices & { selectAudioOutput?(): Promise<MediaDeviceInfo> };

export function openMicrophone(deviceId = ''): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
      ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
    },
  });
}

export function stopTracks(stream?: MediaStream) {
  stream?.getTracks().forEach((track) => track.stop());
}

export function supportsOutputSelection(): boolean {
  return (
    typeof AudioContext !== 'undefined' &&
    typeof (AudioContext.prototype as AudioContextWithSink).setSinkId === 'function'
  ) || (
    typeof HTMLMediaElement !== 'undefined' &&
    typeof HTMLMediaElement.prototype.setSinkId === 'function'
  );
}

export function audioOutputPicker(): (() => Promise<MediaDeviceInfo>) | undefined {
  const media = navigator.mediaDevices as MediaDevicesWithPicker | undefined;
  return media?.selectAudioOutput?.bind(media);
}

export function routeOutput(context: AudioContextWithSink, gain: GainNode, signal: AbortSignal) {
  gain.connect(context.destination);
  let player: HTMLAudioElement | undefined;
  let pending = Promise.resolve();

  async function select(id: string) {
    signal.throwIfAborted();
    if (context.setSinkId) {
      await context.setSinkId(id);
      return;
    }
    if (player) {
      await player.setSinkId(id);
      return;
    }
    if (!id) return;

    const audio = new Audio();
    if (!audio.setSinkId) throw new Error('このブラウザは出力先の切り替えに対応していません。');
    const destination = context.createMediaStreamDestination();
    audio.srcObject = destination.stream;
    audio.autoplay = true;
    audio.muted = true;
    audio.hidden = true;
    document.body.append(audio);
    gain.connect(destination);
    const cleanup = () => {
      signal.removeEventListener('abort', cleanup);
      audio.pause();
      audio.srcObject = null;
      audio.remove();
      gain.disconnect(destination);
      stopTracks(destination.stream);
    };
    signal.addEventListener('abort', cleanup, { once: true });

    try {
      await audio.setSinkId(id);
      signal.throwIfAborted();
      await audio.play();
      signal.throwIfAborted();
      gain.disconnect(context.destination);
      audio.muted = false;
      player = audio;
    } catch (error) {
      if (!signal.aborted) cleanup();
      throw error;
    }
  }

  return (id: string) => {
    const next = pending.then(() => select(id));
    pending = next.catch(() => undefined);
    return next;
  };
}
