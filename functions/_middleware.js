// Cloudflare Pages Function for prayerwebimc.pages.dev
//
// ?share=<id> 링크로 들어온 index.html 요청에만 동적으로 Open Graph 메타태그를 채워 넣는다.
// Firestore의 해당 기도 문서가 isPublic === 'public' 일 때만 제목을 노출하고,
// 비공개·없음·조회 실패 시에는 정적 HTML의 기본 OG 태그를 그대로 돌려준다.

const PROJECT_ID = 'prayerwebimc';
const FIRESTORE_TIMEOUT_MS = 2500;
const SITE_ORIGIN = 'https://prayerwebimc.pages.dev';
const MAX_SHARE_ID_LENGTH = 128;

async function fetchPrayerFields(shareId) {
  const docUrl =
    `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents/prayers/` +
    encodeURIComponent(shareId);

  const controller = new AbortController();  const timer = setTimeout(() => controller.abort(), FIRESTORE_TIMEOUT_MS);

  try {
    const res = await fetch(docUrl, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data && data.fields ? data.fields : null;
  } catch (_) {
    // 타임아웃·네트워크 오류·JSON 파싱 실패는 조용히 기본 HTML로 넘어간다.
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function stringField(fields, name) {
  const field = fields && fields[name];
  return field && typeof field.stringValue === 'string' ? field.stringValue : '';
}
export async function onRequest(context) {
  const { request, next } = context;
  const url = new URL(request.url);
  const isRootPath = url.pathname === '/' || url.pathname === '/index.html';
  const shareId = url.searchParams.get('share');

  if (!isRootPath || !shareId || shareId.length > MAX_SHARE_ID_LENGTH) {
    return next();
  }

  const response = await next();
  const contentType = response.headers.get('Content-Type') || '';
  if (!contentType.toLowerCase().includes('text/html')) {
    return response;
  }
  const fields = await fetchPrayerFields(shareId);
  if (!fields || stringField(fields, 'isPublic') !== 'public') {
    return response;
  }

  const authorName = stringField(fields, 'authorName').trim() || '소중한 분';
  const prayerTitle = stringField(fields, 'title').trim() || '함께 나누고 싶은 기도';
  const ogTitle = `${authorName} 님의 기도 초대장`;
  const ogDesc = `「${prayerTitle}」 지금 기도에 동참해 주세요 🙏`;
  const ogUrl = `${SITE_ORIGIN}/?share=${encodeURIComponent(shareId)}`;

  return new HTMLRewriter()
    .on('title', {
      element(el) {
        el.setInnerContent(ogTitle);
      },
    })
    .on('meta[property="og:title"]', {
      element(el) {
        el.setAttribute('content', ogTitle);
      },
    })
    .on('meta[property="og:description"]', {
      element(el) {
        el.setAttribute('content', ogDesc);
      },
    })
    .on('meta[name="twitter:title"]', {
      element(el) {
        el.setAttribute('content', ogTitle);
      },
    })
    .on('meta[name="twitter:description"]', {
      element(el) {
        el.setAttribute('content', ogDesc);
      },
    })
    .on('meta[property="og:url"]', {
      element(el) {
        el.setAttribute('content', ogUrl);
      },
    })
    .transform(response);
}

