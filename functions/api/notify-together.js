// Cloudflare Pages Function — POST /api/notify-together
//
// 공유 초대장에서 '아멘, 함께 기도할게요'를 누른 뒤 앱이 { shareId } 로 호출한다.
// 여기서는 형식만 검사하고, Cloudflare Worker `prayer-push` 의 POST /together 로
// 내부 공유 키(INTERNAL_API_KEY)와 함께 전달하는 얇은 프록시 역할만 한다.
// 서비스 계정 키(FCM·Firestore 권한)는 Worker 에만 있고 Pages 에는 두지 않는다.
//
// Pages 환경변수(Secret):
//   INTERNAL_API_KEY — Worker 와 같은 값
//   PUSH_WORKER_URL  — (선택) 기본값 https://prayer-push.dramaauthor.workers.dev

const DEFAULT_WORKER_URL = 'https://prayer-push.dramaauthor.workers.dev';
const MAX_SHARE_ID_LENGTH = 128;
const WORKER_TIMEOUT_MS = 8000;

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

export async function onRequestPost(context) {
  const { request, env } = context;
  const internalKey = env && env.INTERNAL_API_KEY;
  if (!internalKey) {
    return jsonResponse({ ok: false, error: 'not_configured' }, 503);
  }

  let payload = null;
  try {
    payload = await request.json();
  } catch (_) {
    return jsonResponse({ ok: false, error: 'bad_json' }, 400);
  }

  const shareId = payload && typeof payload.shareId === 'string' ? payload.shareId.trim() : '';
  if (!shareId || shareId.length > MAX_SHARE_ID_LENGTH || !/^[A-Za-z0-9_-]+$/.test(shareId)) {
    return jsonResponse({ ok: false, error: 'bad_share_id' }, 400);
  }

  const workerBase = String((env && env.PUSH_WORKER_URL) || DEFAULT_WORKER_URL).replace(/\/+$/, '');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), WORKER_TIMEOUT_MS);

  try {
    const res = await fetch(`${workerBase}/together`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-internal-key': internalKey,
      },
      body: JSON.stringify({ shareId }),
      signal: controller.signal,
    });
    if (!res.ok) {
      return jsonResponse({ ok: false, error: 'push_failed' }, 502);
    }
    const data = await res.json().catch(() => ({}));
    return jsonResponse({ ok: true, sent: Number(data && data.sent) || 0 }, 200);
  } catch (_) {
    return jsonResponse({ ok: false, error: 'push_unreachable' }, 502);
  } finally {
    clearTimeout(timer);
  }
}

export async function onRequest(context) {
  if (context.request.method === 'POST') return onRequestPost(context);
  return jsonResponse({ ok: false, error: 'method_not_allowed' }, 405);
}
