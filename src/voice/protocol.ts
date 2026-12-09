export const DAILY_CALL_LIMIT_MINUTES = 60;
export const DAILY_CALL_LIMIT_MESSAGE = `今日の通話時間は上限の${DAILY_CALL_LIMIT_MINUTES}分に達しました。日本時間の午前0時から再開できます。`;

export type VoiceTransport = 'live-webrtc' | 'realtime-webrtc';

export type VoiceConfig = {
  transport: VoiceTransport;
  available: boolean;
  inUse: boolean;
  dailyRemainingMs: number;
};

export type VoiceEvent =
  | { type: 'status'; message: string }
  | { type: 'ready' }
  | { type: 'text'; text: string }
  | { type: 'error'; message: string }
  | { type: 'closed'; message: string };

export type WebRtcAnswer = { sdp: string; id: string; remainingMs: number };
