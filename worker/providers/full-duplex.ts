import { characterPrompt } from '../../src/scenarios';
import { VoiceError, type VoiceEnv, type VoiceProvider } from '../voice';

const LIVE_ID = /^live_[a-zA-Z0-9_-]{1,100}$/;

function liveRequest(env: VoiceEnv, path: string, body?: unknown): Promise<Response> {
  const base = new URL(env.FULL_DUPLEX_BASE_URL!);
  const local = base.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(base.hostname);
  if (base.protocol !== 'https:' && !local) {
    throw new VoiceError('対話 API の接続先には HTTPS が必要です。', 503);
  }
  return fetch(new URL(path, base), {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + env.FULL_DUPLEX_API_KEY, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'manual',
    signal: AbortSignal.timeout(body === undefined ? 20_000 : 60_000),
  });
}

export const fullDuplex: VoiceProvider = {
  transport: 'live-webrtc',
  configured: (env) => Boolean(env.FULL_DUPLEX_BASE_URL && env.FULL_DUPLEX_API_KEY && env.FULL_DUPLEX_MODEL),

  async offer(env, scenario, sdp) {
    const response = await liveRequest(env, '/v1/live/sessions', {
      session: {
        model: env.FULL_DUPLEX_MODEL,
        instructions: characterPrompt(scenario),
        ...(env.FULL_DUPLEX_VOICE ? { audio: { output: { voice: env.FULL_DUPLEX_VOICE } } } : {}),
      },
      transport: { type: 'webrtc', sdp },
    });
    if (!response.ok) {
      throw new VoiceError('対話 API で通話を開始できませんでした。', response.status === 429 ? 429 : 502);
    }
    const result = await response.json<{ session?: { id?: string }; transport?: { sdp?: string } }>();
    const id = result.session?.id;
    const answer = result.transport?.sdp;
    if (!id || !LIVE_ID.test(id) || !answer) {
      throw new VoiceError('対話 API の通話応答を読み込めませんでした。');
    }
    return { id, sdp: answer };
  },

  async hangup(env, id) {
    if (!LIVE_ID.test(id)) {
      throw new VoiceError('会話セッションが見つかりませんでした。', 404);
    }
    const response = await liveRequest(env, '/v1/live/sessions/' + id + '/hangup');
    if (!response.ok && response.status !== 404) {
      throw new VoiceError('対話 API が通話の終了を確認できませんでした。');
    }
    await response.body?.cancel();
  },
};
