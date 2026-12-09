import { DurableObject } from 'cloudflare:workers';
import { getScenario } from '../src/scenarios';
import { DAILY_CALL_LIMIT_MESSAGE, DAILY_CALL_LIMIT_MINUTES } from '../src/voice/protocol';
import { fullDuplex } from './providers/full-duplex';
import { higurashi } from './providers/higurashi';
import { privateJson, voiceFailure, VoiceError, type VoiceEnv } from './voice';

const providers = new Map([['higurashi', higurashi], ['full-duplex', fullDuplex]]);
const RECORD = 'call';
const USAGE = 'daily-voice-usage';
const OFFER_TTL = 120_000;
const CONNECT_TTL = 90_000;
const LEASE_TTL = 210_000;
const CLEANUP_RETRY_MS = 30_000;
const CALL_LIMIT_MS = 10 * 60_000;
const DAILY_LIMIT_MS = DAILY_CALL_LIMIT_MINUTES * 60_000;
const DAY_MS = 24 * 60 * 60_000;
const JST_OFFSET_MS = 9 * 60 * 60_000;
const BUSY = 'このアカウントで通話中です。先にもう一方の通話を終了してください。';
const ENDED = '音声会話が終了しました。';
const TIME_LIMIT = '音声会話の制限時間に達しました。';

type BaseCall = { id: string; owner: string; expiresAt: number };
type PendingCall = BaseCall & { phase: 'pending'; cancelled?: boolean };
type StartedCall = BaseCall & {
  phase: 'active' | 'ending'; provider: string; upstreamId: string;
  startedAt?: number; endsAt?: number; endedAt?: number;
};
type Call = PendingCall | StartedCall;
type DailyUsage = { dayStart: number; usedMs: number };

async function dailyUsage(storage: Pick<DurableObjectStorage, 'get'>, now: number): Promise<DailyUsage> {
  const dayStart = Math.floor((now + JST_OFFSET_MS) / DAY_MS) * DAY_MS - JST_OFFSET_MS;
  const usage = await storage.get<DailyUsage>(USAGE);
  return usage?.dayStart === dayStart ? usage : { dayStart, usedMs: 0 };
}

function callEndsAt(usage: DailyUsage, now: number) {
  const remaining = DAILY_LIMIT_MS - usage.usedMs;
  const timeToMidnight = usage.dayStart + DAY_MS - now;
  return now + (remaining >= timeToMidnight ? CALL_LIMIT_MS : Math.min(CALL_LIMIT_MS, remaining));
}

async function save(tx: DurableObjectTransaction, call: Call) {
  await tx.put(RECORD, call);
  await tx.setAlarm(call.expiresAt);
}

async function remove(tx: DurableObjectTransaction) {
  await tx.delete(RECORD);
  await tx.deleteAlarm();
}

export class AccountCalls extends DurableObject<VoiceEnv> {
  private closing?: Promise<void>;

  private provider(name = this.env.VOICE_PROVIDER ?? 'higurashi') {
    const provider = providers.get(name);
    if (!provider) throw new VoiceError('対話 API の設定を確認してください。', 503);
    return provider;
  }

  async fetch(request: Request): Promise<Response> {
    try {
      const path = new URL(request.url).pathname;
      if (path === '/config') {
        const provider = this.provider();
        const [call, usage] = await Promise.all([
          this.ctx.storage.get(RECORD), dailyUsage(this.ctx.storage, Date.now()),
        ]);
        return privateJson({
          transport: provider.transport, available: provider.configured(this.env),
          inUse: Boolean(call), dailyRemainingMs: DAILY_LIMIT_MS - usage.usedMs,
        });
      }
      const body = await request.json<{ owner: string; id?: string; scenario?: string; sdp?: string }>();
      if (path === '/offer') return await this.start(body.owner, body.scenario, body.sdp);
      if (path === '/heartbeat') return await this.heartbeat(body.owner, body.id);
      if (path === '/hangup' || path === '/logout') {
        const call = await this.markEnding(body.owner, body.id);
        if (call) await this.closeCall(call);
        return new Response(null, { status: 204 });
      }
      return privateJson({ message: 'ページが見つかりません。' }, 404);
    } catch (error) {
      return voiceFailure(error);
    }
  }

  private async start(owner: string, scenarioId?: string, sdp?: string) {
    const scenario = getScenario(scenarioId ?? null);
    if (!scenario || !sdp) throw new VoiceError('音声接続の形式が無効です。', 400);
    const providerName = this.env.VOICE_PROVIDER ?? 'higurashi';
    const provider = this.provider(providerName);
    if (!provider.configured(this.env)) throw new VoiceError('音声会話の接続先が設定されていません。', 503);

    const id = crypto.randomUUID();
    await this.ctx.storage.transaction(async (tx) => {
      const now = Date.now();
      if (await tx.get(RECORD)) throw new VoiceError(BUSY, 409);
      const usage = await dailyUsage(tx, now);
      if (usage.usedMs >= DAILY_LIMIT_MS) throw new VoiceError(DAILY_CALL_LIMIT_MESSAGE, 429);
      await save(tx, { id, owner, phase: 'pending', expiresAt: now + OFFER_TTL });
    });

    let answer;
    try {
      answer = await provider.offer(this.env, scenario, sdp);
    } catch (error) {
      await this.clear(id);
      throw error;
    }

    const started = await this.ctx.storage.transaction(async (tx) => {
      const pending = await tx.get<Call>(RECORD);
      if (pending?.phase !== 'pending' || pending.id !== id) return;
      const now = Date.now();
      const endsAt = callEndsAt(await dailyUsage(tx, now), now);
      const base = { id, owner, provider: providerName, upstreamId: answer.id, startedAt: now, endsAt };
      const call = pending.cancelled
        ? { ...base, phase: 'ending' as const, endedAt: now, expiresAt: now + CLEANUP_RETRY_MS }
        : { ...base, phase: 'active' as const, expiresAt: Math.min(now + CONNECT_TTL, endsAt) };
      await save(tx, call);
      return call;
    });
    if (!started) {
      // The reservation expired before any SDP answer reached the browser.
      await provider.hangup(this.env, answer.id);
      throw new VoiceError(ENDED, 410);
    }
    if (started.phase === 'ending') {
      await this.closeCall(started);
      throw new VoiceError(ENDED, 410);
    }
    return privateJson({ id, sdp: answer.sdp, remainingMs: Math.max(0, started.endsAt - Date.now()) }, 201);
  }

  private async heartbeat(owner: string, id?: string) {
    await this.ctx.storage.transaction(async (tx) => {
      const call = await tx.get<Call>(RECORD);
      if (call?.phase !== 'active' || call.id !== id || call.owner !== owner) {
        throw new VoiceError(ENDED, 410);
      }
      const now = Date.now();
      // Older in-flight calls retain their previously scheduled expiry.
      const endsAt = call.endsAt ?? call.expiresAt;
      if (endsAt <= now) throw new VoiceError(TIME_LIMIT, 410);
      if (call.expiresAt <= now) throw new VoiceError(ENDED, 410);
      await save(tx, { ...call, endsAt, expiresAt: Math.min(now + LEASE_TTL, endsAt) });
    });
    return new Response(null, { status: 204 });
  }

  private async markEnding(owner?: string, id?: string) {
    return this.ctx.storage.transaction(async (tx): Promise<StartedCall | undefined> => {
      const call = await tx.get<Call>(RECORD);
      if (!call || (owner && call.owner !== owner) || (id && call.id !== id)) return;
      const now = Date.now();
      if (!owner && call.expiresAt > now) return;
      if (call.phase === 'pending') {
        if (owner) await tx.put(RECORD, { ...call, cancelled: true });
        else await remove(tx);
        return;
      }
      const ending: StartedCall = {
        ...call, phase: 'ending', endedAt: call.endedAt ?? Math.min(now, call.expiresAt),
        expiresAt: now + CLEANUP_RETRY_MS,
      };
      await save(tx, ending);
      return ending;
    });
  }

  private async clear(id: string) {
    await this.ctx.storage.transaction(async (tx) => {
      const call = await tx.get<Call>(RECORD);
      if (call?.id !== id) return;
      if (call.phase === 'ending' && call.startedAt !== undefined && call.endedAt !== undefined) {
        const usage = await dailyUsage(tx, Date.now());
        const elapsed = call.endedAt - Math.max(call.startedAt, usage.dayStart);
        if (elapsed > 0) {
          await tx.put(USAGE, { ...usage, usedMs: Math.min(DAILY_LIMIT_MS, usage.usedMs + elapsed) });
        }
      }
      await remove(tx);
    });
  }

  private async closeCall(call: StartedCall) {
    if (this.closing) return this.closing;
    const closing = this.provider(call.provider).hangup(this.env, call.upstreamId).then(() => this.clear(call.id));
    this.closing = closing;
    try {
      await closing;
    } finally {
      this.closing = undefined;
    }
  }

  async alarm() {
    const call = await this.markEnding();
    if (call) await this.closeCall(call);
  }
}

export default {
  fetch: () => new Response(null, { status: 404 }),
};
