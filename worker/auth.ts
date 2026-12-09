import { base64url, createRemoteJWKSet, EncryptJWT, jwtDecrypt, jwtVerify, type JWTPayload } from 'jose';
import { scenarioHref, scenarioId, type ScenarioId } from '../src/scenario-catalog';
import { privateJson } from './voice';

export interface AuthEnv {
  AUTH0_DOMAIN?: string;
  AUTH0_CLIENT_ID?: string;
  AUTH0_CLIENT_SECRET?: string;
  AUTH0_CONNECTION?: string;
  AUTH0_ALLOWED_ORIGINS?: string;
  AUTH0_ALLOW_ALL_GOOGLE_USERS?: string;
  AUTH0_ALLOWED_EMAIL_DOMAINS?: string;
  AUTH0_ALLOWED_EMAILS?: string;
  SESSION_SECRET?: string;
}

export interface AccountSession {
  id: string;
  email: string;
  sessionId: string;
}

const SESSION_TTL = 12 * 60 * 60;
const LOGIN_TTL = 10 * 60;
const SESSION = 'haru_session';
const LOGIN = 'haru_login';
const encoder = new TextEncoder();
const jwksCache = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

export function authConfig(url: URL, env: AuthEnv) {
  const local = url.protocol === 'http:' && url.hostname === 'localhost';
  const origins = env.AUTH0_ALLOWED_ORIGINS?.split(',').map((origin) => origin.trim()) ?? [];
  const allowAllGoogleUsers = env.AUTH0_ALLOW_ALL_GOOGLE_USERS === 'true';
  const domains = env.AUTH0_ALLOWED_EMAIL_DOMAINS?.toLowerCase().split(/[\s,]+/).filter(Boolean) ?? [];
  const emails = env.AUTH0_ALLOWED_EMAILS?.toLowerCase().split(/[\s,]+/).filter(Boolean) ?? [];
  if (!env.AUTH0_DOMAIN || !/^[a-z0-9.-]+\.[a-z]+$/i.test(env.AUTH0_DOMAIN) ||
      !env.AUTH0_CLIENT_ID || !env.AUTH0_CLIENT_SECRET || !env.AUTH0_CONNECTION ||
      !env.SESSION_SECRET || !/^[A-Za-z0-9_-]{43}$/.test(env.SESSION_SECRET) ||
      !origins.includes(url.origin) || (!local && url.protocol !== 'https:') ||
      (!allowAllGoogleUsers && !domains.length && !emails.length)) {
    return undefined;
  }
  return {
    issuer: `https://${env.AUTH0_DOMAIN.toLowerCase()}/`, client: env.AUTH0_CLIENT_ID,
    secret: env.AUTH0_CLIENT_SECRET, connection: env.AUTH0_CONNECTION, key: base64url.decode(env.SESSION_SECRET),
    origin: url.origin, local, allowAllGoogleUsers, domains, emails, callback: url.origin + '/api/auth/callback',
  };
}

type AuthConfig = NonNullable<ReturnType<typeof authConfig>>;

function canSignIn(email: string, config: AuthConfig) {
  const lower = email.toLowerCase();
  const parts = lower.split('@');
  return parts.length === 2 && Boolean(parts[0] && parts[1]) &&
    (config.allowAllGoogleUsers || config.domains.includes(parts[1]) || config.emails.includes(lower));
}

function cookieName(name: string, config: AuthConfig) {
  return config.local ? name : '__Host-' + name;
}

function cookie(name: string, value: string, age: number, config: AuthConfig) {
  const secure = config.local ? '' : '; Secure';
  return `${cookieName(name, config)}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${secure}`;
}

async function readCookie(request: Request, name: string, config: AuthConfig) {
  const prefix = cookieName(name, config) + '=';
  const value = request.headers.get('Cookie')?.split(/;\s*/).find((part) => part.startsWith(prefix))?.slice(prefix.length);
  if (!value || value.length > 4096) return undefined;
  try {
    const { payload } = await jwtDecrypt(value, config.key, {
      issuer: config.origin, audience: name, requiredClaims: ['exp'],
      keyManagementAlgorithms: ['dir'], contentEncryptionAlgorithms: ['A256GCM'],
    });
    return payload;
  } catch {
    return undefined;
  }
}

async function seal(payload: JWTPayload, name: string, age: number, config: AuthConfig) {
  const token = await new EncryptJWT(payload).setProtectedHeader({ alg: 'dir', enc: 'A256GCM' })
    .setIssuer(config.origin).setAudience(name).setExpirationTime(`${age} seconds`).encrypt(config.key);
  return cookie(name, token, age, config);
}

export async function readSession(request: Request, config: AuthConfig): Promise<AccountSession | undefined> {
  const session = await readCookie(request, SESSION, config);
  if (typeof session?.sub !== 'string' || typeof session.sid !== 'string' ||
      typeof session.email !== 'string' || !canSignIn(session.email, config)) return undefined;
  return { id: session.sub, sessionId: session.sid, email: session.email };
}

function random() {
  return base64url.encode(crypto.getRandomValues(new Uint8Array(32)));
}

async function sha256(text: string) {
  return base64url.encode(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(text))));
}

function redirect(location: string | URL, ...cookies: string[]) {
  const headers = new Headers({ Location: String(location), 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
  for (const value of cookies) headers.append('Set-Cookie', value);
  return new Response(null, { status: 303, headers });
}

export async function beginLogin(config: AuthConfig, scene?: ScenarioId) {
  const state = random();
  const nonce = random();
  const verifier = random();
  const authorize = new URL('/authorize', config.issuer);
  authorize.search = new URLSearchParams({
    client_id: config.client, redirect_uri: config.callback, response_type: 'code',
    scope: 'openid email', connection: config.connection, state, nonce,
    code_challenge: await sha256(verifier), code_challenge_method: 'S256',
  }).toString();
  return redirect(authorize, await seal({ state, nonce, verifier, scene }, LOGIN, LOGIN_TTL, config));
}

export async function completeLogin(request: Request, url: URL, config: AuthConfig) {
  const clear = cookie(LOGIN, '', 0, config);
  const login = await readCookie(request, LOGIN, config);
  const scene = scenarioId(login?.scene);
  const failed = (reason: 'failed' | 'denied') => redirect(scenarioHref(scene, reason), clear);
  const code = url.searchParams.get('code');
  if (!code || !login || url.searchParams.get('state') !== login.state ||
      typeof login.nonce !== 'string' || typeof login.verifier !== 'string') {
    return failed('failed');
  }

  try {
    const tokenResponse = await fetch(new URL('/oauth/token', config.issuer), {
      method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(10_000),
      body: new URLSearchParams({
        grant_type: 'authorization_code', client_id: config.client, client_secret: config.secret,
        code, code_verifier: login.verifier, redirect_uri: config.callback,
      }),
    });
    if (!tokenResponse.ok) return failed('failed');
    const { id_token } = await tokenResponse.json<{ id_token?: string }>();
    if (typeof id_token !== 'string') return failed('failed');
    let jwks = jwksCache.get(config.issuer);
    if (!jwks) {
      jwks = createRemoteJWKSet(new URL('/.well-known/jwks.json', config.issuer));
      jwksCache.set(config.issuer, jwks);
    }
    const { payload } = await jwtVerify(id_token, jwks, {
      issuer: config.issuer, audience: config.client, algorithms: ['RS256'],
      requiredClaims: ['exp', 'iat', 'sub', 'nonce'],
    });
    if (payload.nonce !== login.nonce ||
        (payload.azp !== undefined && payload.azp !== config.client) ||
        (!payload.azp && Array.isArray(payload.aud) && payload.aud.length > 1) ||
        !payload.sub?.startsWith('google-oauth2|') || payload.email_verified !== true ||
        typeof payload.email !== 'string' || !canSignIn(payload.email, config)) {
      return failed('denied');
    }
    const accountId = await sha256(config.issuer + payload.sub);
    const session = await seal({ sub: accountId, sid: random(), email: payload.email }, SESSION, SESSION_TTL, config);
    return redirect(scenarioHref(scene), clear, session);
  } catch {
    return failed('failed');
  }
}

export function endLogin(config: AuthConfig) {
  const logout = new URL('/v2/logout', config.issuer);
  logout.search = new URLSearchParams({ client_id: config.client, returnTo: config.origin + '/' }).toString();
  return redirect(logout, cookie(SESSION, '', 0, config), cookie(LOGIN, '', 0, config));
}

export function signInRequired() {
  return privateJson({ message: 'ログインしてください。' }, 401);
}
