import { authConfig, beginLogin, completeLogin, endLogin, readSession, signInRequired } from '../worker/auth';
import { callAction, handleVoice, type Env } from '../worker';
import { privateJson } from '../worker/voice';
import { scenarioCatalog, scenarioHref, scenarioId, titlePortrait } from '../src/scenario-catalog';

const menuImages = new Set<string>([titlePortrait, ...Object.values(scenarioCatalog).map(({ image }) => image)]);
const menuAsset = /^\/menu\/assets\/[a-zA-Z0-9_-]+\.(css|js)$/;

function uncached(response: Response) {
  const copy = new Response(response.body, response);
  copy.headers.set('Cache-Control', 'private, no-store');
  return copy;
}

export const onRequest: PagesFunction<Env & { ASSETS: Fetcher }> = async ({ request, env, next, waitUntil }) => {
  const url = new URL(request.url);
  const route = url.pathname;
  const get = request.method === 'GET';
  const home = get && (route === '/' || route === '/index.html');
  if ((get || request.method === 'HEAD') && (menuImages.has(route) || menuAsset.test(route))) {
    const asset = await next();
    const contentType = asset.headers.get('Content-Type') ?? '';
    return contentType.startsWith('text/html') ? new Response(null, { status: 404 }) : asset;
  }

  const config = authConfig(url, env);
  const scene = scenarioId(url.searchParams.get('scene'));
  const document = get && (home ||
    request.headers.get('Sec-Fetch-Dest') === 'document' || request.headers.get('Accept')?.includes('text/html'));

  if (get && (route === '/api/auth/login' || route === '/api/auth/callback')) {
    if (!config) return Response.redirect(new URL(scenarioHref(scene, 'unavailable'), url).href, 303);
    return route === '/api/auth/login' ? beginLogin(config, scene) : completeLogin(request, url, config);
  }

  const account = config && await readSession(request, config);
  if (home && !account) {
    const page = await env.ASSETS.fetch(new URL('/menu/', url));
    const markup = await page.text();
    if (!page.ok || !markup.includes('<meta name="application-name" content="Haru scenario menu"')) {
      return privateJson({ message: 'ロード画面を表示できませんでした。' }, 503);
    }
    return uncached(new Response(markup, page));
  }
  if (!config) {
    return privateJson({ message: 'ログインの準備中です。' }, 503);
  }

  if (route === '/api/auth/logout' && request.method === 'POST') {
    if (request.headers.get('Origin') !== url.origin) return privateJson({ message: 'このページからログアウトしてください。' }, 403);
    if (account && env.VOICE_CALLS) {
      waitUntil(callAction(env, account, 'logout').then((response) => response.body?.cancel()).catch(() => undefined));
    }
    return endLogin(config);
  }

  if (route === '/api' || route.startsWith('/api/')) {
    if (!account) return signInRequired();
    if (route === '/api/auth/session' && request.method === 'GET') return privateJson({ id: account.id, email: account.email });
    if (route === '/api/voice' || route.startsWith('/api/voice/')) return handleVoice(request, url, env, account);
    return privateJson({ message: 'ページが見つかりません。' }, 404);
  }
  if (!account) return document ? Response.redirect(new URL('/', url).href, 303) : signInRequired();
  return uncached(await next());
};
