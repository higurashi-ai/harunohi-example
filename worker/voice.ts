import type { Scenario } from '../src/scenarios';
import type { VoiceTransport, WebRtcAnswer } from '../src/voice/protocol';

export interface VoiceEnv {
  VOICE_PROVIDER?: string;
  FULL_DUPLEX_BASE_URL?: string;
  FULL_DUPLEX_API_KEY?: string;
  FULL_DUPLEX_MODEL?: string;
  FULL_DUPLEX_VOICE?: string;
  HIGURASHI_API_KEY?: string;
  HIGURASHI_BASE_URL?: string;
  HIGURASHI_MODEL?: string;
  HIGURASHI_REGION?: string;
  HIGURASHI_VOICE_ID?: string;
}

export interface VoiceProvider {
  transport: VoiceTransport;
  configured(env: VoiceEnv): boolean;
  offer(env: VoiceEnv, scenario: Scenario, sdp: string): Promise<Pick<WebRtcAnswer, 'id' | 'sdp'>>;
  hangup(env: VoiceEnv, id: string): Promise<void>;
}

export class VoiceError extends Error {
  constructor(message: string, readonly status = 502) {
    super(message);
  }
}

export function privateJson(body: unknown, status = 200, headers?: HeadersInit): Response {
  const responseHeaders = new Headers(headers);
  responseHeaders.set('Cache-Control', 'no-store');
  return Response.json(body, { status, headers: responseHeaders });
}

export function voiceFailure(error: unknown): Response {
  if (error instanceof VoiceError) return privateJson({ message: error.message }, error.status);
  return privateJson({ message: '音声会話サービスと通信できませんでした。' }, 502);
}
