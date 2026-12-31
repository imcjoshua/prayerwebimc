/* 2027년 기도노트 — Firebase Cloud Messaging 서비스워커
 * 2단계(FCM 푸시 발송 연결)를 위한 기본 뼈대입니다.
 * 캐시는 사용하지 않아 앱 파일이 오래된 캐시로 남지 않습니다. (1단계: VAPID 키 연결 전)
 */
importScripts('https://www.gstatic.com/firebasejs/9.23.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/9.23.0/firebase-messaging-compat.js');

firebase.initializeApp({
  apiKey: "AIzaSyDgW90Th4xwTkTrcbjgLhwbXcHz_7bKEdM",
  authDomain: "prayerwebimc.firebaseapp.com",
  projectId: "prayerwebimc",
  storageBucket: "prayerwebimc.firebasestorage.app",
  messagingSenderId: "510995765037",
  appId: "1:510995765037:web:15b1b7c62126e87f65a5a4"
});

try {
  const messaging = firebase.messaging();
  messaging.onBackgroundMessage((payload) => {
    // notification 페이로드는 SDK/브라우저가 자동 표시하므로 data 전용 메시지만 직접 띄운다.
    if (payload && payload.notification) return;
    const data = (payload && payload.data) || {};
    const title = data.title || '2027년 기도노트';
    const body = data.body || '';
    if (!body) return;
    self.registration.showNotification(title, {
      body,
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      tag: data.tag || 'daily-prayer',
      data: { link: data.link || '/' }
    });
  });
} catch (err) {
  // 1단계에서는 아무것도 하지 않습니다. (2단계에서 FCM 토큰 연결)
  console.warn('FCM 초기화 대기:', err);
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const link = (event.notification.data && event.notification.data.link) || '/';
  const target = new URL(link, self.location.origin).href;
  event.waitUntil((async () => {
    const all = await clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of all) {
      if (client.url.startsWith(self.location.origin)) {
        try { await client.focus(); } catch (err) { /* ignore */ }
        if ('navigate' in client) {
          try { await client.navigate(target); } catch (err) { /* ignore */ }
        }
        return;
      }
    }
    await clients.openWindow(target);
  })());
});
