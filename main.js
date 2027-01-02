// Firebase Configuration (사용자 설정 필요)
const firebaseConfig = {
    apiKey: "AIzaSyDgW90Th4xwTkTrcbjgLhwbXcHz_7bKEdM",
  authDomain: "prayerwebimc.firebaseapp.com",
  projectId: "prayerwebimc",
  storageBucket: "prayerwebimc.firebasestorage.app",
  messagingSenderId: "510995765037",
  appId: "1:510995765037:web:15b1b7c62126e87f65a5a4",
  measurementId: "G-11Z35RDV5N"
};

// Initialize Firebase
firebase.initializeApp(firebaseConfig);
const auth = firebase.auth();

// 인증 지속성 설정 (로컬로 유지) - 'local' 문자열 사용이 가장 안전함
auth.setPersistence('local')
    .catch((error) => console.error("Persistence setting failed:", error));

const db = firebase.firestore();
const googleProvider = new firebase.auth.GoogleAuthProvider();

// ---------- 상수 ----------
const TARGET_YEAR = 2027;        // 지금 화면의 중심이 되는 연도 (2027년 기도노트)
const MAX_ONBOARD_COUNT = 30;    // 첫 진입에서 정할 수 있는 기도제목 최대 개수
const PAST_YEAR_MIN = 1980;      // 이전 기도제목에서 고를 수 있는 가장 이른 연도
const PAST_YEAR_MAX = 2026;      // 이전 기도제목에서 고를 수 있는 가장 늦은 연도

// ---------- 알림 ----------
const NOTIFY_DEFAULT_TIME = '07:00';         // 기본 매일 기도 알림 시간 (KST)
const NOTIFY_TIME_START_MIN = 6 * 60;        // 선택 시작 06:00
const NOTIFY_TIME_END_MIN = 23 * 60;         // 선택 끝 23:00
const NOTIFY_TIME_STEP_MIN = 30;             // 30분 간격
const NOTIFY_QUICK_TIMES = ['07:00', '09:00', '12:00', '21:00', '22:00'];
const NOTIFY_TZ = 'Asia/Seoul';              // 한국 시간 고정 (서머타임 없음)
const NOTIFY_LOG_LIMIT = 20;                 // 모달에 보여 줄 최근 도고기도 알림 수
const NOTIFY_FOOTNOTE = "알림을 켜면 이 기기로 폰 상단 푸시가 와요. 아이폰은 사파리에서 '홈 화면에 추가' 후 홈 화면 아이콘으로 열어야 알림이 와요.";
const TOGETHER_LOG_TEXT = (title) => `누군가 「${title}」 기도를 함께 기도했어요`;
// Firebase 콘솔 → Cloud Messaging → 웹 푸시 인증서(VAPID) 공개 키 (공개 값)
const FCM_VAPID_PUBLIC_KEY = 'BKv_Osoj0D7N1WnB941OQ2rXbM3gsNjHpJuux1vOtK6jlj4MLJ3ONEHhyj9Zap0zoCpkgao5rIa7KdOuM2_2Yis';
const NOTIFY_MAX_TOKENS = 10;                // 계정당 저장하는 기기 토큰 상한
const PUBLIC_FEED_PAGE_SIZE = 5;             // 비로그인 첫 화면 공개 기도 피드: 처음 5개 + 더보기 5개씩
const PUSH_NOTICE = {
    denied: '브라우저 알림 권한이 차단돼 있어요. 주소창의 사이트 설정에서 알림을 "허용"으로 바꿔 주세요.',
    dismissed: '알림 권한을 허용해야 푸시가 와요. 스위치를 다시 켜면 권한을 다시 묻습니다.',
    unsupported: '이 브라우저에서는 폰 푸시를 켤 수 없어요. 안드로이드는 크롬, 아이폰은 홈 화면에 추가한 앱에서 열어 주세요.',
    no_token: '이 기기의 알림 토큰을 받지 못했어요. 잠시 후 다시 시도해 주세요.',
    error: '푸시 연결 중 문제가 생겼어요. 잠시 후 다시 시도해 주세요.'
};

// 이 기기 종류 (토큰 메타데이터용)
function getPushPlatform() {
    const ua = (typeof navigator !== 'undefined' && navigator.userAgent ? navigator.userAgent : '').toLowerCase();
    if (ua.includes('android')) return 'android';
    if (ua.includes('iphone') || ua.includes('ipad') || ua.includes('ipod')) return 'ios';
    return 'web';
}

// ---------- 날짜 · 공통 유틸 ----------
// 로컬 시간대 기준 YYYY-MM-DD 문자열
function getTodayStr(date = new Date()) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

// 한국 시간(Asia/Seoul, UTC+9) 기준 YYYY-MM-DD 문자열 — 기도하기 1일 1회 기준 날짜
// (한국은 서머타임이 없어 고정 +9시간)
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
function getKstTodayStr(date = new Date()) {
    const kst = new Date(date.getTime() + KST_OFFSET_MS);
    const y = kst.getUTCFullYear();
    const m = String(kst.getUTCMonth() + 1).padStart(2, '0');
    const d = String(kst.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

// 기도하기 2회차 안내 문구 (도현님 원문 그대로)
const DAILY_PRAYER_LIMIT_MESSAGE = '기도해주셔서 감사합니다. 기도카운트는 1일1회만 됩니다.';

// 알림 시간 선택지: 06:00 ~ 23:00, 30분 간격 (HH:MM)
function getNotifyTimeOptions() {
    const list = [];
    for (let mins = NOTIFY_TIME_START_MIN; mins <= NOTIFY_TIME_END_MIN; mins += NOTIFY_TIME_STEP_MIN) {
        const hh = String(Math.floor(mins / 60)).padStart(2, '0');
        const mm = String(mins % 60).padStart(2, '0');
        list.push(`${hh}:${mm}`);
    }
    return list;
}

// 도고기도 기록의 createdAt(Timestamp·초 객체·문자열 모두 허용) → 밀리초
function getLogTimeMs(value) {
    if (!value) return 0;
    if (typeof value.toDate === 'function') {
        const t = value.toDate().getTime();
        return Number.isFinite(t) ? t : 0;
    }
    if (typeof value === 'number') return value;
    if (typeof value === 'string') {
        const t = new Date(value).getTime();
        return Number.isFinite(t) ? t : 0;
    }
    if (typeof value.seconds === 'number') return value.seconds * 1000;
    return 0;
}

// 알림 목록 시간 표기: 방금 전 / N분 전 / N시간 전 / M월 D일 (KST)
function formatNotifyLogTime(value, nowMs = Date.now()) {
    const ms = getLogTimeMs(value);
    if (!ms) return '';
    const diff = nowMs - ms;
    if (diff >= 0 && diff < 60 * 1000) return '방금 전';
    if (diff >= 0 && diff < 60 * 60 * 1000) return `${Math.floor(diff / 60000)}분 전`;
    if (diff >= 0 && diff < 24 * 60 * 60 * 1000) return `${Math.floor(diff / 3600000)}시간 전`;
    const kst = new Date(ms + KST_OFFSET_MS);
    const nowKst = new Date(nowMs + KST_OFFSET_MS);
    const sameYear = kst.getUTCFullYear() === nowKst.getUTCFullYear();
    return `${sameYear ? '' : `${kst.getUTCFullYear()}년 `}${kst.getUTCMonth() + 1}월 ${kst.getUTCDate()}일`;
}
// 기도하기 1일 1회(KST · 계정당) 판정과 다음 문서 값 계산
// - lastMyPrayerDate 가 오늘(KST)과 같으면 횟수를 올리지 않는다(counted:false).
// - 기존 문서에 lastMyPrayerDate 가 없으면(undefined/'') 오늘 첫 클릭으로 보고 카운트한다.
// - 다음 날(KST 00:00 이후)이면 날짜가 달라져 다시 카운트된다.
function planPrayerPress(data, todayStr) {
    const src = data || {};
    const current = (src.myPrayerCount !== undefined && src.myPrayerCount !== null)
        ? toNumber(src.myPrayerCount, 0)
        : toNumber(src.prayerCount, 0);
    const existingDates = Array.isArray(src.prayerDates)
        ? src.prayerDates.filter(d => isDateStr(d))
        : [];

    if (src.lastMyPrayerDate === todayStr) {
        return {
            counted: false,
            myPrayerCount: current,
            prayerCount: current,
            lastPrayedDate: isDateStr(src.lastPrayedDate) ? src.lastPrayedDate : '',
            lastMyPrayerDate: src.lastMyPrayerDate,
            prayerDates: existingDates
        };
    }

    let dates = existingDates.filter(d => d !== todayStr);
    dates.push(todayStr);
    dates.sort();
    // 최근 365일만 유지
    if (dates.length > 365) dates = dates.slice(dates.length - 365);

    const nextCount = current + 1;
    return {
        counted: true,
        myPrayerCount: nextCount,
        prayerCount: nextCount,
        lastPrayedDate: todayStr,
        lastMyPrayerDate: todayStr,
        prayerDates: dates
    };
}

function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (ch) => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    }[ch]));
}

function isDateStr(value) {
    return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function toNumber(value, fallback = 0) {
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
}

function formatDateShort(value) {
    if (!value) return '';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString('ko-KR', { year: 'numeric', month: 'short', day: 'numeric' });
}

// 모든 기도의 prayerDates(+ lastPrayedDate)를 합쳐 날짜 Set 생성 (구버전 문서 호환)
function collectPrayerDates(prayers) {
    const dates = new Set();
    prayers.forEach((p) => {
        if (Array.isArray(p.prayerDates)) {
            p.prayerDates.forEach((d) => { if (isDateStr(d)) dates.add(d); });
        }
        if (isDateStr(p.lastPrayedDate)) dates.add(p.lastPrayedDate);
    });
    return dates;
}

// 오늘 또는 어제부터 이어진 연속 기도 일수 (KST 날짜 기준)
function getStreak(prayers, now = new Date()) {
    const dates = collectPrayerDates(prayers);
    if (!dates.size) return 0;

    const kst = new Date(now.getTime() + KST_OFFSET_MS);
    let cursorMs = Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth(), kst.getUTCDate());
    const dayStr = (ms) => new Date(ms).toISOString().slice(0, 10);

    if (!dates.has(dayStr(cursorMs))) {
        cursorMs -= 24 * 60 * 60 * 1000;
        if (!dates.has(dayStr(cursorMs))) return 0;
    }

    let streak = 0;
    while (dates.has(dayStr(cursorMs))) {
        streak += 1;
        cursorMs -= 24 * 60 * 60 * 1000;
    }
    return streak;
}

// ---------- 기도 데이터 구분 (기존 데이터 100% 보존) ----------
// 2027년 기도제목: year(문자열·숫자 모두 허용)가 2027인 문서
function isTargetPrayer(p) {
    if (!p) return false;
    if (String(p.year == null ? '' : p.year).trim() === String(TARGET_YEAR)) return true;
    return String(p.prayerType == null ? '' : p.prayerType).trim() === String(TARGET_YEAR);
}

// 화면에 보여 줄 연도: year → deadline → createdAt 순으로 보완 (기존 문서 호환)
function getPrayerYear(p) {
    if (!p) return 0;
    if (p.year !== undefined && p.year !== null && String(p.year).trim() !== '') {
        const n = parseInt(String(p.year), 10);
        if (Number.isFinite(n)) return n;
    }
    if (isDateStr(p.deadline)) return Number(p.deadline.slice(0, 4));
    if (typeof p.createdAt === 'string' && /^\d{4}/.test(p.createdAt)) return Number(p.createdAt.slice(0, 4));
    return 0;
}

// 내가 누른 기도 횟수: 새 필드 myPrayerCount → 없으면 기존 prayerCount를 그대로 이어 받음
function getMyCount(p) {
    if (!p) return 0;
    if (p.myPrayerCount !== undefined && p.myPrayerCount !== null) return toNumber(p.myPrayerCount, 0);
    return toNumber(p.prayerCount, 0);
}

// 다른 사람이 누른 함께 기도 횟수
function getTogetherCount(p) {
    return p ? toNumber(p.togetherCount, 0) : 0;
}

function getOrderValue(p) {
    if (p && p.order !== undefined && p.order !== null && p.order !== '') {
        const n = Number(p.order);
        if (Number.isFinite(n)) return n;
    }
    return Number.MAX_SAFE_INTEGER;
}

function sortTargetPrayers(list) {
    return list.slice().sort((a, b) => {
        const ao = getOrderValue(a);
        const bo = getOrderValue(b);
        if (ao !== bo) return ao - bo;
        const at = new Date(a.createdAt || 0).getTime() || 0;
        const bt = new Date(b.createdAt || 0).getTime() || 0;
        if (at !== bt) return at - bt;
        return String(a.id).localeCompare(String(b.id));
    });
}

function sortPastPrayers(list) {
    return list.slice().sort((a, b) => {
        const ay = getPrayerYear(a) || 0;
        const by = getPrayerYear(b) || 0;
        if (ay !== by) return by - ay;
        const at = new Date(a.createdAt || 0).getTime() || 0;
        const bt = new Date(b.createdAt || 0).getTime() || 0;
        return bt - at;
    });
}

// ---------- 응답 기록(댓글) ----------
// prayers 문서의 answerLogs 배열에 { id, text, date, createdAt }로 여러 건을 남긴다.
// answerLogs가 없고 기존 단일 응답(answerContent)만 있는 문서는 읽기 시점에 1건으로 보여 준다(원본 문서 쓰기 없음).
function makeAnswerLogId() {
    return 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

// 날짜 오름차순(같은 날짜면 만든 순서) — 타임라인은 오래된 기록이 위, 최신 기록이 아래
function sortAnswerLogs(logs) {
    return (Array.isArray(logs) ? logs : [])
        .map((log, index) => ({ log, index }))
        .sort((a, b) => {
            const ad = a.log.date || '';
            const bd = b.log.date || '';
            if (ad !== bd) {
                if (!ad) return 1;
                if (!bd) return -1;
                return ad < bd ? -1 : 1;
            }
            const ac = a.log.createdAt || '';
            const bc = b.log.createdAt || '';
            if (ac !== bc) return ac < bc ? -1 : 1;
            return a.index - b.index;
        })
        .map(entry => entry.log);
}

// 한 기도제목의 응답 기록 목록(정렬됨). 기존 단일 응답(answerContent)도 1건으로 자동 변환해 보여 준다.
function getAnswerLogs(p) {
    if (!p) return [];
    if (Array.isArray(p.answerLogs) && p.answerLogs.length) {
        const list = p.answerLogs
            .filter(item => item && typeof item === 'object')
            .map((item, idx) => ({
                id: (typeof item.id === 'string' && item.id.trim()) ? item.id : `log-${idx + 1}`,
                text: typeof item.text === 'string' ? item.text : '',
                date: isDateStr(item.date) ? item.date : '',
                createdAt: typeof item.createdAt === 'string' ? item.createdAt : ''
            }))
            .filter(item => item.text.trim());
        if (list.length) return sortAnswerLogs(list);
    }
    // 하위 호환: answerLogs가 없고 기존 answerContent가 비어 있지 않으면 1번 기록처럼 보여 준다.
    const legacyText = typeof p.answerContent === 'string' ? p.answerContent : '';
    if (legacyText.trim()) {
        const date = isDateStr(p.answerDate) ? p.answerDate : '';
        return [{
            id: 'legacy1',
            text: legacyText,
            date,
            createdAt: date ? `${date}T00:00:00.000Z` : (typeof p.createdAt === 'string' ? p.createdAt : '')
        }];
    }
    return [];
}

// 응답 기록 목록을 저장용 필드로 만든다. 기존 단일 응답 필드도 최신 기록에 맞춰 함께 동기화한다.
function buildAnswerSyncFields(logs) {
    const sorted = sortAnswerLogs(
        (Array.isArray(logs) ? logs : [])
            .filter(log => log && typeof log.text === 'string' && log.text.trim())
            .map(log => ({
                id: log.id || makeAnswerLogId(),
                text: log.text.trim(),
                date: isDateStr(log.date) ? log.date : '',
                createdAt: log.createdAt || new Date().toISOString()
            }))
    );
    const latest = sorted.length ? sorted[sorted.length - 1] : null;
    return {
        answerLogs: sorted,
        answered: sorted.length > 0,
        answerContent: latest ? latest.text : '',
        answerDate: latest ? latest.date : ''
    };
}

function formatAnswerDate(dateStr) {
    if (!isDateStr(dateStr)) return '날짜 미상';
    const [y, m, d] = dateStr.split('-').map(Number);
    return `${y}년 ${m}월 ${d}일`;
}

// 자동 높이 조절 (한 줄짜리 textarea)
function autoGrow(el) {
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
}

function bumpEl(el) {
    if (!el) return;
    el.classList.remove('bump');
    // 리플로우 강제 후 다시 애니메이션
    void el.offsetWidth;
    el.classList.add('bump');
}

// 데이터 관리 클래스 (Firestore 기반)
class PrayerStore {
    constructor() {
        this.collection = 'prayers';
    }

    async getAll(userId) {
        if (!userId) return [];
        try {
            const snapshot = await db.collection(this.collection)
                .where('userId', '==', userId)
                .get();
            return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }))
                .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
        } catch (error) {
            console.error("데이터 불러오기 실패:", error);
            return [];
        }
    }

    // 전체 공개(isPublicFeed == true) 기도제목 목록 — 규칙에서 비로그인 포함 list 읽기 허용
    // 복합 색인이 필요 없도록 where 하나로 받은 뒤 클라이언트에서 최신순 정렬한다.
    async getPublicFeed() {
        const snapshot = await db.collection(this.collection)
            .where('isPublicFeed', '==', true)
            .get();
        return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
    }

    async save(prayer, userId) {
        if (!userId) return null;
        try {
            const newPrayer = {
                userId: userId,
                authorName: getAuthorName(),
                createdAt: new Date().toISOString(),
                answered: false,
                answerContent: '',
                answerDate: '',
                prayerCount: 0,
                myPrayerCount: 0,
                prayerDates: [],
                lastPrayedDate: '',
                lastMyPrayerDate: '',
                togetherCount: 0,
                ...prayer
            };
            // 보내는 분(작성자) 이름은 항상 저장해 공유 초대장에 표시합니다.
            if (!newPrayer.authorName) newPrayer.authorName = getAuthorName();
            const docRef = await db.collection(this.collection).add(newPrayer);
            return { id: docRef.id, ...newPrayer };
        } catch (error) {
            console.error("데이터 저장 실패:", error);
            throw error;
        }
    }

    // 기도 버튼: 계정당 1일 1회(KST 기준)만 내 기도 횟수(myPrayerCount) +1
    // - 오늘(KST) 이미 눌렀으면(lastMyPrayerDate === 오늘) 문서를 쓰지 않고 counted:false 반환
    // - 기존 문서에 lastMyPrayerDate 가 없어도 첫 클릭은 통과한다
    // - 기존 문서에 남아 있는 prayerCount도 같은 값으로 함께 맞춰 준다
    async pressPrayed(id) {
        const todayStr = getKstTodayStr();
        const docRef = db.collection(this.collection).doc(id);
        let result = null;

        try {
            await db.runTransaction(async (transaction) => {
                const doc = await transaction.get(docRef);
                if (!doc.exists) throw new Error('Document does not exist!');

                const plan = planPrayerPress(doc.data() || {}, todayStr);
                if (plan.counted) {
                    transaction.update(docRef, {
                        myPrayerCount: plan.myPrayerCount,
                        prayerCount: plan.prayerCount,
                        lastPrayedDate: plan.lastPrayedDate,
                        lastMyPrayerDate: plan.lastMyPrayerDate,
                        prayerDates: plan.prayerDates
                    });
                }
                result = plan;
            });
            return result;
        } catch (error) {
            console.error("기도 기록 실패:", error);
            throw error;
        }
    }

    async update(id, updatedFields) {
        try {
            const fields = { ...(updatedFields || {}) };
            // 수정 시에도 현재 로그인 사용자의 displayName을 authorName으로 함께 저장합니다.
            if (currentUser && !('authorName' in fields)) {
                fields.authorName = getAuthorName();
            }
            await db.collection(this.collection).doc(id).update(fields);
        } catch (error) {
            console.error("데이터 수정 실패:", error);
            throw error;
        }
    }

    async delete(id) {
        try {
            await db.collection(this.collection).doc(id).delete();
        } catch (error) {
            console.error("데이터 삭제 실패:", error);
            throw error;
        }
    }

    // 함께 기도 카운트 +1 (공유 페이지 — 비로그인 허용 규칙 그대로 사용)
    async addTogether(id) {
        try {
            await db.collection(this.collection).doc(id).update({
                togetherCount: firebase.firestore.FieldValue.increment(1)
            });
        } catch (error) {
            console.error("함께 기도 업데이트 실패:", error);
            throw error;
        }
    }

    // ---------- 알림 설정 · 도고기도 알림 기록 ----------
    async getNotificationSettings(uid) {
        if (!uid) return null;
        const snap = await db.collection('notification_settings').doc(uid).get();
        return snap.exists ? (snap.data() || {}) : null;
    }

    // UI가 다루는 필드만 merge 저장 — Worker가 쓰는 tokens·lastSentDate 등은 건드리지 않는다.
    async saveNotificationSettings(uid, fields) {
        if (!uid) return;
        await db.collection('notification_settings').doc(uid).set({
            ...fields,
            tz: NOTIFY_TZ,
            updatedAt: firebase.firestore.FieldValue.serverTimestamp()
        }, { merge: true });
    }

    // 이 기기의 FCM 토큰을 notification_settings/{uid}.tokens 배열에 중복 없이 저장한다. (merge 저장)
    async saveFcmToken(uid, token) {
        if (!uid || !token) return;
        const ref = db.collection('notification_settings').doc(uid);
        const nowIso = new Date().toISOString();
        await db.runTransaction(async (tx) => {
            const snap = await tx.get(ref);
            const data = snap.exists ? (snap.data() || {}) : {};
            const list = Array.isArray(data.tokens) ? data.tokens.filter(t => t && typeof t.token === 'string') : [];
            const next = list
                .filter(t => t.token !== token)
                .map(t => ({ token: t.token, platform: t.platform || 'web', updatedAt: t.updatedAt || nowIso }));
            next.push({ token, platform: getPushPlatform(), updatedAt: nowIso });
            tx.set(ref, {
                tokens: next.slice(-NOTIFY_MAX_TOKENS),
                tz: NOTIFY_TZ,
                updatedAt: firebase.firestore.FieldValue.serverTimestamp()
            }, { merge: true });
        });
    }

    // 로그아웃한 기기의 토큰을 목록에서 제거한다.
    async removeFcmToken(uid, token) {
        if (!uid || !token) return;
        const ref = db.collection('notification_settings').doc(uid);
        await db.runTransaction(async (tx) => {
            const snap = await tx.get(ref);
            if (!snap.exists) return;
            const data = snap.data() || {};
            const list = Array.isArray(data.tokens) ? data.tokens.filter(t => t && typeof t.token === 'string') : [];
            const next = list.filter(t => t.token !== token);
            if (next.length === list.length) return;
            tx.set(ref, {
                tokens: next,
                updatedAt: firebase.firestore.FieldValue.serverTimestamp()
            }, { merge: true });
        });
    }

    // 도고기도 알림 목록: ownerId == 내 uid 문서를 조회한 뒤 클라이언트에서 최신순 정렬 (복합 색인 불필요)
    async getTogetherLogs(uid) {
        if (!uid) return [];
        const snapshot = await db.collection('together_logs').where('ownerId', '==', uid).get();
        return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
    }

    async markTogetherLogsRead(ids) {
        const list = (Array.isArray(ids) ? ids : []).filter(Boolean);
        if (!list.length) return;
        const batch = db.batch();
        list.forEach(id => {
            batch.update(db.collection('together_logs').doc(id), { read: true });
        });
        await batch.commit();
    }

    // 공유 초대장의 '아멘' 성공 뒤 익명 도고기도 기록 생성 — 이름 등은 저장하지 않는다.
    async addTogetherLog(prayer) {
        if (!prayer || !prayer.id || !prayer.userId) return;
        const title = typeof prayer.title === 'string' ? prayer.title.trim().slice(0, 200) : '';
        if (!title) return;
        await db.collection('together_logs').add({
            ownerId: prayer.userId,
            prayerId: prayer.id,
            prayerTitle: title,
            createdAt: firebase.firestore.FieldValue.serverTimestamp(),
            read: false
        });
    }
}

const store = new PrayerStore();
let currentUser = null;

// 보내는 분(작성자) 표시 이름: 로그인 사용자의 displayName, 없으면 '소중한 분'
const DEFAULT_AUTHOR_NAME = '소중한 분';
function getAuthorName() {
    const name = currentUser && typeof currentUser.displayName === 'string' ? currentUser.displayName.trim() : '';
    return name || DEFAULT_AUTHOR_NAME;
}

function getUserDisplayName(user) {
    return user && typeof user.displayName === 'string' ? user.displayName.trim() : '';
}

// ---------- 홈 화면 바로가기 (PWA 설치) ----------
// Android Chrome 등은 beforeinstallprompt 이벤트를 건네면 버튼 클릭 때 시스템 설치 팝업(prompt())을 바로 띄우고,
// iOS Safari·인앱 브라우저·팝업이 없는 환경은 환경에 맞는 단계 안내 모달을 보여 준다.
const INSTALL_MODAL_TITLE = '📲 홈 화면에 바로가기';
const INSTALL_DEFAULT_URL = 'https://prayerwebimc.pages.dev/';

// 앱 안 브라우저(카카오톡·네이버·인스타그램 등) 판별 — 기존 Utils.isInAppBrowser와 같은 기준
function isInAppUserAgent(ua) {
    const s = String(ua || '').toLowerCase();
    return s.indexOf('kakao') > -1 || s.indexOf('line') > -1 || s.indexOf('naver') > -1
        || s.indexOf('facebook') > -1 || s.indexOf('instagram') > -1;
}

// 설치 버튼을 눌렀을 때 할 일을 가른다.
// standalone: 이미 홈 화면 앱으로 실행 중 · prompt: 설치 팝업 가능 · ios/inapp/android/desktop: 단계 안내
function detectInstallKind(opts) {
    const o = opts || {};
    const ua = String(o.ua || '').toLowerCase();
    if (o.standalone) return 'standalone';
    if (o.hasPrompt) return 'prompt';
    if (isInAppUserAgent(ua)) return 'inapp';
    const isIOS = /iphone|ipad|ipod/.test(ua) || (ua.indexOf('macintosh') > -1 && o.touch === true);
    if (isIOS) return 'ios';
    if (ua.indexOf('android') > -1) return 'android';
    return 'desktop';
}

const Install = {
    deferredPrompt: null,   // beforeinstallprompt 이벤트 (한 번만 prompt()를 받는다)
    installed: false,       // appinstalled 이벤트를 받았는지

    isStandalone() {
        try {
            if (window.navigator.standalone === true) return true;
            return !!(window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
        } catch (err) {
            return false;
        }
    },

    // 이미 홈 화면 앱으로 열고 있으면(또는 방금 설치했으면) 버튼을 숨긴다.
    syncButton() {
        const btn = document.getElementById('btn-install');
        if (!btn) return;
        btn.classList.toggle('hidden', this.installed || this.isStandalone());
    },

    // beforeinstallprompt는 페이지 로드 직후 한 번만 올 수 있어 스크립트가 평가될 때 바로 잡아 둔다.
    attach() {
        this.syncButton();
        window.addEventListener('beforeinstallprompt', (e) => {
            e.preventDefault();
            this.deferredPrompt = e;
        });
        window.addEventListener('appinstalled', () => {
            this.deferredPrompt = null;
            this.installed = true;
            this.syncButton();
            try { UI.showToast('홈 화면에 추가했어요 📲'); } catch (err) { /* ignore */ }
        });
    }
};

// UI 관리자
const UI = {
    view: 'notebook',          // 'notebook' (2027년 기도노트) | 'past' (이전 기도제목)
    pastYearFilter: 'all',     // 'all' | 연도 문자열 | 'none'
    prayers: [],
    prayers2027: [],
    pastPrayers: [],
    onboard: { count: 0, drafts: [] },
    publicFeed: { items: [], shown: 0 },   // 비로그인 첫 화면 공개 기도 피드 (5개씩 노출)
    answerModal: null,        // 열려 있는 응답 기록 모달 상태 { prayerId, editingId, addDate }
    previewMode: false,       // __pwPreview로 띄운 QA 모드 (Firestore에 쓰지 않음)
    verseIndex: null,         // 추천 말씀 인덱스 (bible/topics_index.json, 한 번만 불러옴)
    _verseIndexPromise: null,
    _verseRecoCleanup: null,  // 기도제목 모달의 추천 말씀 상태 정리용
    pendingHomeAfterLogin: false,
    _toastTimer: null,
    notify: {
        open: false,
        loaded: false,
        settings: { notifyEnabled: false, notifyTime: NOTIFY_DEFAULT_TIME, togetherNotify: false },
        logs: [],
        notice: '',
        lastPushSyncAt: 0,
        saveChain: Promise.resolve()
    },

    init() {
        this.main = document.getElementById('main-content');
        this.modal = document.getElementById('modal-overlay');
        const loginBtn = document.getElementById('btn-login');
        const logoutBtn = document.getElementById('btn-logout');

        if (!this.main || !this.modal || !loginBtn) {
            console.error('필수 DOM 요소를 찾을 수 없습니다.');
            return;
        }

        // 로그인 이벤트 (가장 먼저 바인딩)
        loginBtn.addEventListener('click', async (e) => {
            e.preventDefault();
            console.log("Login button clicked");
            googleProvider.setCustomParameters({ prompt: 'select_account' });

            try {
                await auth.signInWithPopup(googleProvider);
            } catch (error) {
                console.error("Login error:", error);
                if (error.code === 'auth/popup-blocked') {
                    await auth.signInWithRedirect(googleProvider);
                } else if (error.code === 'auth/cancelled-popup-request' || error.code === 'auth/popup-closed-by-user') {
                    // 사용자가 팝업을 닫거나 취소한 경우 알림을 띄우지 않음
                } else {
                    alert("로그인 중 오류가 발생했습니다: " + error.message);
                }
            }
        });

        if (logoutBtn) {
            logoutBtn.onclick = async () => {
                // 로그아웃 전에 이 기기의 푸시 토큰을 정리해 다른 계정으로 남지 않게 한다.
                try { await Push.clearOnLogout(); } catch (err) { console.warn('로그아웃 푸시 정리 실패:', err); }
                auth.signOut();
            };
        }
        Push.bindForegroundMessage();

        // 🔔 알림 버튼 (로그인 상태에서만 보임)
        const bellBtn = document.getElementById('btn-notify');
        if (bellBtn) {
            bellBtn.addEventListener('click', () => this.openNotifyModal());
        }

        // 📲 홈 화면 바로가기 버튼 (로그인 전후 모두 보이고, 홈 화면 앱으로 열면 숨김)
        const installBtn = document.getElementById('btn-install');
        if (installBtn) {
            installBtn.addEventListener('click', () => this.onInstallClick());
        }

        // 카드 ⋯ 메뉴: 카드 바깥을 클릭하거나 ESC를 누르면 닫힌다.
        document.addEventListener('click', (e) => {
            if (!e.target.closest || !e.target.closest('.pcard-menu-wrap')) this.closeCardMenus();
        });
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') this.closeCardMenus();
        });

        // 인증 상태 변경 감지
        auth.onAuthStateChanged(user => {
            if (user) {
                currentUser = user;
                loginBtn.classList.add('hidden');
                document.getElementById('user-profile').classList.remove('hidden');
                const photoEl = document.getElementById('user-photo');
                if (photoEl) {
                    if (user.photoURL) {
                        photoEl.src = user.photoURL;
                        photoEl.style.display = '';
                    } else {
                        photoEl.removeAttribute('src');
                        photoEl.style.display = 'none';
                    }
                }
                this.setNotifyBellVisible(true);
                this.loadNotifyData();
                this.handleInitialView();
            } else {
                currentUser = null;
                loginBtn.classList.remove('hidden');
                document.getElementById('user-profile').classList.add('hidden');
                this.setNotifyBellVisible(false);
                this.resetNotifyState();
                this.handleInitialView();
            }
        });

        // 리다이렉트 결과 처리 (모바일/리다이렉트 대응)
        auth.getRedirectResult()
            .then((result) => {
                if (result && result.user) {
                    console.log("Redirect login success");
                }
            })
            .catch((error) => {
                console.error("Redirect login error:", error);
                if (error.code !== 'auth/no-current-user') {
                    alert("로그인 과정에서 오류가 발생했습니다: " + error.message);
                }
            });

        // 기타 네비게이션 이벤트
        document.getElementById('close-modal').onclick = () => this.closeModal();
        window.onclick = (e) => { if (e.target === this.modal) this.closeModal(); };
        document.getElementById('go-home').onclick = () => {
            const url = new URL(window.location);
            url.searchParams.delete('share');
            window.history.pushState({}, '', url);
            this.view = 'notebook';
            this.renderHome();
        };
    },

    // 초기 뷰 결정 (공유 링크인지 일반 접속인지)
    async handleInitialView() {
        const urlParams = new URLSearchParams(window.location.search);
        const shareId = urlParams.get('share');

        // 공유 초대장의 '나도 2027년 기도노트 시작하기'로 로그인한 경우: 로그인 완료 후 내 기도노트 홈으로 이동
        let pendingStart = this.pendingHomeAfterLogin;
        try {
            pendingStart = pendingStart || sessionStorage.getItem('pw_start_after_login') === '1';
        } catch (err) { /* 저장소 접근 불가 시 무시 */ }
        if (pendingStart) {
            this.pendingHomeAfterLogin = false;
            try { sessionStorage.removeItem('pw_start_after_login'); } catch (err) { /* ignore */ }
            if (currentUser) {
                const url = new URL(window.location);
                url.searchParams.delete('share');
                window.history.pushState({}, '', url);
                this.view = 'notebook';
                this.renderHome();
                return;
            }
        }

        if (shareId) {
            await this.renderSharedPrayer(shareId);
        } else {
            this.renderHome();
        }
    },

    async renderHome() {
        const url = new URL(window.location);
        if (url.searchParams.has('share')) {
            url.searchParams.delete('share');
            window.history.pushState({}, '', url);
        }
        if (!currentUser) {
            this.renderIntro();
            return;
        }
        this.main.innerHTML = '<div class="loading-box">기도노트를 불러오는 중...</div>';
        const all = await store.getAll(currentUser.uid);
        this.setPrayers(all);
        this.renderLoggedInView();
    },

    setPrayers(all) {
        this.prayers = Array.isArray(all) ? all : [];
        this.prayers2027 = sortTargetPrayers(this.prayers.filter(p => isTargetPrayer(p)));
        this.pastPrayers = sortPastPrayers(this.prayers.filter(p => !isTargetPrayer(p)));
    },

    async reloadAndRender() {
        if (!currentUser) {
            this.renderIntro();
            return;
        }
        const all = await store.getAll(currentUser.uid);
        this.setPrayers(all);
        this.renderLoggedInView();
    },

    renderLoggedInView() {
        if (this.view === 'past') {
            this.renderPast();
            return;
        }
        if (!this.prayers2027.length) {
            this.renderOnboarding();
            return;
        }
        this.renderNotebook();
    },

    // ---------- 로그인 전 인트로 ----------
    renderIntro() {
        const tpl = document.getElementById('intro-view');
        if (!tpl) return;
        this.main.innerHTML = '';
        this.main.appendChild(tpl.content.cloneNode(true));
        const introLoginBtn = document.getElementById('intro-login-btn');
        if (introLoginBtn) {
            introLoginBtn.addEventListener('click', (e) => {
                e.preventDefault();
                const navLoginBtn = document.getElementById('btn-login');
                if (navLoginBtn) navLoginBtn.click();
            });
        }
        this.loadPublicFeed();
    },

    // ---------- 공개 기도 피드 (비로그인 첫 화면 · 전체 공개 기도제목) ----------
    // isPublicFeed == true 인 문서만 보여 주고, 작성자는 항상 '익명'으로만 표시한다.
    // (작성자 실명·이메일·UID·userId 는 화면에 절대 노출하지 않는다)
    async loadPublicFeed() {
        try {
            const items = await store.getPublicFeed();
            this.setPublicFeed(items);
        } catch (err) {
            // 규칙 반영 전이거나 네트워크 문제면 섹션을 조용히 감춘다.
            console.warn('공개 기도제목을 불러오지 못했습니다:', err);
            const section = document.getElementById('public-feed');
            if (section) section.classList.add('hidden');
        }
    },

    setPublicFeed(items) {
        const list = Array.isArray(items) ? items.slice() : [];
        list.sort((a, b) => new Date((b && b.createdAt) || 0) - new Date((a && a.createdAt) || 0));
        this.publicFeed = { items: list, shown: 0 };

        const section = document.getElementById('public-feed');
        const head = document.getElementById('public-feed-head');
        const listEl = document.getElementById('public-feed-list');
        const emptyEl = document.getElementById('public-feed-empty');
        const moreBtn = document.getElementById('public-feed-more');
        if (!section || !head || !listEl || !emptyEl || !moreBtn) return;

        section.classList.remove('hidden');
        listEl.innerHTML = '';
        if (!list.length) {
            head.classList.add('hidden');
            listEl.classList.add('hidden');
            emptyEl.classList.remove('hidden');
            moreBtn.classList.add('hidden');
            return;
        }
        head.classList.remove('hidden');
        listEl.classList.remove('hidden');
        emptyEl.classList.add('hidden');
        listEl.onclick = (e) => {
            const btn = e.target && e.target.closest ? e.target.closest('.public-feed-together') : null;
            if (btn) this.onPublicFeedTogether();
        };
        moreBtn.onclick = () => this.showMorePublicFeed();
        this.showMorePublicFeed();
    },

    showMorePublicFeed() {
        const st = this.publicFeed || { items: [], shown: 0 };
        const listEl = document.getElementById('public-feed-list');
        const moreBtn = document.getElementById('public-feed-more');
        if (!listEl || !moreBtn || !Array.isArray(st.items)) return;

        const next = st.items.slice(st.shown, st.shown + PUBLIC_FEED_PAGE_SIZE);
        if (!next.length) {
            moreBtn.classList.add('hidden');
            return;
        }
        listEl.insertAdjacentHTML('beforeend', next.map(p => this.createPublicFeedCard(p)).join(''));
        st.shown += next.length;
        moreBtn.classList.toggle('hidden', st.shown >= st.items.length);
    },

    createPublicFeedCard(p) {
        const title = p && typeof p.title === 'string' ? escapeHtml(p.title) : '';
        const together = getTogetherCount(p);
        return `
            <article class="public-feed-card">
                <span class="public-feed-author">익명</span>
                <h3 class="public-feed-title">${title}</h3>
                <div class="public-feed-foot">
                    <span class="public-feed-count">🙏 함께 기도 <strong>${together}</strong>회</span>
                    <button type="button" class="public-feed-together">함께 기도하기</button>
                </div>
            </article>
        `;
    },

    onPublicFeedTogether() {
        this.showToast('로그인하면 함께 기도할 수 있어요 🙏', { notice: true, duration: 2600 });
    },

    // ---------- 2027년 첫 진입: 몇 개의 기도제목을 정했나요? ----------
    renderOnboarding() {
        const quick = Array.from({ length: 10 }, (_, i) => `<button type="button" class="num-btn" data-count="${i + 1}">${i + 1}</button>`).join('');

        this.main.innerHTML = `
            <section class="onboard-view" aria-label="2027년 기도제목 정하기">
                <div class="onboard-hero">
                    <h1 class="onboard-q">2027년, 몇 개의 기도제목을 정하셨나요?</h1>
                    <p class="onboard-sub">숫자를 고르면 그만큼 기도제목 칸이 열립니다. 정한 기도제목은 다음에 들어오면 바로 보이고, 기도 버튼을 누르면 내 기도·함께 기도 횟수가 나란히 쌓입니다.</p>
                </div>

                <div class="ob-step" id="ob-step-count">
                    <div class="num-grid" role="group" aria-label="1부터 10까지 빠른 선택">
                        ${quick}
                    </div>
                    <div class="num-custom">
                        <label for="ob-count-input">직접 입력</label>
                        <input id="ob-count-input" type="number" min="1" max="${MAX_ONBOARD_COUNT}" inputmode="numeric" placeholder="1~${MAX_ONBOARD_COUNT}">
                        <span class="num-custom-unit">개</span>
                        <button type="button" class="btn-soft" id="ob-count-apply">선택</button>
                    </div>
                    <p class="ob-hint" id="ob-hint">최대 ${MAX_ONBOARD_COUNT}개까지 정할 수 있어요.</p>
                </div>

                <div class="ob-step hidden" id="ob-step-entries">
                    <div class="ob-entries-head">
                        <h2 class="ob-entries-title"><strong id="ob-count-label">0</strong>개의 기도제목</h2>
                        <button type="button" class="txt-action-btn" id="ob-change-count">개수 다시 선택</button>
                    </div>
                    <div class="ob-entries" id="ob-entries"></div>
                    <div class="ob-actions">
                        <button type="button" class="btn-primary-lg" id="ob-submit">2027년 기도제목 등록하기</button>
                        <p class="ob-hint">각 칸에 적은 내용만 등록됩니다. 빈 칸은 건너뛰어요.</p>
                    </div>
                </div>

                <div class="onboard-past-link">
                    <button type="button" class="link-btn" id="ob-to-past">이전 기도제목 보러 가기 →</button>
                </div>
            </section>
        `;

        this.onboard = { count: 0, drafts: [] };

        this.main.querySelectorAll('.num-btn').forEach(btn => {
            btn.onclick = () => this.setOnboardCount(Number(btn.dataset.count));
        });

        const applyBtn = document.getElementById('ob-count-apply');
        const customInput = document.getElementById('ob-count-input');
        const hintEl = document.getElementById('ob-hint');
        const applyCustom = () => {
            const raw = parseInt(customInput.value, 10);
            if (!Number.isFinite(raw) || raw < 1) {
                if (hintEl) hintEl.textContent = `1부터 ${MAX_ONBOARD_COUNT} 사이의 숫자를 입력해 주세요.`;
                customInput.focus();
                return;
            }
            const n = Math.min(MAX_ONBOARD_COUNT, raw);
            if (raw > MAX_ONBOARD_COUNT && hintEl) hintEl.textContent = `최대 ${MAX_ONBOARD_COUNT}개까지 정할 수 있어서 ${MAX_ONBOARD_COUNT}개로 맞췄어요.`;
            this.setOnboardCount(n);
        };
        if (applyBtn) applyBtn.onclick = applyCustom;
        if (customInput) customInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') { e.preventDefault(); applyCustom(); }
        });

        const changeBtn = document.getElementById('ob-change-count');
        if (changeBtn) changeBtn.onclick = () => {
            const entriesStep = document.getElementById('ob-step-entries');
            const countStep = document.getElementById('ob-step-count');
            if (entriesStep) entriesStep.classList.add('hidden');
            if (countStep) countStep.classList.remove('hidden');
            this.main.querySelectorAll('.num-btn').forEach(b => b.classList.toggle('selected', Number(b.dataset.count) === this.onboard.count));
            window.scrollTo({ top: 0, behavior: 'smooth' });
        };

        const submitBtn = document.getElementById('ob-submit');
        if (submitBtn) submitBtn.onclick = () => this.submitOnboarding();

        const toPast = document.getElementById('ob-to-past');
        if (toPast) toPast.onclick = () => {
            this.view = 'past';
            this.renderLoggedInView();
            window.scrollTo({ top: 0, behavior: 'smooth' });
        };
    },

    setOnboardCount(n) {
        n = Math.max(1, Math.min(MAX_ONBOARD_COUNT, parseInt(n, 10) || 0));
        const prev = this.onboard.drafts || [];
        const drafts = [];
        for (let i = 0; i < n; i++) {
            drafts.push(prev[i] ? prev[i] : { title: '', isPublic: false });
        }
        this.onboard = { count: n, drafts };

        const countStep = document.getElementById('ob-step-count');
        const entriesStep = document.getElementById('ob-step-entries');
        if (countStep) countStep.classList.add('hidden');
        if (entriesStep) entriesStep.classList.remove('hidden');
        const label = document.getElementById('ob-count-label');
        if (label) label.textContent = String(n);
        this.renderOnboardEntries();
        if (entriesStep) entriesStep.scrollIntoView({ behavior: 'smooth', block: 'start' });
    },

    renderOnboardEntries() {
        const wrap = document.getElementById('ob-entries');
        if (!wrap) return;
        const drafts = this.onboard.drafts || [];

        wrap.innerHTML = drafts.map((d, i) => `
            <div class="ob-entry" data-idx="${i}">
                <span class="ob-num" aria-hidden="true">${i + 1}</span>
                <textarea class="ob-input" data-idx="${i}" rows="1" maxlength="200" aria-label="${i + 1}번 기도제목" placeholder="${i + 1}번 기도제목을 적어 주세요">${escapeHtml(d.title)}</textarea>
                <label class="ob-vis" title="공개로 설정하면 카톡 등으로 공유할 수 있어요">
                    <input type="checkbox" class="ob-public" data-idx="${i}" ${d.isPublic ? 'checked' : ''}>
                    <span>공개</span>
                </label>
            </div>
        `).join('');

        wrap.querySelectorAll('.ob-input').forEach(el => {
            autoGrow(el);
            el.addEventListener('input', () => {
                const idx = Number(el.dataset.idx);
                if (this.onboard.drafts[idx]) this.onboard.drafts[idx].title = el.value;
                autoGrow(el);
            });
        });
        wrap.querySelectorAll('.ob-public').forEach(el => {
            el.addEventListener('change', () => {
                const idx = Number(el.dataset.idx);
                if (this.onboard.drafts[idx]) this.onboard.drafts[idx].isPublic = el.checked;
            });
        });
    },

    async submitOnboarding() {
        if (!currentUser) return;
        const drafts = this.onboard.drafts || [];
        const filled = drafts
            .map(d => ({ title: (d.title || '').trim(), isPublic: !!d.isPublic }))
            .filter(d => d.title);

        if (!filled.length) {
            this.showToast('기도제목을 한 개 이상 적어 주세요');
            const first = document.querySelector('.ob-input');
            if (first) first.focus();
            return;
        }
        const empty = drafts.length - filled.length;
        if (empty > 0 && !confirm(`빈 칸 ${empty}개는 건너뛰고 ${filled.length}개만 등록할까요?`)) return;

        const btn = document.getElementById('ob-submit');
        if (btn) btn.disabled = true;

        try {
            for (let i = 0; i < filled.length; i++) {
                if (btn) btn.textContent = `등록 중… (${i + 1}/${filled.length})`;
                await store.save({
                    title: filled[i].title,
                    type: 'annual',
                    year: TARGET_YEAR,
                    order: i + 1,
                    isPublic: filled[i].isPublic ? 'public' : 'private'
                }, currentUser.uid);
            }
            this.showToast(`2027년 기도제목 ${filled.length}개를 등록했습니다 🙏`);
            this.view = 'notebook';
            await this.reloadAndRender();
        } catch (err) {
            console.error('2027년 기도제목 등록 실패:', err);
            if (btn) {
                btn.disabled = false;
                btn.textContent = '2027년 기도제목 등록하기';
            }
            alert('등록 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.');
        }
    },

    // ---------- 메인: 2027년 기도노트 ----------
    // 기도제목이 주인공. 요약·탭·부제 없이 카드와 기도하기 버튼만 조용하게 보여 준다.
    renderNotebook() {
        const list = this.prayers2027;
        const pastCount = this.pastPrayers.length;
        const pastLabel = pastCount > 0
            ? `이전 기도제목 (${pastCount}) →`
            : '이전 기도제목 →';

        this.main.innerHTML = `
            <section class="notebook-view" aria-label="2027년 기도 목록">
                <div class="prayer-list" id="home-prayer-list">
                    ${list.map((p, i) => this.createPrayerCard(p, i + 1)).join('')}
                </div>

                <div class="nb-footer-actions">
                    <button type="button" class="btn-add-2027" id="btn-add-2027">+ 기도제목 추가</button>
                    <button type="button" class="btn-past-link" id="btn-go-past">${pastLabel}</button>
                </div>
            </section>
        `;

        this.bindNotebookEvents();
    },

    createPrayerCard(p, no) {
        const logs = getAnswerLogs(p);
        const hasLogs = logs.length > 0;
        const latestLog = hasLogs ? logs[logs.length - 1] : null;
        const isAnswered = hasLogs || p.answered === true;
        const isPublic = p.isPublic === 'public';
        const my = getMyCount(p);
        const tg = getTogetherCount(p);
        const noLabel = String(no).padStart(2, '0');

        return `
            <article class="pcard ${isAnswered ? 'answered' : ''}" id="prayer-${p.id}" data-id="${p.id}">
                <div class="pcard-top">
                    <span class="pcard-no" aria-label="${no}번 기도제목">${noLabel}</span>
                    <div class="pcard-menu-wrap">
                        <button type="button" class="btn-more" data-id="${p.id}" aria-haspopup="menu" aria-expanded="false" aria-label="${no}번 기도제목 메뉴">⋯</button>
                        <div class="pcard-menu hidden" role="menu" aria-label="${no}번 기도제목 메뉴">
                            <div class="pcard-menu-status">${isPublic ? '🌐 공개 중' : '🔒 비공개'}</div>
                            <button type="button" class="menu-item btn-share" data-id="${p.id}" role="menuitem">🔗 공유 링크 복사</button>
                            <button type="button" class="menu-item btn-toggle-public" data-id="${p.id}" role="menuitem">${isPublic ? '🔒 비공개로 전환' : '🌐 공개로 전환'}</button>
                            <button type="button" class="menu-item btn-edit" data-id="${p.id}" role="menuitem">✏️ 수정</button>
                            <button type="button" class="menu-item btn-answer" data-id="${p.id}" role="menuitem">💬 응답 기록${hasLogs ? ` (${logs.length})` : ''}</button>
                            <button type="button" class="menu-item danger btn-delete" data-id="${p.id}" role="menuitem">🗑 삭제</button>
                        </div>
                    </div>
                </div>

                <h3 class="pcard-title">${escapeHtml(p.title)}</h3>

                <div class="pcard-pray">
                    <button type="button" class="btn-prayed" data-id="${p.id}" aria-label="기도하기 · 내 기도 ${my}회">
                        <span class="bp-label"><span aria-hidden="true">🙏</span> 기도하기</span>
                        <span class="bp-count"><strong class="bp-num" id="my-count-${p.id}">${my}</strong><span class="bp-unit">회</span></span>
                    </button>
                    <div class="cp-cell dogo" aria-label="도고기도">
                        <span class="cp-label">도고기도</span>
                        <span class="cp-val"><strong class="cp-num" id="tg-count-${p.id}">${tg}</strong><span class="cp-unit">회</span></span>
                    </div>
                    <button type="button" class="btn-request btn-share-request" data-id="${p.id}" aria-label="이 기도제목 기도요청 보내기">
                        <span aria-hidden="true">🔗</span> 기도요청
                    </button>
                </div>

                ${hasLogs ? `
                    <button type="button" class="answer-summary" data-id="${p.id}" aria-label="응답 기록 ${logs.length}건 보기">
                        <span class="as-count">💬 응답 기록 ${logs.length}건</span>
                        <span class="as-dot" aria-hidden="true">·</span>
                        <span class="as-preview">${escapeHtml(latestLog.text.replace(/\s+/g, ' '))}</span>
                    </button>
                ` : ''}
            </article>
        `;
    },

    closeCardMenus() {
        if (!this.main) return;
        this.main.querySelectorAll('.pcard-menu').forEach(menu => menu.classList.add('hidden'));
        this.main.querySelectorAll('.btn-more').forEach(btn => btn.setAttribute('aria-expanded', 'false'));
    },

    bindNotebookEvents() {
        const addBtn = document.getElementById('btn-add-2027');
        if (addBtn) addBtn.onclick = () => this.openPrayerForm2027(null);

        const goPastBtn = document.getElementById('btn-go-past');
        if (goPastBtn) goPastBtn.onclick = () => {
            this.closeCardMenus();
            this.view = 'past';
            this.renderLoggedInView();
            window.scrollTo({ top: 0, behavior: 'smooth' });
        };

        this.main.querySelectorAll('.btn-prayed').forEach(btn => {
            btn.onclick = () => this.onPrayClick(btn);
        });

        // 카드 오른쪽 위 ⋯ 버튼으로 부수 기능 메뉴 열기/닫기
        this.main.querySelectorAll('.btn-more').forEach(btn => {
            btn.onclick = (e) => {
                e.stopPropagation();
                const wrap = btn.closest('.pcard-menu-wrap');
                const menu = wrap ? wrap.querySelector('.pcard-menu') : null;
                if (!menu) return;
                const willOpen = menu.classList.contains('hidden');
                this.closeCardMenus();
                if (willOpen) {
                    menu.classList.remove('hidden');
                    btn.setAttribute('aria-expanded', 'true');
                }
            };
        });
        this.main.querySelectorAll('.pcard-menu').forEach(menu => {
            menu.onclick = (e) => e.stopPropagation();
        });

        this.main.querySelectorAll('.btn-share').forEach(btn => {
            btn.onclick = () => { this.closeCardMenus(); this.sharePrayer(btn.dataset.id); };
        });
        this.main.querySelectorAll('.btn-share-request').forEach(btn => {
            btn.onclick = () => { this.closeCardMenus(); this.sharePrayer(btn.dataset.id); };
        });
        this.main.querySelectorAll('.btn-toggle-public').forEach(btn => {
            btn.onclick = async () => {
                const id = btn.dataset.id;
                this.closeCardMenus();
                const target = this.prayers.find(x => x.id === id);
                if (!target) return;
                if (target.isPublic === 'public') {
                    if (!confirm('비공개로 전환하면 기존 공유 링크로 기도제목이 보이지 않습니다. 비공개로 바꿀까요?')) return;
                    try {
                        await store.update(id, { isPublic: 'private' });
                        this.showToast('비공개로 전환했습니다');
                        await this.reloadAndRender();
                    } catch (err) {
                        console.error('비공개 전환 실패:', err);
                        alert('변경에 실패했습니다. 잠시 후 다시 시도해 주세요.');
                    }
                } else {
                    if (!confirm('이 기도제목을 공개로 전환할까요?\n공유 링크를 받은 사람은 기도제목과 작성자 이름을 볼 수 있어요.')) return;
                    try {
                        await store.update(id, { isPublic: 'public', authorName: getAuthorName() });
                        this.showToast('공개로 전환했습니다');
                        await this.reloadAndRender();
                    } catch (err) {
                        console.error('공개 전환 실패:', err);
                        alert('변경에 실패했습니다. 잠시 후 다시 시도해 주세요.');
                    }
                }
            };
        });
        this.main.querySelectorAll('.btn-edit').forEach(btn => {
            btn.onclick = () => {
                this.closeCardMenus();
                const p = this.prayers2027.find(x => x.id === btn.dataset.id);
                if (p) this.openPrayerForm2027(p);
            };
        });
        this.main.querySelectorAll('.btn-answer').forEach(btn => {
            btn.onclick = () => { this.closeCardMenus(); this.openAnswerLogModal(btn.dataset.id); };
        });
        this.main.querySelectorAll('.answer-summary').forEach(btn => {
            btn.onclick = () => { this.closeCardMenus(); this.openAnswerLogModal(btn.dataset.id); };
        });
        this.main.querySelectorAll('.btn-delete').forEach(btn => {
            btn.onclick = () => { this.closeCardMenus(); this.onDeleteClick(btn.dataset.id); };
        });
    },

    async onPrayClick(btn) {
        const id = btn.dataset.id;
        if (!id || btn.disabled) return;
        btn.disabled = true;
        btn.classList.add('praying');

        try {
            const target = this.prayers.find(p => p.id === id);
            // 프리뷰 모드에서는 Firestore를 건드리지 않고 메모리에서만 같은 규칙을 적용
            const isPreview = this.previewMode || !currentUser || currentUser.uid === 'preview-user';
            const res = isPreview
                ? planPrayerPress(target || {}, getKstTodayStr())
                : await store.pressPrayed(id);

            if (target) {
                target.myPrayerCount = res.myPrayerCount;
                target.prayerCount = res.prayerCount;
                target.prayerDates = res.prayerDates;
                target.lastPrayedDate = res.lastPrayedDate;
                target.lastMyPrayerDate = res.lastMyPrayerDate;
            }

            // 오늘(KST) 이미 기도한 기도제목이면 횟수를 올리지 않고 안내만 띄운다
            if (!res.counted) {
                this.showToast(DAILY_PRAYER_LIMIT_MESSAGE, { notice: true, duration: 3600 });
                return;
            }

            const myEl = document.getElementById(`my-count-${id}`);
            if (myEl) {
                myEl.textContent = String(res.myPrayerCount);
                bumpEl(myEl);
            }

            const streak = getStreak(this.prayers2027);
            this.showToast(streak > 1
                ? `🙏 기도했습니다 · 내 기도 ${res.myPrayerCount}회 · 🔥 ${streak}일 연속`
                : `🙏 기도했습니다 · 내 기도 ${res.myPrayerCount}회`);
        } catch (err) {
            console.error('기도 기록 저장 실패:', err);
            alert('기도 기록 저장에 실패했습니다. 잠시 후 다시 시도해 주세요.');
        } finally {
            btn.disabled = false;
            setTimeout(() => btn.classList.remove('praying'), 350);
        }
    },

    async onDeleteClick(id) {
        if (!confirm('이 기도 제목을 삭제할까요? 삭제하면 되돌릴 수 없습니다.')) return;
        try {
            await store.delete(id);
            this.showToast('기도 제목을 삭제했습니다');
            await this.reloadAndRender();
        } catch (err) {
            console.error('기도 삭제 실패:', err);
            alert('기도 제목 삭제에 실패했습니다. 잠시 후 다시 시도해 주세요.');
        }
    },

    async sharePrayer(id) {
        const target = this.prayers.find(item => item.id === id);
        if (!target) return;

        let changed = false;
        if (target.isPublic !== 'public') {
            if (!confirm('이 기도제목을 공개로 전환하고 공유 링크를 복사할까요?\n공유 링크를 받은 사람은 기도제목과 작성자 이름을 볼 수 있어요.')) return;
            try {
                const authorName = getAuthorName();
                await store.update(id, { isPublic: 'public', authorName });
                target.isPublic = 'public';
                target.authorName = authorName;
                changed = true;
            } catch (err) {
                console.error('공개 전환 실패:', err);
                alert('공개 전환에 실패했습니다. 잠시 후 다시 시도해 주세요.');
                return;
            }
        } else {
            const authorName = getAuthorName();
            if (target.authorName !== authorName) {
                try {
                    await store.update(id, { authorName });
                    target.authorName = authorName;
                } catch (err) {
                    console.warn('공유 작성자 이름 저장 실패:', err);
                }
            }
        }

        const shareUrl = `${window.location.origin}${window.location.pathname}?share=${id}`;
        let copied = false;
        try {
            await navigator.clipboard.writeText(shareUrl);
            copied = true;
        } catch (err) {
            console.error('Link copy failed:', err);
        }

        if (changed) this.renderLoggedInView();
        if (copied) {
            this.showToast('🔗 공유 링크를 복사했습니다. 카톡으로 보내 보세요');
        } else {
            window.prompt('아래 공유 링크를 복사해 주세요:', shareUrl);
        }
    },

    // ---------- 2027년 기도제목 추가/수정 ----------
    openPrayerForm2027(editData = null) {
        if (!currentUser) return alert('로그인이 필요한 기능입니다.');
        const isEdit = !!editData;
        const pub = isEdit && editData.isPublic === 'public';
        const feedPublic = isEdit && editData.isPublicFeed === true;

        this.showModal(isEdit ? '2027년 기도제목 수정' : '2027년 기도제목 추가', `
            <form id="prayer-form-2027">
                <div class="input-group">
                    <label for="pf-title">기도제목</label>
                    <textarea id="pf-title" name="title" rows="3" maxlength="200" placeholder="2027년에 기도할 제목을 적어 주세요" required>${isEdit ? escapeHtml(editData.title) : ''}</textarea>
                </div>
                <div class="verse-reco">
                    <button type="button" id="pf-verse-chip" class="verse-chip" aria-expanded="false" aria-controls="pf-verse-card">📖 추천 말씀 보기</button>
                    <div id="pf-verse-card" class="verse-card hidden" aria-live="polite"></div>
                </div>
                <div class="input-group">
                    <label for="pf-public">공개 여부</label>
                    <select id="pf-public" name="isPublic">
                        <option value="private" ${pub ? '' : 'selected'}>비공개 (나만 보기)</option>
                        <option value="public" ${pub ? 'selected' : ''}>공개 (공유 링크로 기도 부탁)</option>
                    </select>
                </div>
                <div class="input-group pf-feed-group">
                    <div class="pf-feed-row">
                        <label class="pf-feed-label" for="pf-feed-public">전체 공개</label>
                        <label class="switch" aria-label="전체 공개">
                            <input type="checkbox" id="pf-feed-public" ${feedPublic ? 'checked' : ''}>
                            <span class="switch-track" aria-hidden="true"></span>
                        </label>
                    </div>
                    <p class="field-note pf-feed-hint">켜면 로그인 전 메인에도 익명으로 보여요</p>
                </div>
                <button type="submit" class="submit-btn">${isEdit ? '수정 저장' : '2027년 기도제목 등록'}</button>
            </form>
        `);

        const form = document.getElementById('prayer-form-2027');
        const titleEl = document.getElementById('pf-title');
        if (titleEl) titleEl.focus();
        this.bindVerseReco(titleEl);

        form.onsubmit = async (e) => {
            e.preventDefault();
            const title = titleEl.value.trim();
            if (!title) {
                alert('기도제목을 입력해 주세요.');
                return;
            }
            const isPublic = document.getElementById('pf-public').value === 'public' ? 'public' : 'private';
            const feedEl = document.getElementById('pf-feed-public');
            const isPublicFeed = !!(feedEl && feedEl.checked);
            const submitBtn = form.querySelector('.submit-btn');
            if (submitBtn) submitBtn.disabled = true;

            try {
                if (isEdit) {
                    await store.update(editData.id, { title, isPublic, isPublicFeed });
                } else {
                    const maxOrder = this.prayers2027.reduce((m, p) => {
                        const ov = getOrderValue(p);
                        return Math.max(m, ov === Number.MAX_SAFE_INTEGER ? 0 : ov);
                    }, 0);
                    await store.save({
                        title,
                        type: 'annual',
                        year: TARGET_YEAR,
                        order: maxOrder + 1,
                        isPublic,
                        isPublicFeed
                    }, currentUser.uid);
                }
                this.closeModal();
                this.showToast(isEdit ? '기도제목을 수정했습니다' : '2027년 기도제목을 추가했습니다');
                this.view = 'notebook';
                await this.reloadAndRender();
            } catch (err) {
                console.error('기도제목 저장 실패:', err);
                if (submitBtn) submitBtn.disabled = false;
                alert('저장 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.');
            }
        };
    },

    // ---------- 추천 말씀 (성경전서 개역한글판 1961) ----------
    loadVerseIndex() {
        if (this.verseIndex) return Promise.resolve(this.verseIndex);
        if (!this._verseIndexPromise) {
            this._verseIndexPromise = fetch('bible/topics_index.json?v=1')
                .then((res) => {
                    if (!res.ok) throw new Error('HTTP ' + res.status);
                    return res.json();
                })
                .then((data) => {
                    this.verseIndex = data;
                    return data;
                })
                .catch((err) => {
                    this._verseIndexPromise = null;
                    throw err;
                });
        }
        return this._verseIndexPromise;
    },

    bindVerseReco(titleEl) {
        const chip = document.getElementById('pf-verse-chip');
        const card = document.getElementById('pf-verse-card');
        if (!chip || !card || !titleEl) return;

        let isOpen = false;
        let offset = 0;
        let debounce = null;
        let seq = 0;

        const closeCard = () => {
            isOpen = false;
            seq += 1;
            clearTimeout(debounce);
            card.classList.add('hidden');
            card.innerHTML = '';
            chip.classList.remove('hidden');
            chip.setAttribute('aria-expanded', 'false');
        };

        const showVerse = async (resetOffset) => {
            if (!isOpen) return;
            if (resetOffset) offset = 0;
            const mySeq = ++seq;
            try {
                const index = await this.loadVerseIndex();
                if (!isOpen || mySeq !== seq) return;
                if (!window.PrayerVerse || typeof window.PrayerVerse.recommend !== 'function') {
                    throw new Error('PrayerVerse engine not loaded');
                }
                const text = titleEl.value.trim();
                const result = window.PrayerVerse.recommend(index, text, offset);
                if (!isOpen || mySeq !== seq) return;
                const verse = result.primary;
                const attribution = (index.meta && index.meta.attribution) || '성경전서 개역한글판 © 대한성서공회 1961';
                const nextHtml = result.poolSize > 1
                    ? '<button type="button" class="verse-btn verse-btn-next">다른 말씀</button>'
                    : '';
                const hintHtml = text
                    ? ''
                    : '<p class="verse-hint">기도제목을 적으면 그 제목에 맞는 말씀을 다시 찾아 드려요.</p>';
                card.innerHTML = ''
                    + '<p class="verse-text">' + escapeHtml(verse.text) + '</p>'
                    + '<div class="verse-meta">'
                    +   '<span class="verse-ref">' + escapeHtml(verse.ref) + '</span>'
                    +   '<span class="verse-actions">' + nextHtml
                    +     '<button type="button" class="verse-btn verse-btn-close">접기</button>'
                    +   '</span>'
                    + '</div>'
                    + '<p class="verse-attr">' + escapeHtml(attribution) + '</p>'
                    + hintHtml;
                offset = result.offset;
                const nextBtn = card.querySelector('.verse-btn-next');
                if (nextBtn) nextBtn.onclick = () => { offset = result.offset + 1; showVerse(false); };
                const closeBtn = card.querySelector('.verse-btn-close');
                if (closeBtn) closeBtn.onclick = closeCard;
            } catch (err) {
                if (!isOpen || mySeq !== seq) return;
                console.warn('추천 말씀을 불러오지 못했습니다:', err);
                card.innerHTML = ''
                    + '<p class="verse-error">추천 말씀을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.</p>'
                    + '<div class="verse-meta"><span></span><span class="verse-actions">'
                    +   '<button type="button" class="verse-btn verse-btn-close">접기</button>'
                    + '</span></div>';
                const closeBtn = card.querySelector('.verse-btn-close');
                if (closeBtn) closeBtn.onclick = closeCard;
            }
        };

        chip.onclick = () => {
            if (isOpen) { closeCard(); return; }
            isOpen = true;
            offset = 0;
            chip.classList.add('hidden');
            chip.setAttribute('aria-expanded', 'true');
            card.classList.remove('hidden');
            card.innerHTML = '<p class="verse-loading">말씀을 준비하고 있어요…</p>';
            showVerse(true);
        };

        titleEl.addEventListener('input', () => {
            if (!isOpen) return;
            clearTimeout(debounce);
            debounce = setTimeout(() => { if (isOpen) showVerse(true); }, 300);
        });

        this._verseRecoCleanup = () => {
            isOpen = false;
            seq += 1;
            clearTimeout(debounce);
        };
    },

    // ---------- 이전 기도제목 ----------
    renderPast() {
        const years = new Set();
        this.pastPrayers.forEach(p => {
            const y = getPrayerYear(p);
            if (y) years.add(String(y));
        });
        const sortedYears = Array.from(years).sort((a, b) => Number(b) - Number(a));
        const hasNoYear = this.pastPrayers.some(p => !getPrayerYear(p));

        const validFilters = new Set(['all', ...sortedYears.map(String)]);
        if (hasNoYear) validFilters.add('none');
        if (!validFilters.has(String(this.pastYearFilter))) this.pastYearFilter = 'all';

        const filter = String(this.pastYearFilter);
        const filtered = this.pastPrayers.filter(p => {
            if (filter === 'all') return true;
            const y = getPrayerYear(p);
            if (filter === 'none') return !y;
            return String(y) === filter;
        });

        this.main.innerHTML = `
            <section class="past-view" aria-label="이전 기도제목 기록">
                <header class="past-header">
                    <button type="button" class="back-btn" id="btn-back-2027">← 2027년으로 돌아가기</button>
                    <h1 class="past-title">이전 기도제목</h1>
                </header>

                <div class="past-toolbar">
                    <div class="year-chips" role="group" aria-label="연도 선택">
                        <button type="button" class="year-chip ${filter === 'all' ? 'active' : ''}" data-year="all">전체 ${this.pastPrayers.length}</button>
                        ${sortedYears.map(y => `<button type="button" class="year-chip ${filter === String(y) ? 'active' : ''}" data-year="${y}">${y}년</button>`).join('')}
                        ${hasNoYear ? `<button type="button" class="year-chip ${filter === 'none' ? 'active' : ''}" data-year="none">연도 미상</button>` : ''}
                    </div>
                    <button type="button" class="btn-soft" id="btn-add-past">+ 이전 기도제목 추가</button>
                </div>

                <div class="past-list" id="past-list">
                    ${filtered.length
                        ? filtered.map(p => this.createPastCard(p)).join('')
                        : `<div class="empty-state">${filter === 'all' ? '아직 기록된 이전 기도제목이 없습니다.' : (filter === 'none' ? '연도 미상인 이전 기도제목이 없습니다.' : `${escapeHtml(filter)}년에 기록된 이전 기도제목이 없습니다.`)}<br><strong>+ 이전 기도제목 추가</strong>로 이전 기도제목과 응답을 남겨 보세요.</div>`}
                </div>

                <p class="past-hint">기존에 쓰던 ‘올해의 기도 · 수시 기도’ 기록도 모두 여기에 그대로 남아 있어요.</p>
            </section>
        `;

        this.bindPastEvents();
    },

    createPastCard(p) {
        const year = getPrayerYear(p);
        const yearLabel = year ? `${year}년` : '연도 미상';
        const logs = getAnswerLogs(p);
        const hasLogs = logs.length > 0;
        const latestLog = hasLogs ? logs[logs.length - 1] : null;
        const isAnswered = hasLogs || p.answered === true;
        const isPublic = p.isPublic === 'public';
        const createdText = formatDateShort(p.createdAt);
        const answerLabel = logs.length > 1
            ? `응답 기록 ${logs.length}건 · 최근${latestLog.date ? ` ${escapeHtml(latestLog.date)}` : ''}`
            : `응답${latestLog && latestLog.date ? ` · ${escapeHtml(latestLog.date)}` : ''}`;

        return `
            <article class="past-card ${isAnswered ? 'answered' : ''}" id="prayer-${p.id}" data-id="${p.id}">
                <div class="past-card-head">
                    <span class="year-badge">${escapeHtml(yearLabel)}</span>
                    <h3 class="past-card-title">${escapeHtml(p.title)}</h3>
                    <span class="badge ${isAnswered ? 'success' : 'muted'}">${isAnswered ? '응답' : '미응답'}</span>
                    ${isPublic ? '<span class="vis-chip pub">공개</span>' : ''}
                </div>

                ${hasLogs ? `
                    <button type="button" class="p-answer-box past-answer-open" data-id="${p.id}" aria-label="응답 기록 ${logs.length}건 보기">
                        <span class="answer-label">${answerLabel}</span>
                        <span class="answer-text">${escapeHtml(latestLog.text)}</span>
                    </button>
                ` : ''}

                <div class="past-card-foot">
                    <span class="past-meta">${createdText ? `${escapeHtml(createdText)} 기록` : ''}</span>
                    <div class="pcard-actions">
                        ${isPublic ? `<button type="button" class="act-btn btn-share" data-id="${p.id}">🔗 공유</button>` : ''}
                        <button type="button" class="act-btn btn-answer-log" data-id="${p.id}">💬 응답 기록${hasLogs ? ` (${logs.length})` : ''}</button>
                        <button type="button" class="act-btn btn-edit-past" data-id="${p.id}">수정</button>
                        <button type="button" class="act-btn danger btn-delete" data-id="${p.id}">삭제</button>
                    </div>
                </div>
            </article>
        `;
    },

    bindPastEvents() {
        const backBtn = document.getElementById('btn-back-2027');
        if (backBtn) backBtn.onclick = () => {
            this.view = 'notebook';
            this.renderLoggedInView();
            window.scrollTo({ top: 0, behavior: 'smooth' });
        };

        this.main.querySelectorAll('.year-chip').forEach(chip => {
            chip.onclick = () => {
                this.pastYearFilter = chip.dataset.year;
                this.renderPast();
            };
        });

        const addBtn = document.getElementById('btn-add-past');
        if (addBtn) addBtn.onclick = () => this.openPastForm(null);

        this.main.querySelectorAll('.btn-edit-past').forEach(btn => {
            btn.onclick = () => {
                const p = this.pastPrayers.find(x => x.id === btn.dataset.id);
                if (p) this.openPastForm(p);
            };
        });
        this.main.querySelectorAll('.btn-answer-log, .past-answer-open').forEach(btn => {
            btn.onclick = () => this.openAnswerLogModal(btn.dataset.id);
        });
        this.main.querySelectorAll('.btn-share').forEach(btn => {
            btn.onclick = () => this.sharePrayer(btn.dataset.id);
        });
        this.main.querySelectorAll('.btn-delete').forEach(btn => {
            btn.onclick = () => this.onDeleteClick(btn.dataset.id);
        });
    },

    openPastForm(editData = null) {
        if (!currentUser) return alert('로그인이 필요한 기능입니다.');
        const isEdit = !!editData;
        const filter = String(this.pastYearFilter);
        const defaultYear = (filter !== 'all' && filter !== 'none' && /^\d{4}$/.test(filter)) ? Number(filter) : 2026;
        const yearValue = isEdit ? (getPrayerYear(editData) || defaultYear) : defaultYear;
        const selectedYear = Math.max(PAST_YEAR_MIN, Math.min(PAST_YEAR_MAX, Number(yearValue) || PAST_YEAR_MAX));
        const yearOptions = Array.from({ length: PAST_YEAR_MAX - PAST_YEAR_MIN + 1 }, (_, i) => PAST_YEAR_MAX - i)
            .map(y => `<option value="${y}" ${y === selectedYear ? 'selected' : ''}>${y}년</option>`)
            .join('');
        const existingLogs = isEdit ? getAnswerLogs(editData) : [];
        const latestLog = existingLogs.length ? existingLogs[existingLogs.length - 1] : null;
        const answered = isEdit && (editData.answered === true || existingLogs.length > 0);
        const initialAnswerText = isEdit ? (latestLog ? latestLog.text : (editData.answerContent || '')) : '';
        const pub = isEdit && editData.isPublic === 'public';

        this.showModal(isEdit ? '이전 기도제목 수정' : '이전 기도제목 추가', `
            <form id="past-form">
                <div class="form-row">
                    <div class="input-group">
                        <label for="past-year">연도</label>
                        <select id="past-year" name="year" required>${yearOptions}</select>
                    </div>
                    <div class="input-group">
                        <label for="past-public">공개 여부</label>
                        <select id="past-public" name="isPublic">
                            <option value="private" ${pub ? '' : 'selected'}>비공개</option>
                            <option value="public" ${pub ? 'selected' : ''}>공개 (공유 가능)</option>
                        </select>
                    </div>
                </div>
                <div class="input-group">
                    <label for="past-title-input">기도제목</label>
                    <textarea id="past-title-input" name="title" rows="2" maxlength="200" placeholder="예: 우리 가정의 평안" required>${isEdit ? escapeHtml(editData.title) : ''}</textarea>
                </div>
                <div class="input-group">
                    <label class="check-label"><input type="checkbox" id="past-answered" name="answered" ${answered ? 'checked' : ''}> 응답 받음</label>
                </div>
                <div class="input-group">
                    <label for="past-answer-input">응답 내용 (선택 · txt 기록)</label>
                    <textarea id="past-answer-input" name="answerContent" rows="4" maxlength="2000" placeholder="응답 여부와 내용을 자유롭게 적어 주세요">${escapeHtml(initialAnswerText)}</textarea>
                    ${existingLogs.length ? `<p class="field-note">지금 응답 기록이 ${existingLogs.length}건 있어요. 여기서는 가장 최근 기록(${escapeHtml(latestLog.date || '날짜 미상')})을 고칠 수 있고, 날짜를 골라 추가하거나 하나씩 수정·삭제하려면 카드의 💬 응답 기록을 눌러 주세요.</p>` : ''}
                </div>
                <button type="submit" class="submit-btn">${isEdit ? '수정 저장' : '이전 기도제목 등록'}</button>
            </form>
        `);

        const form = document.getElementById('past-form');
        const titleEl = document.getElementById('past-title-input');
        if (titleEl) titleEl.focus();

        form.onsubmit = async (e) => {
            e.preventDefault();
            const yearNum = parseInt(document.getElementById('past-year').value, 10);
            if (!Number.isFinite(yearNum) || yearNum < PAST_YEAR_MIN || yearNum > PAST_YEAR_MAX) {
                alert(`이전 기도제목 연도는 ${PAST_YEAR_MIN}년~${PAST_YEAR_MAX}년 사이에서 선택해 주세요.\n2027년 기도제목은 메인 화면의 + 기도제목 추가로 등록합니다.`);
                return;
            }
            const title = titleEl.value.trim();
            if (!title) {
                alert('기도제목을 입력해 주세요.');
                return;
            }
            const answerContent = document.getElementById('past-answer-input').value.trim();
            const answeredNow = document.getElementById('past-answered').checked || !!answerContent;
            const isPublic = document.getElementById('past-public').value === 'public' ? 'public' : 'private';
            const submitBtn = form.querySelector('.submit-btn');
            if (submitBtn) submitBtn.disabled = true;

            try {
                if (isEdit) {
                    const fields = {
                        title,
                        year: yearNum,
                        isPublic
                    };
                    if (existingLogs.length) {
                        if (!answeredNow && !answerContent) {
                            if (!confirm(`응답 기록 ${existingLogs.length}건을 모두 지우고 미응답으로 되돌릴까요?`)) {
                                if (submitBtn) submitBtn.disabled = false;
                                return;
                            }
                            Object.assign(fields, buildAnswerSyncFields([]));
                        } else if (answeredNow && answerContent) {
                            const nextLogs = existingLogs.map(log => ({ ...log }));
                            const last = nextLogs[nextLogs.length - 1];
                            if (last.text !== answerContent) {
                                last.text = answerContent;
                                if (!last.date) last.date = isDateStr(editData.answerDate) ? editData.answerDate : getTodayStr();
                            }
                            Object.assign(fields, buildAnswerSyncFields(nextLogs));
                        } else {
                            // 체크만 하고 내용을 비운 경우: 기존 응답 기록을 그대로 둔다.
                            Object.assign(fields, buildAnswerSyncFields(existingLogs));
                        }
                    } else {
                        fields.answered = answeredNow;
                        fields.answerContent = answerContent;
                        fields.answerDate = answeredNow ? (editData.answerDate || getTodayStr()) : '';
                    }
                    await store.update(editData.id, fields);
                } else {
                    await store.save({
                        title,
                        year: yearNum,
                        type: 'past',
                        answered: answeredNow,
                        answerContent,
                        answerDate: answeredNow ? getTodayStr() : '',
                        isPublic
                    }, currentUser.uid);
                }
                this.closeModal();
                this.showToast(isEdit ? '이전 기도제목을 수정했습니다' : '이전 기도제목을 추가했습니다');
                await this.reloadAndRender();
            } catch (err) {
                console.error('이전 기도제목 저장 실패:', err);
                if (submitBtn) submitBtn.disabled = false;
                alert('저장 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.');
            }
        };
    },

    // ---------- 응답 기록 모달 (댓글 타임라인 — 2027년 카드·이전 기도제목 공용) ----------
    openAnswerLogModal(id) {
        const p = this.prayers.find(item => item.id === id);
        if (!p) return alert('기도 제목을 찾을 수 없습니다.');
        this.answerModal = { prayerId: id, editingId: null, addDate: getTodayStr() };
        this.showModal('응답 기록', this.buildAnswerLogModalHtml(p));
        this.bindAnswerLogModalEvents();
    },

    currentAnswerLogs() {
        const id = this.answerModal ? this.answerModal.prayerId : null;
        const p = this.prayers.find(item => item.id === id);
        return p ? getAnswerLogs(p) : [];
    },

    buildAnswerLogModalHtml(p) {
        const logs = getAnswerLogs(p);
        const state = this.answerModal || {};
        const editingId = state.editingId;
        const addDate = isDateStr(state.addDate) ? state.addDate : getTodayStr();
        const listHtml = logs.length
            ? logs.map(log => this.buildAnswerLogItemHtml(log, editingId)).join('')
            : `<div class="al-empty">아직 남긴 응답 기록이 없어요.<br>중간 과정이나 감사, 응답 내용을 첫 기록으로 남겨 보세요.</div>`;

        return `
            <div class="al-modal" data-id="${escapeHtml(p.id)}">
                <p class="al-target"><span class="al-target-tag">기도제목</span>${escapeHtml(p.title)}</p>
                <div class="al-list" id="al-list" aria-label="응답 기록 ${logs.length}건">
                    ${listHtml}
                </div>
                <form id="al-add-form" class="al-add-form" autocomplete="off">
                    <div class="al-add-title">새 기록 남기기</div>
                    <div class="input-group">
                        <label for="al-add-date">날짜</label>
                        <input type="date" id="al-add-date" value="${escapeHtml(addDate)}" required>
                    </div>
                    <div class="input-group">
                        <label for="al-add-text">내용</label>
                        <textarea id="al-add-text" rows="3" maxlength="2000" placeholder="중간 과정이나 감사, 응답 내용을 남겨 보세요" required></textarea>
                    </div>
                    <button type="submit" class="submit-btn">기록 남기기</button>
                </form>
            </div>
        `;
    },

    buildAnswerLogItemHtml(log, editingId) {
        const safeId = escapeHtml(log.id);
        if (editingId && editingId === log.id) {
            return `
                <article class="al-item editing" data-log-id="${safeId}">
                    <form class="al-edit-form" data-log-id="${safeId}">
                        <div class="input-group">
                            <label for="al-edit-date-${safeId}">날짜</label>
                            <input type="date" id="al-edit-date-${safeId}" value="${escapeHtml(log.date || getTodayStr())}" required>
                        </div>
                        <div class="input-group">
                            <label for="al-edit-text-${safeId}">내용</label>
                            <textarea id="al-edit-text-${safeId}" rows="3" maxlength="2000" required>${escapeHtml(log.text)}</textarea>
                        </div>
                        <div class="al-edit-actions">
                            <button type="submit" class="submit-btn al-save-btn">저장</button>
                            <button type="button" class="al-cancel-btn">취소</button>
                        </div>
                    </form>
                </article>
            `;
        }
        return `
            <article class="al-item" data-log-id="${safeId}">
                <div class="al-item-head">
                    <time class="al-date" datetime="${escapeHtml(log.date || '')}">${escapeHtml(formatAnswerDate(log.date))}</time>
                    <div class="al-item-actions">
                        <button type="button" class="al-act al-edit-btn" data-log-id="${safeId}">수정</button>
                        <button type="button" class="al-act al-del-btn danger" data-log-id="${safeId}">삭제</button>
                    </div>
                </div>
                <p class="al-text">${escapeHtml(log.text)}</p>
            </article>
        `;
    },

    renderAnswerLogModal() {
        if (!this.answerModal) return;
        const p = this.prayers.find(item => item.id === this.answerModal.prayerId);
        if (!p) return;
        const body = document.getElementById('modal-body');
        if (!body) return;
        body.innerHTML = this.buildAnswerLogModalHtml(p);
        this.bindAnswerLogModalEvents();
    },

    bindAnswerLogModalEvents() {
        const body = document.getElementById('modal-body');
        if (!body || !this.answerModal) return;
        const prayerId = this.answerModal.prayerId;

        const addForm = document.getElementById('al-add-form');
        const dateEl = document.getElementById('al-add-date');
        if (addForm) {
            if (dateEl) {
                dateEl.addEventListener('change', () => {
                    if (this.answerModal && isDateStr(dateEl.value)) this.answerModal.addDate = dateEl.value;
                });
            }
            addForm.onsubmit = async (e) => {
                e.preventDefault();
                const textEl = document.getElementById('al-add-text');
                const text = (textEl ? textEl.value : '').trim();
                if (!text) {
                    alert('남길 내용을 입력해 주세요.');
                    if (textEl) textEl.focus();
                    return;
                }
                const date = (dateEl && isDateStr(dateEl.value)) ? dateEl.value : getTodayStr();
                const submitBtn = addForm.querySelector('.submit-btn');
                if (submitBtn) submitBtn.disabled = true;
                const nextLogs = this.currentAnswerLogs().concat([{
                    id: makeAnswerLogId(),
                    text,
                    date,
                    createdAt: new Date().toISOString()
                }]);
                try {
                    await this.saveAnswerLogs(prayerId, nextLogs, { addDate: date, editingId: null });
                    this.showToast('응답 기록을 남겼습니다');
                } catch (err) {
                    console.error('응답 기록 저장 실패:', err);
                    if (submitBtn) submitBtn.disabled = false;
                    alert('응답 기록을 저장하지 못했습니다. 잠시 후 다시 시도해 주세요.');
                }
            };
        }

        body.querySelectorAll('.al-edit-btn').forEach(btn => {
            btn.onclick = () => {
                if (!this.answerModal) return;
                this.answerModal.editingId = btn.dataset.logId;
                this.renderAnswerLogModal();
                const ta = document.querySelector('#modal-body .al-edit-form textarea');
                if (ta) {
                    ta.focus();
                    try { ta.setSelectionRange(ta.value.length, ta.value.length); } catch (err) { /* ignore */ }
                }
            };
        });

        body.querySelectorAll('.al-del-btn').forEach(btn => {
            btn.onclick = async () => {
                const logId = btn.dataset.logId;
                if (!confirm('이 응답 기록을 삭제할까요?')) return;
                const nextLogs = this.currentAnswerLogs().filter(log => log.id !== logId);
                try {
                    await this.saveAnswerLogs(prayerId, nextLogs, { editingId: null });
                    this.showToast('응답 기록을 삭제했습니다');
                } catch (err) {
                    console.error('응답 기록 삭제 실패:', err);
                    alert('응답 기록을 삭제하지 못했습니다. 잠시 후 다시 시도해 주세요.');
                }
            };
        });

        const editForm = body.querySelector('.al-edit-form');
        if (editForm) {
            const logId = editForm.dataset.logId;
            editForm.onsubmit = async (e) => {
                e.preventDefault();
                const dateInput = editForm.querySelector('input[type="date"]');
                const textInput = editForm.querySelector('textarea');
                const text = (textInput ? textInput.value : '').trim();
                if (!text) {
                    alert('내용을 입력해 주세요.');
                    if (textInput) textInput.focus();
                    return;
                }
                const date = (dateInput && isDateStr(dateInput.value)) ? dateInput.value : getTodayStr();
                const nextLogs = this.currentAnswerLogs().map(log => (log.id === logId ? { ...log, text, date } : log));
                const saveBtn = editForm.querySelector('.submit-btn');
                if (saveBtn) saveBtn.disabled = true;
                try {
                    await this.saveAnswerLogs(prayerId, nextLogs, { editingId: null });
                    this.showToast('응답 기록을 수정했습니다');
                } catch (err) {
                    console.error('응답 기록 수정 실패:', err);
                    if (saveBtn) saveBtn.disabled = false;
                    alert('응답 기록을 수정하지 못했습니다. 잠시 후 다시 시도해 주세요.');
                }
            };
            const cancelBtn = editForm.querySelector('.al-cancel-btn');
            if (cancelBtn) cancelBtn.onclick = () => {
                if (!this.answerModal) return;
                this.answerModal.editingId = null;
                this.renderAnswerLogModal();
            };
        }
    },

    // 응답 기록 저장(프리뷰 모드에서는 Firestore를 건드리지 않고 메모리만 갱신) → 모달 목록과 뒤쪽 카드 즉시 갱신
    async saveAnswerLogs(prayerId, nextLogs, opts = {}) {
        const sync = buildAnswerSyncFields(nextLogs);
        const isPreview = this.previewMode || !currentUser || currentUser.uid === 'preview-user';
        if (!isPreview) {
            await store.update(prayerId, sync);
        }
        const target = this.prayers.find(item => item.id === prayerId);
        if (target) Object.assign(target, sync);
        if (this.answerModal) {
            if (typeof opts.editingId !== 'undefined') this.answerModal.editingId = opts.editingId;
            if (isDateStr(opts.addDate)) this.answerModal.addDate = opts.addDate;
        }
        if (this.view === 'past') {
            this.renderPast();
        } else {
            this.renderNotebook();
        }
        this.renderAnswerLogModal();
        return sync;
    },

    // ---------- 공유된 기도 제목 (기도 초대장) ----------
    async renderSharedPrayer(id) {
        this.main.innerHTML = '<div class="loading-box">기도 제목을 불러오는 중...</div>';

        try {
            const doc = await db.collection('prayers').doc(id).get();
            if (!doc.exists || doc.data().isPublic !== 'public') {
                this.main.innerHTML = `
                    <div class="shared-error">
                        <h2>찾을 수 없는 기도 제목입니다.</h2>
                        <p>비공개 상태이거나 삭제된 기도 제목일 수 있습니다.</p>
                        <button class="nav-btn primary" onclick="location.href='/'" style="margin-top: 1.25rem;">메인으로 가기</button>
                    </div>
                `;
                return;
            }

            const p = { id: doc.id, ...doc.data() };
            const year = getPrayerYear(p);
            const isTarget = isTargetPrayer(p);
            const typeText = isTarget
                ? `${TARGET_YEAR}년 기도`
                : (p.type === 'urgent' ? '수시 기도' : (year ? `${year}년 기도` : '이전 기도제목'));
            const typeClass = (isTarget || p.type !== 'urgent') ? 'annual' : 'urgent';
            const targetDate = p.type === 'urgent' ? (p.deadline || '') : (year ? `${year}년` : '');
            const myCount = getMyCount(p);
            const togetherCount = getTogetherCount(p);
            const alreadyPrayed = localStorage.getItem(`prayed_shared_${p.id}`) === '1';
            const createdText = p.createdAt ? new Date(p.createdAt).toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric' }) : '';

            // 보내는 분 이름: 오래된 공유 기도(authorName 없음)도 어색하지 않게 '소중한 분'으로 대체
            const authorName = (typeof p.authorName === 'string' && p.authorName.trim()) ? p.authorName.trim() : DEFAULT_AUTHOR_NAME;
            const viewerName = getUserDisplayName(currentUser);
            const useViewerName = !!viewerName && authorName !== DEFAULT_AUTHOR_NAME && viewerName !== authorName;
            const inviteHeadline = useViewerName
                ? `${escapeHtml(authorName)} 님이 ${escapeHtml(viewerName)} 님과 함께 이 기도를 나누고 싶어 합니다`
                : `${escapeHtml(authorName)} 님이 함께 이 기도를 나누고 싶어 합니다`;

            // D-Day 배지 (기존 수시 기도 문서 호환)
            let ddayBadge = '';
            if (p.type === 'urgent' && isDateStr(p.deadline)) {
                const parts = p.deadline.split('-').map(Number);
                const now = new Date();
                const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
                const due = new Date(parts[0], parts[1] - 1, parts[2]);
                const diffDays = Math.round((due - today) / 86400000);
                const ddayText = diffDays === 0 ? 'D-DAY' : (diffDays > 0 ? `D-${diffDays}` : `D+${Math.abs(diffDays)}`);
                ddayBadge = `<span class="badge dday${diffDays < 0 ? ' over' : ''}">${escapeHtml(ddayText)}</span>`;
            }

            const infoParts = [];
            if (targetDate) {
                infoParts.push(`<strong>${escapeHtml(targetDate)}</strong>${p.type === 'urgent' ? ' 까지' : ' 한 해 동안'}`);
            }
            if (p.cycle) {
                infoParts.push(`<strong>${escapeHtml(p.cycle)}</strong> 기도`);
            }
            const infoHtml = infoParts.length ? `${infoParts.join(' ')}하고 있습니다.` : '';

            const thanksText = '감사합니다! 함께 기도해 주셔서 큰 힘이 됩니다. 🙏';

            this.main.innerHTML = `
                <div class="shared-view-container invite-view">
                    <header class="invite-hero">
                        <span class="invite-eyebrow">💌 기도 초대장</span>
                        <h1 class="invite-headline">${inviteHeadline}</h1>
                        <p class="invite-sub">지금 기도에 동참해 주세요.</p>
                    </header>

                    <article class="shared-card invite-prayer-card">
                        <div class="shared-top">
                            <div class="invite-badges">
                                <span class="badge ${typeClass}">${escapeHtml(typeText)}</span>
                                ${ddayBadge}
                            </div>
                            ${createdText ? `<span class="shared-date">${escapeHtml(createdText)}</span>` : ''}
                        </div>

                        <h2 class="shared-title">“${escapeHtml(p.title)}”</h2>

                        ${infoHtml ? `
                            <div class="shared-info">
                                <p>${infoHtml}</p>
                            </div>
                        ` : ''}

                        ${p.answered ? `
                            <div class="p-answer-box shared-answer">
                                <span class="answer-label">>>> ANSWER RECEIVED${p.answerDate ? ` (${escapeHtml(p.answerDate)})` : ''}</span>
                                <span class="answer-text">${escapeHtml(p.answerContent || '')}</span>
                            </div>
                        ` : ''}
                    </article>

                    <section class="shared-together invite-together" aria-label="함께 기도">
                        <div class="shared-stats" aria-label="기도 횟수">
                            <div class="ss-cell">
                                <span class="ss-label">작성자 기도</span>
                                <span class="ss-val"><strong>${myCount}</strong><span class="ss-unit">회</span></span>
                            </div>
                            <div class="ss-cell together">
                                <span class="ss-label">도고기도</span>
                                <span class="ss-val"><strong id="shared-together-count">${togetherCount}</strong><span class="ss-unit">회</span></span>
                            </div>
                        </div>
                        <button type="button" id="btn-together" class="together-btn ${alreadyPrayed ? 'done' : ''}" ${alreadyPrayed ? 'disabled' : ''}>
                            ${alreadyPrayed ? '✅ 함께 기도했어요' : '🙏 아멘, 함께 기도할게요'}
                        </button>
                        <p id="together-thanks" class="together-thanks${alreadyPrayed ? '' : ' hidden'}">${alreadyPrayed ? thanksText : ''}</p>
                        <p id="together-msg" class="together-msg hidden"></p>
                    </section>

                    <section class="shared-cta invite-start-card" aria-label="2027년 기도노트 시작하기">
                        <p class="invite-start-copy">나도 2027년 기도제목을 정하고, 소중한 사람과 기도로 연결되어 보세요</p>
                        <button type="button" id="btn-start-notebook" class="invite-start-btn">✨ 나도 2027년 기도노트 시작하기 (Google로 3초 시작)</button>
                        <p class="invite-note">개인 기도제목은 본인 구글 계정으로만 볼 수 있게 안전하게 분리 저장됩니다.</p>
                    </section>
                </div>
            `;

            const togetherBtn = document.getElementById('btn-together');
            const msgEl = document.getElementById('together-msg');
            const countEl = document.getElementById('shared-together-count');
            const thanksEl = document.getElementById('together-thanks');

            if (togetherBtn) {
                togetherBtn.onclick = async () => {
                    if (togetherBtn.disabled) return;
                    if (localStorage.getItem(`prayed_shared_${p.id}`) === '1') return;

                    togetherBtn.disabled = true;
                    try {
                        await store.addTogether(p.id);
                        // 도고기도 알림 기록 생성 — 실패해도 '함께 기도' 성공 흐름은 그대로 진행한다.
                        try {
                            await store.addTogetherLog(p);
                        } catch (logErr) {
                            console.warn('도고기도 기록 저장 실패:', logErr);
                        }
                        // 작성자에게 도고기도 푸시 알림 요청 (실패해도 '함께 기도' 흐름에는 영향 없음)
                        try {
                            fetch('/api/notify-together', {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ shareId: p.id }),
                                keepalive: true
                            }).catch(() => {});
                        } catch (notifyErr) {
                            console.warn('도고기도 푸시 요청 실패:', notifyErr);
                        }
                        localStorage.setItem(`prayed_shared_${p.id}`, '1');
                        if (countEl) {
                            const newCount = (parseInt(countEl.innerText, 10) || 0) + 1;
                            countEl.innerText = String(newCount);
                            bumpEl(countEl);
                        }
                        togetherBtn.classList.add('done');
                        togetherBtn.innerText = '✅ 함께 기도했어요';
                        if (thanksEl) {
                            thanksEl.textContent = thanksText;
                            thanksEl.classList.remove('hidden');
                        }
                        if (msgEl) {
                            msgEl.classList.add('hidden');
                            msgEl.classList.remove('error');
                        }
                    } catch (error) {
                        togetherBtn.disabled = false;
                        const isPermission = error && (error.code === 'permission-denied' || /permission|insufficient/i.test(error.message || ''));
                        if (msgEl) {
                            msgEl.textContent = isPermission
                                ? '지금은 함께 기도 수를 저장할 수 없어요. (이 기도의 공개 업데이트 권한이 필요합니다)'
                                : '함께 기도 저장 중 문제가 발생했습니다. 잠시 후 다시 시도해 주세요.';
                            msgEl.classList.remove('hidden');
                            msgEl.classList.add('error');
                        }
                    }
                };
            }

            // '나도 2027년 기도노트 시작하기' → Google 팝업 로그인 후 내 기도노트 홈으로 이동
            const startBtn = document.getElementById('btn-start-notebook');
            if (startBtn) {
                startBtn.onclick = async () => {
                    const goToNotebookHome = () => {
                        this.pendingHomeAfterLogin = false;
                        try { sessionStorage.removeItem('pw_start_after_login'); } catch (err) { /* ignore */ }
                        const url = new URL(window.location);
                        if (url.searchParams.has('share')) {
                            url.searchParams.delete('share');
                            window.history.pushState({}, '', url);
                        }
                        this.view = 'notebook';
                        if (!document.getElementById('home-prayer-list') && !document.getElementById('ob-step-count')) {
                            this.renderHome();
                        }
                    };

                    if (currentUser) {
                        goToNotebookHome();
                        return;
                    }

                    startBtn.disabled = true;
                    googleProvider.setCustomParameters({ prompt: 'select_account' });
                    this.pendingHomeAfterLogin = true;
                    try {
                        await auth.signInWithPopup(googleProvider);
                        goToNotebookHome();
                    } catch (error) {
                        if (error.code === 'auth/popup-blocked') {
                            try { sessionStorage.setItem('pw_start_after_login', '1'); } catch (err) { /* ignore */ }
                            await auth.signInWithRedirect(googleProvider);
                            return;
                        }
                        this.pendingHomeAfterLogin = false;
                        startBtn.disabled = false;
                        if (error.code === 'auth/cancelled-popup-request' || error.code === 'auth/popup-closed-by-user') {
                            return;
                        }
                        alert('로그인 중 오류가 발생했습니다: ' + error.message);
                    }
                };
            }

        } catch (error) {
            console.error("공유 데이터 로드 실패:", error);
            this.main.innerHTML = '<div class="loading-box">데이터를 불러오는 중 오류가 발생했습니다.</div>';
        }
    },

    // ---------- 🔔 알림 (설정 · 도고기도 기록) ----------
    normalizeNotifySettings(raw) {
        const s = raw || {};
        const time = (typeof s.notifyTime === 'string' && getNotifyTimeOptions().includes(s.notifyTime))
            ? s.notifyTime : NOTIFY_DEFAULT_TIME;
        return {
            notifyEnabled: s.notifyEnabled === true,
            notifyTime: time,
            togetherNotify: s.togetherNotify === true
        };
    },

    sortTogetherLogs(list) {
        return (Array.isArray(list) ? list : [])
            .slice()
            .sort((a, b) => getLogTimeMs(b && b.createdAt) - getLogTimeMs(a && a.createdAt));
    },

    resetNotifyState() {
        this.notify.settings = this.normalizeNotifySettings(null);
        this.notify.logs = [];
        this.notify.loaded = false;
        this.notify.notice = '';
        this.notify.lastPushSyncAt = 0;
        this.notify.saveChain = Promise.resolve();
        if (this.notify.open) {
            this.notify.open = false;
            this.closeModal();
        }
        this.refreshNotifyBadge();
    },

    setNotifyBellVisible(visible) {
        const bell = document.getElementById('btn-notify');
        if (!bell) return;
        bell.classList.toggle('hidden', !visible);
        if (!visible) {
            const badge = document.getElementById('notify-badge');
            if (badge) badge.classList.add('hidden');
        }
    },

    getUnreadLogCount() {
        return (this.notify.logs || []).filter(l => l && l.read === false).length;
    },

    refreshNotifyBadge() {
        const badge = document.getElementById('notify-badge');
        const bell = document.getElementById('btn-notify');
        const count = this.getUnreadLogCount();
        if (bell) {
            bell.setAttribute('aria-label', count > 0 ? `알림 (읽지 않은 알림 ${count}개)` : '알림');
        }
        if (!badge) return;
        if (count > 0) {
            badge.textContent = count > 9 ? '9+' : String(count);
            badge.classList.remove('hidden');
        } else {
            badge.textContent = '';
            badge.classList.add('hidden');
        }
    },

    async loadNotifyData() {
        if (!currentUser || this.previewMode) return;
        const uid = currentUser.uid;
        try {
            const raw = await store.getNotificationSettings(uid);
            if (!currentUser || currentUser.uid !== uid) return;
            this.notify.settings = this.normalizeNotifySettings(raw);
        } catch (err) {
            console.warn('알림 설정을 불러오지 못했습니다:', err);
        }
        try {
            const logs = await store.getTogetherLogs(uid);
            if (!currentUser || currentUser.uid !== uid) return;
            this.notify.logs = this.sortTogetherLogs(logs);
            this.notify.loaded = true;
        } catch (err) {
            console.warn('도고기도 알림을 불러오지 못했습니다:', err);
        }
        this.refreshNotifyBadge();
        // 이미 알림 권한을 허용한 기기라면 토큰을 조용히 최신 상태로 맞춘다.
        this.syncPushTokenSilently();
    },

    // 알림 설정 저장 — 연속으로 바꿔도 순서대로 마지막 값이 남도록 저장을 한 줄로 세운다.
    saveNotifySettings(patch) {
        this.notify.settings = { ...this.notify.settings, ...patch };
        if (this.previewMode || !currentUser) return Promise.resolve();
        const uid = currentUser.uid;
        const payload = {
            notifyEnabled: this.notify.settings.notifyEnabled,
            notifyTime: this.notify.settings.notifyTime,
            togetherNotify: this.notify.settings.togetherNotify
        };
        this.notify.saveChain = (this.notify.saveChain || Promise.resolve())
            .catch(() => {})
            .then(() => store.saveNotificationSettings(uid, payload))
            .catch((err) => {
                console.error('알림 설정 저장 실패:', err);
                this.showToast('알림 설정을 저장하지 못했어요. 잠시 후 다시 시도해 주세요.', { notice: true, duration: 3200 });
            });
        return this.notify.saveChain;
    },

    async openNotifyModal() {
        if (!currentUser) return;
        this.notify.open = true;
        this.notify.notice = '';
        this.showModal('🔔 알림', this.buildNotifyModalHtml());
        this.bindNotifyModal();
        if (this.previewMode) return;

        await this.loadNotifyData();
        if (!this.notify.open) return;
        const body = document.getElementById('modal-body');
        if (body) {
            body.innerHTML = this.buildNotifyModalHtml();
            this.bindNotifyModal();
        }
        this.markUnreadTogetherLogs();
    },

    // 모달을 열면 미읽음 도고기도 알림을 읽음(read:true)으로 바꾸고 배지를 지운다.
    async markUnreadTogetherLogs() {
        if (this.previewMode || !currentUser) return;
        const unread = (this.notify.logs || []).filter(l => l && l.read === false && l.id);
        if (!unread.length) return;
        unread.forEach(l => { l.read = true; });
        this.refreshNotifyBadge();
        try {
            await store.markTogetherLogsRead(unread.map(l => l.id));
        } catch (err) {
            console.warn('도고기도 알림 읽음 처리 실패:', err);
        }
    },

    buildNotifyModalHtml() {
        const s = this.notify.settings || this.normalizeNotifySettings(null);
        const logs = (this.notify.logs || []).slice(0, NOTIFY_LOG_LIMIT);
        const timeOptions = getNotifyTimeOptions().map(t =>
            `<option value="${t}" ${t === s.notifyTime ? 'selected' : ''}>${t}</option>`).join('');
        const chips = NOTIFY_QUICK_TIMES.map(t =>
            `<button type="button" class="notify-chip${t === s.notifyTime ? ' active' : ''}" data-time="${t}" aria-pressed="${t === s.notifyTime ? 'true' : 'false'}">${t}</button>`).join('');

        const logItems = logs.length
            ? logs.map(l => {
                const title = typeof l.prayerTitle === 'string' ? l.prayerTitle : '';
                const timeText = formatNotifyLogTime(l.createdAt);
                return `
                    <li class="notify-log-item">
                        <span class="notify-log-icon" aria-hidden="true">🙏</span>
                        <div class="notify-log-body">
                            <p class="notify-log-text">${escapeHtml(TOGETHER_LOG_TEXT(title))}</p>
                            ${timeText ? `<span class="notify-log-time">${escapeHtml(timeText)}</span>` : ''}
                        </div>
                    </li>`;
            }).join('')
            : '<li class="notify-log-empty">아직 도고기도 알림이 없어요.</li>';

        return `
            <div class="notify-modal">
                <section class="notify-section">
                    <div class="notify-row">
                        <div class="notify-row-text">
                            <span class="notify-label">매일 기도 알림</span>
                            <span class="notify-desc">정한 시간에 오늘 아직 기도하지 않은 기도제목을 알려 드려요</span>
                        </div>
                        <label class="switch" aria-label="매일 기도 알림">
                            <input type="checkbox" id="notify-enabled" ${s.notifyEnabled ? 'checked' : ''}>
                            <span class="switch-track" aria-hidden="true"></span>
                        </label>
                    </div>
                    <div class="notify-time-wrap${s.notifyEnabled ? '' : ' is-off'}" id="notify-time-wrap">
                        <div class="notify-time-row">
                            <label class="notify-time-label" for="notify-time-select">알림 시간</label>
                            <select id="notify-time-select" class="notify-time-select">${timeOptions}</select>
                        </div>
                        <div class="notify-chips" role="group" aria-label="빠른 시간 선택">${chips}</div>
                    </div>
                </section>

                <section class="notify-section">
                    <div class="notify-row">
                        <div class="notify-row-text">
                            <span class="notify-label">도고기도 알림</span>
                            <span class="notify-desc">누군가 내 기도를 함께 기도하면 알려 드려요</span>
                        </div>
                        <label class="switch" aria-label="도고기도 알림">
                            <input type="checkbox" id="notify-together" ${s.togetherNotify ? 'checked' : ''}>
                            <span class="switch-track" aria-hidden="true"></span>
                        </label>
                    </div>
                </section>

                <section class="notify-section">
                    <h3 class="notify-subtitle">최근 도고기도 알림</h3>
                    <ul class="notify-log-list" id="notify-log-list">${logItems}</ul>
                </section>

                ${this.notify.notice ? `<p class="notify-perm-msg" id="notify-perm-msg" role="alert">${escapeHtml(this.notify.notice)}</p>` : ''}
                <p class="notify-footnote">${escapeHtml(NOTIFY_FOOTNOTE)}</p>
            </div>
        `;
    },

    bindNotifyModal() {
        const enabledEl = document.getElementById('notify-enabled');
        const timeWrap = document.getElementById('notify-time-wrap');
        const timeSelect = document.getElementById('notify-time-select');
        const togetherEl = document.getElementById('notify-together');

        if (enabledEl) {
            enabledEl.onchange = () => {
                const on = enabledEl.checked;
                if (timeWrap) timeWrap.classList.toggle('is-off', !on);
                this.saveNotifySettings({ notifyEnabled: on });
                if (on) this.requestPushForSettings();
            };
        }
        if (timeSelect) {
            timeSelect.onchange = () => {
                const time = getNotifyTimeOptions().includes(timeSelect.value) ? timeSelect.value : NOTIFY_DEFAULT_TIME;
                this.syncNotifyChips(time);
                this.saveNotifySettings({ notifyTime: time });
            };
        }
        document.querySelectorAll('#modal-body .notify-chip').forEach(chip => {
            chip.onclick = () => {
                const time = chip.dataset.time;
                if (!getNotifyTimeOptions().includes(time)) return;
                if (timeSelect) timeSelect.value = time;
                this.syncNotifyChips(time);
                this.saveNotifySettings({ notifyTime: time });
            };
        });
        if (togetherEl) {
            togetherEl.onchange = () => {
                this.saveNotifySettings({ togetherNotify: togetherEl.checked });
                if (togetherEl.checked) this.requestPushForSettings();
            };
        }
    },

    // 알림 모달 본문만 다시 그린다 (권한 안내 문구 반영 등)
    rerenderNotifyModalBody() {
        if (!this.notify.open) return;
        const body = document.getElementById('modal-body');
        if (!body) return;
        body.innerHTML = this.buildNotifyModalHtml();
        this.bindNotifyModal();
    },

    // 사용자가 알림 스위치를 켰을 때(사용자 제스처 안에서) 브라우저 권한 요청 → FCM 토큰 발급 → 저장
    async requestPushForSettings() {
        if (this.previewMode || !currentUser) return;
        const uid = currentUser.uid;
        this.notify.notice = '';
        let result;
        try {
            result = await Push.enable();
        } catch (err) {
            console.warn('푸시 토큰 발급 실패:', err);
            result = { ok: false, reason: 'error' };
        }
        if (!currentUser || currentUser.uid !== uid) return;
        if (result.ok) {
            try {
                await store.saveFcmToken(uid, result.token);
            } catch (err) {
                console.warn('푸시 토큰 저장 실패:', err);
                this.notify.notice = PUSH_NOTICE.error;
            }
        } else {
            this.notify.notice = PUSH_NOTICE[result.reason] || PUSH_NOTICE.error;
        }
        this.rerenderNotifyModalBody();
    },

    // 이미 권한이 허용된 기기에서 토큰을 조용히 최신 상태로 맞춘다 (권한 팝업 없음)
    async syncPushTokenSilently() {
        if (this.previewMode || !currentUser) return;
        const s = this.notify.settings || {};
        if (!s.notifyEnabled && !s.togetherNotify) return;
        if (!Push.supported() || Push.permission() !== 'granted') return;
        if (Date.now() - (this.notify.lastPushSyncAt || 0) < 60 * 1000) return;
        this.notify.lastPushSyncAt = Date.now();
        const uid = currentUser.uid;
        try {
            const result = await Push.enable();
            if (result && result.ok && currentUser && currentUser.uid === uid) {
                await store.saveFcmToken(uid, result.token);
            }
        } catch (err) {
            console.warn('푸시 토큰 동기화 실패:', err);
        }
    },

    syncNotifyChips(time) {
        document.querySelectorAll('#modal-body .notify-chip').forEach(chip => {
            const active = chip.dataset.time === time;
            chip.classList.toggle('active', active);
            chip.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
    },

    // ---------- 홈 화면 바로가기 (📲 버튼 · 안내 모달) ----------
    // beforeinstallprompt가 잡혀 있으면(Android Chrome 등) 버튼 클릭 즉시 시스템 설치 팝업을 띄운다.
    // 없으면(iOS Safari·인앱 브라우저·팝업을 한 번 닫은 뒤 등) 환경에 맞는 단계 안내를 모달로 보여 준다.
    async onInstallClick() {
        const base = {
            ua: navigator.userAgent,
            touch: (navigator.maxTouchPoints || 0) > 0,
            standalone: Install.isStandalone(),
            hasPrompt: !!Install.deferredPrompt
        };
        const kind = detectInstallKind(base);
        if (kind === 'standalone') {
            this.showToast('이미 홈 화면에서 열고 있어요 📲', { notice: true });
            return;
        }
        if (kind === 'prompt') {
            const promptEvent = Install.deferredPrompt;
            Install.deferredPrompt = null;
            try {
                promptEvent.prompt();
                const choice = await promptEvent.userChoice;
                if (choice && choice.outcome === 'accepted') {
                    Install.installed = true;
                    Install.syncButton();
                    this.showToast('홈 화면에 추가했어요 📲');
                }
                return;
            } catch (err) {
                console.warn('설치 팝업을 띄우지 못했습니다:', err);
            }
        }
        this.openInstallGuide(detectInstallKind(Object.assign({}, base, { hasPrompt: false })));
    },

    openInstallGuide(kind) {
        this.showModal(INSTALL_MODAL_TITLE, this.buildInstallGuideHtml(kind));
        this.bindInstallGuide();
    },

    buildInstallGuideHtml(kind) {
        if (kind === 'ios') {
            return `
                <div class="install-guide">
                    <p class="install-lead">아이폰·아이패드는 <strong>사파리</strong>에서 홈 화면에 추가할 수 있어요.</p>
                    <ol class="install-steps">
                        <li><span class="install-step-no">1</span><span>사파리 아래쪽 <strong>공유(□↑)</strong> 버튼을 누르세요.</span></li>
                        <li><span class="install-step-no">2</span><span>목록을 내려 <strong>홈 화면에 추가</strong>를 누르세요.</span></li>
                        <li><span class="install-step-no">3</span><span>오른쪽 위 <strong>추가</strong>를 누르면 홈 화면에 <strong>기도노트</strong> 아이콘이 생겨요.</span></li>
                    </ol>
                    <p class="install-footnote">홈 화면 아이콘으로 열면 주소창 없이 앱처럼 열려요.</p>
                </div>
            `;
        }
        if (kind === 'inapp') {
            return `
                <div class="install-guide">
                    <p class="install-lead">지금은 앱 안 브라우저라 홈 화면에 바로 추가할 수 없어요. <strong>크롬</strong>에서 열어 주세요.</p>
                    <ol class="install-steps">
                        <li><span class="install-step-no">1</span><span>오른쪽 위 <strong>⋮</strong>(또는 <strong>⋯</strong>) 메뉴를 누르세요.</span></li>
                        <li><span class="install-step-no">2</span><span><strong>다른 브라우저로 열기</strong> → <strong>Chrome</strong>을 선택하세요.</span></li>
                        <li><span class="install-step-no">3</span><span>크롬에서 열린 기도노트의 <strong>📲 홈 화면</strong> 버튼을 다시 누르세요.</span></li>
                    </ol>
                    <button type="button" class="install-copy-btn" id="btn-install-copy">🔗 링크 복사</button>
                </div>
            `;
        }
        if (kind === 'android') {
            return `
                <div class="install-guide">
                    <p class="install-lead">크롬 오른쪽 위 <strong>⋮</strong> 메뉴에서 홈 화면에 추가할 수 있어요.</p>
                    <ol class="install-steps">
                        <li><span class="install-step-no">1</span><span>크롬 오른쪽 위 <strong>⋮</strong> 메뉴를 누르세요.</span></li>
                        <li><span class="install-step-no">2</span><span><strong>홈 화면에 추가</strong>(또는 <strong>앱 설치</strong>)를 누르세요.</span></li>
                        <li><span class="install-step-no">3</span><span><strong>추가</strong>를 누르면 홈 화면에 <strong>기도노트</strong> 아이콘이 생겨요.</span></li>
                    </ol>
                    <p class="install-footnote">이미 추가했다면 홈 화면의 <strong>기도노트</strong> 아이콘으로 열어 주세요.</p>
                </div>
            `;
        }
        return `
            <div class="install-guide">
                <p class="install-lead">크롬·엣지 주소창 오른쪽의 <strong>설치</strong> 아이콘(또는 메뉴의 <strong>앱으로 설치</strong>)을 누르면 홈 화면·바탕화면에 바로가기가 생겨요.</p>
                <p class="install-footnote">휴대폰에서는 크롬으로 열어 <strong>📲 홈 화면</strong> 버튼을 눌러 주세요.</p>
            </div>
        `;
    },

    bindInstallGuide() {
        const copyBtn = document.getElementById('btn-install-copy');
        if (copyBtn) copyBtn.onclick = () => this.copyInstallLink();
    },

    async copyInstallLink() {
        let url = INSTALL_DEFAULT_URL;
        try {
            if (window.location && window.location.origin && window.location.origin.indexOf('http') === 0) {
                url = window.location.origin + '/';
            }
        } catch (err) { /* 기본 주소 사용 */ }
        let ok = false;
        try {
            if (navigator.clipboard && navigator.clipboard.writeText) {
                await navigator.clipboard.writeText(url);
                ok = true;
            }
        } catch (err) { ok = false; }
        if (!ok) {
            try {
                const ta = document.createElement('textarea');
                ta.value = url;
                ta.setAttribute('readonly', '');
                ta.style.position = 'fixed';
                ta.style.top = '-1000px';
                document.body.appendChild(ta);
                ta.select();
                ok = document.execCommand('copy');
                document.body.removeChild(ta);
            } catch (err) { ok = false; }
        }
        if (ok) {
            this.showToast('링크를 복사했어요. Chrome에 붙여 넣어 열어 주세요', { notice: true, duration: 3200 });
        } else {
            this.showToast(`주소 복사가 안 되면 직접 입력해 주세요: ${url}`, { notice: true, duration: 3600 });
        }
    },

    // ---------- 모달 · 토스트 ----------
    showModal(title, content) {
        document.getElementById('modal-title').innerText = title;
        document.getElementById('modal-body').innerHTML = content;
        this.modal.classList.remove('hidden');
    },

    closeModal() {
        this.modal.classList.add('hidden');
        this.answerModal = null;
        this.notify.open = false;
        if (this._verseRecoCleanup) { this._verseRecoCleanup(); this._verseRecoCleanup = null; }
    },

    showToast(message, opts = {}) {
        const el = document.getElementById('toast');
        if (!el) return;
        el.textContent = message;
        el.classList.toggle('toast-notice', !!opts.notice);
        el.classList.remove('hidden');
        el.classList.add('show');
        clearTimeout(this._toastTimer);
        this._toastTimer = setTimeout(() => {
            el.classList.remove('show');
            el.classList.add('hidden');
        }, opts.duration || 2400);
    }
};

// 앱 시작
const Utils = {
    isInAppBrowser() {
        const ua = navigator.userAgent.toLowerCase();
        return (ua.indexOf('kakao') > -1 || ua.indexOf('line') > -1 || ua.indexOf('naver') > -1 || ua.indexOf('facebook') > -1 || ua.indexOf('instagram') > -1);
    },

    checkExternalBrowser() {
        const ua = navigator.userAgent.toLowerCase();
        const currentUrl = window.location.href;

        // 안드로이드 카카오톡 등에서 외부 브라우저 강제 실행 (intent 스킴)
        if (ua.indexOf('android') > -1 && this.isInAppBrowser()) {
            if (ua.indexOf('kakao') > -1) {
                location.href = 'intent://' + currentUrl.replace(/https?:\/\//i, '') + '#Intent;scheme=https;package=com.android.chrome;end';
                return true;
            }
        }

        // iOS 또는 기타 환경에서 인앱 브라우저 안내 표시
        if (this.isInAppBrowser()) {
            this.showInAppNotice();
            return true;
        }

        return false;
    },

    showInAppNotice() {
        const notice = document.createElement('div');
        notice.className = 'inapp-notice';
        notice.innerHTML = `
            <h2>⚠️ 로그인을 위해<br>외부 브라우저로 이동해주세요</h2>
            <p>
                카카오톡, 인스타그램 등 앱 내 브라우저에서는<br>
                <span class="highlight">구글 로그인이 보안상 차단</span>되어 있습니다.<br><br>
                우측 상단 <span class="highlight">더보기(...)</span> 버튼을 눌러<br>
                <span class="highlight">'다른 브라우저로 열기'</span>를 선택해주세요!
            </p>
            <button class="nav-btn primary" onclick="location.reload()" style="padding: 1rem 2rem; font-size: 1.1rem;">이동 후 여기를 눌러주세요</button>
        `;
        document.body.appendChild(notice);
    }
};

// ---------- 미리보기 도우미 (QA·디자인 확인 전용 — Firestore에 저장하지 않음) ----------
const SAMPLE_PRAYERS = [
    { id: 's1', title: '2027년 우리 가정이 사랑과 평안으로 가득하게 하소서', year: 2027, type: 'annual', order: 1, isPublic: 'public', authorName: '도현', answered: false, answerContent: '', answerDate: '', myPrayerCount: 12, prayerCount: 12, togetherCount: 4, lastPrayedDate: getKstTodayStr(), lastMyPrayerDate: getKstTodayStr(), createdAt: '2026-12-27T00:00:00Z' },
    { id: 's2', title: '솔루션북 사업이 하나님의 기쁨이 되는 통로가 되게 하소서', year: 2027, type: 'annual', order: 2, isPublic: 'private', authorName: '도현', answered: true, answerContent: '오늘 좋은 조건으로 함께 일하기로 방향이 정해졌어요. 하나님께 감사!', answerDate: '2026-12-26', answerLogs: [
        { id: 's2a1', text: '기도를 시작한 첫 주에 거래처에서 연락이 왔어요. 작은 문이 열렸습니다. 감사합니다.', date: '2026-12-14', createdAt: '2026-12-14T09:10:00.000Z' },
        { id: 's2a2', text: '견적서를 보냈고, 담당 분이 다음 주에 미팅을 제안하셨어요.\n계속 기도로 준비하고 있습니다.', date: '2026-12-21', createdAt: '2026-12-21T10:30:00.000Z' },
        { id: 's2a3', text: '오늘 좋은 조건으로 함께 일하기로 방향이 정해졌어요. 하나님께 감사!', date: '2026-12-26', createdAt: '2026-12-26T08:15:00.000Z' }
    ], myPrayerCount: 8, prayerCount: 8, togetherCount: 0, lastPrayedDate: getKstTodayStr(), lastMyPrayerDate: '', createdAt: '2026-12-27T00:01:00Z' },
    { id: 's3', title: '아이들이 2027년에도 믿음 안에서 건강하게 자라게 하소서', year: 2027, type: 'annual', order: 3, isPublic: 'public', authorName: '도현', answered: true, answerContent: '새 학기 첫 주부터 아이가 기도제목을 스스로 적기 시작했어요. 감사합니다!', answerDate: '2026-12-27', myPrayerCount: 15, prayerCount: 15, togetherCount: 7, lastPrayedDate: '', lastMyPrayerDate: '', createdAt: '2026-12-27T00:02:00Z' },
    { id: 's4', title: '기도노트를 통해 더 많은 지인이 기도로 연결되게 하소서', year: 2027, type: 'annual', order: 4, isPublic: 'private', authorName: '도현', answered: false, answerContent: '', answerDate: '', myPrayerCount: 3, prayerCount: 3, togetherCount: 0, lastPrayedDate: '', lastMyPrayerDate: '', createdAt: '2026-12-27T00:03:00Z' },
    { id: 's5', title: '건강한 몸과 마음으로 2027년을 감사하며 보내게 하소서', year: 2027, type: 'annual', order: 5, isPublic: 'private', authorName: '도현', answered: false, answerContent: '', answerDate: '', myPrayerCount: 5, prayerCount: 5, togetherCount: 2, lastPrayedDate: '', lastMyPrayerDate: '', createdAt: '2026-12-27T00:04:00Z' },
    { id: 'p1', title: '건강한 몸과 마음으로 신앙생활 하기', year: '2025', type: 'annual', isPublic: 'public', authorName: 'DH K', answered: false, answerContent: '', answerDate: '', prayerCount: 3, togetherCount: 2, createdAt: '2026-03-01T15:04:53.476Z' },
    { id: 'p2', title: '영혼구원을 위한 기도', year: 2026, type: 'urgent', isPublic: 'private', authorName: '도현', answered: true, answerContent: '오랜 기도 끝에 가족 한 사람이 교회에 나오기 시작했습니다.', answerDate: '2026-11-20', prayerCount: 10, togetherCount: 0, createdAt: '2026-02-28T00:00:00Z' },
    { id: 'p3', title: '세계평화를 위한 기도', year: 2026, type: 'urgent', isPublic: 'private', authorName: '도현', answered: true, answerContent: '분쟁이 대화로 풀리기 시작했어요. 계속 기도 중입니다.', answerDate: '2026-10-02', answerLogs: [
        { id: 'p3a1', text: '마음이 평안하지 않아 가족과 함께 기도하기 시작했습니다.', date: '2026-08-15', createdAt: '2026-08-15T09:00:00.000Z' },
        { id: 'p3a2', text: '분쟁이 대화로 풀리기 시작했어요. 계속 기도 중입니다.', date: '2026-10-02', createdAt: '2026-10-02T09:00:00.000Z' }
    ], prayerCount: 6, togetherCount: 0, createdAt: '2026-02-28T00:00:00Z' }
];

const SAMPLE_TOGETHER_LOGS = [
    { id: 'tl1', ownerId: 'preview-user', prayerId: 's1', prayerTitle: '2027년 우리 가정이 사랑과 평안으로 가득하게 하소서', read: false, createdAt: { seconds: Math.floor(Date.now() / 1000) - 60 * 12 } },
    { id: 'tl2', ownerId: 'preview-user', prayerId: 's3', prayerTitle: '아이들이 2027년에도 믿음 안에서 건강하게 자라게 하소서', read: false, createdAt: { seconds: Math.floor(Date.now() / 1000) - 60 * 60 * 3 } },
    { id: 'tl3', ownerId: 'preview-user', prayerId: 's1', prayerTitle: '2027년 우리 가정이 사랑과 평안으로 가득하게 하소서', read: true, createdAt: { seconds: Math.floor(Date.now() / 1000) - 60 * 60 * 26 } }
];

window.__pwPreview = function (mode) {
    UI.previewMode = true;
    UI.answerModal = null;
    UI.notify.open = false;
    document.getElementById('modal-overlay').classList.add('hidden');
    currentUser = { uid: 'preview-user', displayName: '도현', photoURL: '' };
    document.getElementById('btn-login').classList.add('hidden');
    document.getElementById('user-profile').classList.remove('hidden');
    const previewBell = document.getElementById('btn-notify');
    if (previewBell) previewBell.classList.remove('hidden');
    const previewPhoto = document.getElementById('user-photo');
    if (previewPhoto) { previewPhoto.removeAttribute('src'); previewPhoto.style.display = 'none'; }
    UI.view = 'notebook';

    if (mode === 'onboarding') {
        UI.prayers = []; UI.prayers2027 = []; UI.pastPrayers = [];
        UI.renderOnboarding();
    } else if (mode === 'onboarding-entries') {
        UI.prayers = []; UI.prayers2027 = []; UI.pastPrayers = [];
        UI.renderOnboarding();
        UI.setOnboardCount(5);
        UI.onboard.drafts[0].title = '우리 가정이 사랑과 평안으로 가득하게 하소서';
        UI.onboard.drafts[1].title = '솔루션북 사업이 하나님의 기쁨이 되는 통로가 되게 하소서';
        UI.onboard.drafts[2].title = '아이들이 믿음 안에서 건강하게 자라게 하소서';
        UI.onboard.drafts[3].title = '기도노트를 통해 지인들이 기도로 연결되게 하소서';
        UI.onboard.drafts[4].title = '건강한 몸과 마음으로 2027년을 감사하며 보내게 하소서';
        UI.onboard.drafts[0].isPublic = true;
        UI.renderOnboardEntries();
    } else if (mode === 'past') {
        UI.setPrayers(SAMPLE_PRAYERS);
        UI.view = 'past';
        UI.renderLoggedInView();
    } else if (mode === 'notify' || mode === 'notify-denied') {
        UI.setPrayers(SAMPLE_PRAYERS);
        UI.view = 'notebook';
        UI.renderLoggedInView();
        UI.notify.settings = { notifyEnabled: true, notifyTime: '07:00', togetherNotify: true };
        UI.notify.logs = UI.sortTogetherLogs(SAMPLE_TOGETHER_LOGS);
        UI.notify.loaded = true;
        UI.refreshNotifyBadge();
        UI.openNotifyModal();
        if (mode === 'notify-denied') {
            UI.notify.notice = PUSH_NOTICE.denied;
            UI.rerenderNotifyModalBody();
        }
    } else {
        UI.setPrayers(SAMPLE_PRAYERS);
        UI.view = 'notebook';
        UI.renderLoggedInView();
    }
};

// ---------- 웹 푸시(FCM) 연결 도우미 ----------
// 브라우저 알림 권한 → FCM 토큰 발급(getToken, VAPID 공개키) → notification_settings/{uid}.tokens 저장
const Push = {
    currentToken: null,
    _messaging: null,
    _onMessageBound: false,

    supported() {
        try {
            return typeof window !== 'undefined'
                && 'Notification' in window
                && 'serviceWorker' in navigator
                && typeof firebase !== 'undefined'
                && typeof firebase.messaging === 'function';
        } catch (err) {
            return false;
        }
    },

    permission() {
        try { return ('Notification' in window) ? Notification.permission : 'unsupported'; }
        catch (err) { return 'unsupported'; }
    },

    getMessaging() {
        if (!this._messaging) this._messaging = firebase.messaging();
        return this._messaging;
    },

    async getRegistration() {
        if (!('serviceWorker' in navigator)) return null;
        try {
            const timeout = new Promise(resolve => setTimeout(() => resolve(null), 8000));
            return await Promise.race([navigator.serviceWorker.ready, timeout]);
        } catch (err) {
            return null;
        }
    },

    // 앱이 화면에 떠 있을 때(포그라운드) 도착한 푸시는 토스트로 보여 준다.
    bindForegroundMessage() {
        if (this._onMessageBound || !this.supported()) return;
        try {
            this.getMessaging().onMessage((payload) => {
                const n = (payload && payload.notification) || {};
                const d = (payload && payload.data) || {};
                const body = n.body || d.body || '';
                if (!body) return;
                UI.showToast(`${n.title || '2027년 기도노트'} · ${body}`, { notice: true, duration: 4000 });
            });
            this._onMessageBound = true;
        } catch (err) {
            console.warn('포그라운드 메시지 핸들러 설정 실패:', err);
        }
    },

    // 권한 확인/요청(사용자 제스처 안에서만 호출) → FCM 토큰 발급
    async enable() {
        if (!this.supported()) return { ok: false, reason: 'unsupported' };
        if (Notification.permission === 'denied') return { ok: false, reason: 'denied' };
        if (Notification.permission === 'default') {
            const perm = await new Promise((resolve) => {
                let settled = false;
                const done = (value) => { if (!settled) { settled = true; resolve(value); } };
                try {
                    const maybe = Notification.requestPermission(done);
                    if (maybe && typeof maybe.then === 'function') maybe.then(done).catch(() => done('denied'));
                } catch (err) {
                    done('denied');
                }
            });
            if (perm !== 'granted') return { ok: false, reason: perm === 'denied' ? 'denied' : 'dismissed' };
        }
        const reg = await this.getRegistration();
        if (!reg) return { ok: false, reason: 'error' };
        const token = await this.getMessaging().getToken({
            vapidKey: FCM_VAPID_PUBLIC_KEY,
            serviceWorkerRegistration: reg
        });
        if (!token) return { ok: false, reason: 'no_token' };
        this.currentToken = token;
        this.bindForegroundMessage();
        return { ok: true, token };
    },

    // 로그아웃 시 이 기기의 토큰을 FCM과 Firestore 목록에서 함께 정리한다.
    async clearOnLogout() {
        if (!currentUser || !this.supported()) return;
        if (Notification.permission !== 'granted') return;
        const uid = currentUser.uid;
        let token = this.currentToken;
        try {
            if (!token) {
                const reg = await this.getRegistration();
                if (reg) token = await this.getMessaging().getToken({ vapidKey: FCM_VAPID_PUBLIC_KEY, serviceWorkerRegistration: reg });
            }
        } catch (err) {
            console.warn('로그아웃 전 토큰 확인 실패:', err);
        }
        try {
            await this.getMessaging().deleteToken();
        } catch (err) {
            console.warn('FCM 토큰 삭제 실패:', err);
        }
        this.currentToken = null;
        if (token) {
            try {
                await store.removeFcmToken(uid, token);
            } catch (err) {
                console.warn('푸시 토큰 목록 정리 실패:', err);
            }
        }
    }
};

// PWA: 푸시 알림 서비스워커 등록 (FCM 백그라운드 수신 — 캐시는 쓰지 않는다)
function registerPushServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('/firebase-messaging-sw.js').catch((err) => {
            console.warn('Service worker registration failed:', err);
        });
    });
}

// 인앱 브라우저 체크 실행
if (!Utils.checkExternalBrowser()) {
    UI.init();
    Install.attach();
    registerPushServiceWorker();
}
