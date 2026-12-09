import { characterPrompt } from '../../src/scenarios';
import { REFERENCE_RATE, referenceAudio, referenceSeconds } from '../reference-audio';
import { VoiceError, type VoiceEnv, type VoiceProvider } from '../voice';

const API = 'https://api.higurashi.ai';
const CALLS = '/v1/realtime/calls';
const CALL_ID = /^[A-Za-z0-9_-]{1,128}$/;
const VOICE_ID = /^v_[0-9a-f]{32}$/;

type ReferenceLimits = {
  min_seconds: number;
  max_seconds: number;
  max_wav_bytes: number;
  sample_rate_hz: number;
};

const startErrors = new Map([
  ['invalid_api_key', 'Higurashi API の認証設定を確認してください。'],
  ['insufficient_credit', 'Higurashi API のクレジットが不足しています。'],
  ['credit_allocation_unavailable', 'Higurashi API のクレジットを確認できませんでした。'],
  ['model_not_available', 'このリージョンでは指定した対話モデルを利用できません。'],
  ['invalid_library_input', 'Higurashi API のボイス設定を確認してください。'],
  ['invalid_prefix_upload', '参照音声が対話モデルの条件に合いません。'],
  ['prefix_upload_too_large', '参照音声が対話モデルのサイズ上限を超えています。'],
  ['persona_token_limit_exceeded', 'シナリオの会話設定が対話モデルの上限を超えています。'],
  ['capacity_exceeded', '対話モデルが混み合っています。少し待ってからもう一度つないでください。'],
  ['tenant_concurrency_exceeded', '同時に利用できる会話数に達しました。'],
]);

function apiBase(env: VoiceEnv): URL {
  const base = new URL(env.HIGURASHI_BASE_URL ?? API);
  const local = base.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(base.hostname);
  if (base.protocol !== 'https:' && !local) {
    throw new VoiceError('Higurashi API の接続先には HTTPS が必要です。', 503);
  }
  return base;
}

function post(url: URL, key: string, signal: AbortSignal, body?: FormData | string) {
  const headers = new Headers({ Authorization: 'Bearer ' + key });
  if (typeof body === 'string') headers.set('Content-Type', 'application/json');
  return fetch(url, { method: 'POST', headers, body, redirect: 'manual', signal });
}

async function errorCode(response: Response): Promise<string | undefined> {
  const body = await response.json<{ error?: { code?: string } }>().catch(() => undefined);
  return body?.error?.code;
}

async function assertSuccess(response: Response) {
  if (response.ok) return;
  const code = await errorCode(response);
  const fallback = response.status === 429
    ? '対話モデルが混み合っています。少し待ってからもう一度つないでください。'
    : 'Higurashi API で通話を開始できませんでした。';
  const status = [402, 429, 503].includes(response.status) ? response.status : 502;
  throw new VoiceError(startErrors.get(code ?? '') ?? fallback, status);
}

async function endCall(base: URL, key: string, id: string) {
  const response = await post(new URL(CALLS + '/' + id + '/hangup', base), key, AbortSignal.timeout(20_000));
  if (response.ok || response.status === 404) {
    await response.body?.cancel();
    return;
  }
  if (response.status === 503 && await errorCode(response) === 'session_cleanup_failed') return;
  throw new VoiceError('Higurashi API が通話の終了を確認できませんでした。');
}

function callId(response: Response, base: URL): string {
  const location = response.headers.get('Location');
  if (location) {
    const url = new URL(location, base);
    const id = url.pathname.slice(CALLS.length + 1);
    if (url.origin === base.origin && url.pathname.startsWith(CALLS + '/') && CALL_ID.test(id)) return id;
  }
  throw new VoiceError('Higurashi API の通話 ID を読み込めませんでした。');
}

async function validateReference(url: URL, key: string, model: string | undefined, signal: AbortSignal) {
  const response = await post(url, key, signal, JSON.stringify({ model }));
  await assertSuccess(response);
  const limits = await response.json<ReferenceLimits>();
  if (limits.sample_rate_hz !== REFERENCE_RATE || !Number.isFinite(limits.min_seconds) ||
      !Number.isFinite(limits.max_seconds) || !Number.isFinite(limits.max_wav_bytes)) {
    throw new VoiceError('Higurashi API から参照音声の条件を取得できませんでした。');
  }
  if (!referenceSeconds || referenceSeconds < limits.min_seconds || referenceSeconds > limits.max_seconds ||
      referenceAudio.byteLength > limits.max_wav_bytes) {
    throw new VoiceError('今の参照音声の長さが対話モデルの条件に合いません。', 503);
  }
}

export const higurashi: VoiceProvider = {
  transport: 'realtime-webrtc',
  configured: (env) => Boolean(env.HIGURASHI_API_KEY),

  async offer(env, scenario, sdp) {
    const base = apiBase(env);
    const key = env.HIGURASHI_API_KEY!;
    const model = env.HIGURASHI_MODEL || undefined;
    const voiceId = env.HIGURASHI_VOICE_ID || undefined;
    const signal = AbortSignal.timeout(60_000);
    const calls = new URL(CALLS, base);
    const limits = new URL('/v1/realtime/reference-audio-limits', base);
    if (env.HIGURASHI_REGION) {
      calls.searchParams.set('region', env.HIGURASHI_REGION);
      limits.search = calls.search;
    }
    if (voiceId && !VOICE_ID.test(voiceId)) throw new VoiceError('Higurashi API のボイス ID を確認してください。', 503);

    const body = new FormData();
    body.append('sdp', sdp);
    body.append('session', JSON.stringify({
      type: 'realtime',
      model,
      instructions: characterPrompt(scenario),
      voice_id: voiceId,
    }));
    if (!voiceId && referenceAudio.byteLength > 0) {
      await validateReference(limits, key, model, signal);
      body.append('reference_audio', new Blob([referenceAudio], { type: 'audio/wav' }), 'voice.wav');
      body.append('reference_card', JSON.stringify({ reference_seconds: referenceSeconds }));
    }

    const response = await post(calls, key, signal, body);
    await assertSuccess(response);
    const id = callId(response, base);
    try {
      const sdp = await response.text();
      if (!sdp.startsWith('v=0')) throw new VoiceError('Higurashi API の音声接続情報を読み込めませんでした。');
      return { id, sdp };
    } catch (error) {
      await endCall(base, key, id).catch(() => undefined);
      throw error;
    }
  },

  async hangup(env, id) {
    if (!CALL_ID.test(id)) {
      throw new VoiceError('会話セッションが見つかりませんでした。', 404);
    }
    await endCall(apiBase(env), env.HIGURASHI_API_KEY!, id);
  },
};
