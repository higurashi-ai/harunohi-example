import type { VoiceConfig, VoiceEvent, VoiceTransport } from './protocol';

export class VoiceRequestError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

export interface VoiceOptions {
  scenarioId: string;
  input: MediaStream;
  context: AudioContext;
  output: AudioNode;
  signal: AbortSignal;
  event: (event: VoiceEvent) => void;
}

export interface VoiceConnection {
  setMuted(muted: boolean): void;
  replaceInput(stream: MediaStream): Promise<void>;
}

export async function voiceRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch('/api/voice' + path, { cache: 'no-store', ...options });
  if (!response.ok) {
    const body = await response.json().catch(() => undefined) as { message?: string } | undefined;
    throw new VoiceRequestError(body?.message ?? '音声会話サービスに接続できませんでした。', response.status);
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

export function voiceConfig(signal?: AbortSignal): Promise<VoiceConfig> {
  return voiceRequest('', { signal });
}

export async function connectVoice(transport: VoiceTransport, options: VoiceOptions): Promise<VoiceConnection> {
  const adapter = await import('./webrtc');
  options.signal.throwIfAborted();
  return adapter.connect(options, transport);
}
