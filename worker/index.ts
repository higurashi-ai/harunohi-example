import { getScenario } from '../src/scenarios';
import { type AccountSession, type AuthEnv } from './auth';
import { privateJson, voiceFailure, VoiceError } from './voice';

export interface Env extends AuthEnv {
  VOICE_CALLS: DurableObjectNamespace;
}

const MAX_SDP_BYTES = 1_048_576;
const encoder = new TextEncoder();
const CALL_ID = /^[0-9a-f-]{36}$/;

function calls(env: Env, account: AccountSession) {
  if (!env.VOICE_CALLS) throw new VoiceError('音声会話の接続先が設定されていません。', 503);
  return env.VOICE_CALLS.get(env.VOICE_CALLS.idFromName(account.id));
}

export function callAction(env: Env, account: AccountSession, path: string, body?: Record<string, string>) {
  return calls(env, account).fetch('https://calls.internal/' + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...body, owner: account.sessionId }),
  });
}

async function jsonBody(request: Request, limit: number): Promise<Record<string, unknown>> {
  const reader = request.body?.getReader();
  if (!reader) throw new VoiceError('リクエストが空です。', 400);
  const decoder = new TextDecoder();
  let text = '';
  let count = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    count += value.byteLength;
    if (count > limit) {
      await reader.cancel();
      throw new VoiceError('リクエストが大きすぎます。', 413);
    }
    text += decoder.decode(value, { stream: true });
  }
  try {
    const value: unknown = JSON.parse(text + decoder.decode());
    if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>;
  } catch {
    // Handled as a malformed request.
  }
  throw new VoiceError('リクエストを読み取れませんでした。', 400);
}

export async function handleVoice(request: Request, url: URL, env: Env, account: AccountSession): Promise<Response> {
  try {
    const route = url.pathname;
    if (route === '/api/voice' && request.method === 'GET') return await calls(env, account).fetch('https://calls.internal/config');
    if (request.method !== 'POST' || request.headers.get('Origin') !== url.origin) {
      throw new VoiceError('このページから音声会話を操作してください。', 403);
    }
    if (route === '/api/voice/hangup' || route === '/api/voice/heartbeat') {
      const { id } = await jsonBody(request, 1024);
      if (typeof id !== 'string' || !CALL_ID.test(id)) throw new VoiceError('会話セッションが無効です。', 400);
      return await callAction(env, account, route.split('/').pop()!, { id });
    }
    if (route === '/api/voice/offer') {
      const scenario = getScenario(url.searchParams.get('scenario'));
      if (!scenario) throw new VoiceError('シナリオが見つかりませんでした。', 404);
      const { sdp } = await jsonBody(request, MAX_SDP_BYTES * 2 + 1024);
      if (typeof sdp !== 'string' || !sdp.startsWith('v=0') || encoder.encode(sdp).byteLength > MAX_SDP_BYTES) {
        throw new VoiceError('音声接続の形式が無効です。', 400);
      }
      return await callAction(env, account, 'offer', { scenario: scenario.id, sdp });
    }
    return privateJson({ message: 'ページが見つかりません。' }, 404);
  } catch (error) {
    return voiceFailure(error);
  }
}
