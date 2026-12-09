import { VoiceRequestError, voiceRequest, type VoiceConnection, type VoiceOptions } from './client';
import type { VoiceEvent, VoiceTransport, WebRtcAnswer } from './protocol';

function waitForIce(peer: RTCPeerConnection, signal: AbortSignal, timeoutMs: number): Promise<void> {
  if (peer.iceGatheringState === 'complete' || signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = window.setTimeout(finish, timeoutMs);
    function finish() {
      clearTimeout(timer);
      peer.removeEventListener('icegatheringstatechange', change);
      signal.removeEventListener('abort', finish);
      resolve();
    }
    function change() {
      if (peer.iceGatheringState === 'complete') finish();
    }
    peer.addEventListener('icegatheringstatechange', change);
    signal.addEventListener('abort', finish, { once: true });
  });
}

function closedMessage(reason: unknown) {
  if (reason === 'time_limit') return '音声会話の制限時間に達しました。';
  if (reason === 'insufficient_credit') return '対話 API のクレジットが不足しています。';
  return '音声会話が終了しました。';
}

export async function connect(
  { context, input, output, scenarioId, signal, event }: VoiceOptions, transport: VoiceTransport,
): Promise<VoiceConnection> {
  const live = transport === 'live-webrtc';
  const readyEvent = live ? 'session.started' : 'session.created';
  const peer = new RTCPeerConnection();
  const channel = peer.createDataChannel('oai-events');
  const receiver = new Audio();
  receiver.autoplay = true;
  receiver.muted = true;
  receiver.hidden = true;
  let answer: WebRtcAnswer | undefined;
  let source: MediaStreamAudioSourceNode | undefined;
  let active = false;
  let ended = false;
  let sender: RTCRtpSender | undefined;
  let muted = !input.getAudioTracks().some((track) => track.enabled);
  let hasTranscriptDelta = false;
  let heartbeatTimer: number | undefined;
  let callLimitTimer: number | undefined;
  let heartbeatRunning = false;
  const timeout = window.setTimeout(() => fail('音声通話の開始がタイムアウトしました。'), 75_000);

  function hangup(call: WebRtcAnswer, retry = true) {
    void voiceRequest('/hangup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      keepalive: true,
      body: JSON.stringify({ id: call.id }),
    }).catch(() => {
      if (retry) hangup(call, false);
    });
  }

  async function heartbeat() {
    if (!answer || ended || heartbeatRunning) return;
    heartbeatRunning = true;
    try {
      await voiceRequest('/heartbeat', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: answer.id }), signal: AbortSignal.timeout(10_000),
      });
    } catch (error) {
      if (error instanceof VoiceRequestError && (error.status === 401 || error.status === 410)) {
        finish({ type: 'closed', message: error.message });
      }
    } finally {
      heartbeatRunning = false;
    }
  }

  function close() {
    if (ended) return;
    ended = true;
    clearTimeout(timeout);
    clearTimeout(callLimitTimer);
    clearInterval(heartbeatTimer);
    document.removeEventListener('visibilitychange', heartbeat);
    channel.close();
    peer.close();
    source?.disconnect();
    receiver.pause();
    receiver.srcObject = null;
    receiver.remove();
    if (answer) hangup(answer);
  }

  function fail(message: string) {
    finish({ type: 'error', message });
  }

  function finish(update: Extract<VoiceEvent, { type: 'error' | 'closed' }>) {
    if (ended) return;
    close();
    event(update);
  }

  function setMuted(nextMuted: boolean) {
    muted = nextMuted;
    if (sender?.track) sender.track.enabled = !muted;
    if (live && active && channel.readyState === 'open') {
      channel.send(JSON.stringify({ type: muted ? 'session.input_audio.mute' : 'session.input_audio.unmute' }));
    }
  }

  const connection: VoiceConnection = {
    setMuted,
    async replaceInput(stream) {
      signal.throwIfAborted();
      const [track] = stream.getAudioTracks();
      if (!sender || !track) throw new Error('マイクを切り替えられませんでした。');
      track.enabled = !muted;
      await sender.replaceTrack(track);
      track.enabled = !muted;
    },
  };

  signal.addEventListener('abort', close, { once: true });
  peer.addEventListener('track', ({ streams, track }) => {
    if (ended) return;
    const remote = streams[0] ?? new MediaStream([track]);
    // Chromium needs a media element to pull audio from a WebRTC receiver.
    // https://issues.chromium.org/issues/40094084
    receiver.srcObject = remote;
    document.body.append(receiver);
    void receiver.play().catch(() => undefined);
    source?.disconnect();
    source = context.createMediaStreamSource(remote);
    source.connect(output);
  });
  peer.addEventListener('connectionstatechange', () => {
    if (peer.connectionState === 'failed') fail('対話 API との音声接続が途切れました。');
  });
  channel.addEventListener('close', () => {
    if (active) finish({ type: 'closed', message: closedMessage(undefined) });
    else fail('対話 API が音声接続を終了しました。');
  });
  channel.addEventListener('message', ({ data }) => {
    if (ended || typeof data !== 'string') return;
    try {
      const update = JSON.parse(data);
      switch (update.type) {
        case readyEvent:
          if (active) break;
          active = true;
          clearTimeout(timeout);
          void heartbeat();
          heartbeatTimer = window.setInterval(heartbeat, 30_000);
          document.addEventListener('visibilitychange', heartbeat);
          if (muted) setMuted(true);
          event({ type: 'ready' });
          break;
        case 'response.output_audio_transcript.delta':
          if (typeof update.delta === 'string' && update.delta) {
            hasTranscriptDelta = true;
            event({ type: 'text', text: update.delta });
          }
          break;
        case 'response.output_audio_transcript.done':
          if (!hasTranscriptDelta && typeof update.transcript === 'string' && update.transcript) {
            event({ type: 'text', text: update.transcript });
          }
          hasTranscriptDelta = false;
          break;
        case 'session.closed':
          finish({ type: 'closed', message: closedMessage(update.reason) });
          break;
        case 'error':
          if (update.error?.code === 'insufficient_credit') {
            finish({ type: 'closed', message: closedMessage('insufficient_credit') });
          } else if (update.error?.code === 'credit_allocation_unavailable') {
            fail('対話 API のクレジットを確認できませんでした。');
          } else if (!active) fail('対話 API で通話を開始できませんでした。');
          else if (update.error?.code === 'model_text_unavailable') {
            event({ type: 'status', message: '音声会話の字幕を受け取れませんでした。' });
          }
          break;
      }
    } catch {
      // Ignore malformed events from the data channel.
    }
  });

  try {
    const [track] = input.getAudioTracks();
    if (!track) throw new Error('使えるマイクが見つかりませんでした。');
    sender = peer.addTrack(track, input);
    await peer.setLocalDescription(await peer.createOffer());
    await waitForIce(peer, signal, live ? 3_000 : 10_000);
    signal.throwIfAborted();
    if (!live && peer.iceGatheringState !== 'complete') throw new Error('音声接続の準備がタイムアウトしました。');
    const sdp = peer.localDescription?.sdp;
    if (!sdp) throw new Error('ブラウザで音声接続を準備できませんでした。');

    // Keep the signaling request alive on cancel so a call the server has
    // already allocated can still be released with its returned ID.
    answer = await voiceRequest<WebRtcAnswer>('/offer?scenario=' + encodeURIComponent(scenarioId), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sdp }),
    });
    if (ended) {
      hangup(answer);
      return connection;
    }
    if (Number.isFinite(answer.remainingMs)) {
      callLimitTimer = window.setTimeout(() => finish({ type: 'closed', message: closedMessage('time_limit') }), answer.remainingMs);
    }
    await peer.setRemoteDescription({ type: 'answer', sdp: answer.sdp });
    return connection;
  } catch (error) {
    close();
    throw error;
  }
}
