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

// ---------- 날짜 · 공통 유틸 ----------
// 로컬 시간대 기준 YYYY-MM-DD 문자열
function getTodayStr(date = new Date()) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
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

// 오늘 또는 어제부터 이어진 연속 기도 일수
function getStreak(prayers) {
    const dates = collectPrayerDates(prayers);
    if (!dates.size) return 0;

    const now = new Date();
    const cursor = new Date(now.getFullYear(), now.getMonth(), now.getDate());

    if (!dates.has(getTodayStr(cursor))) {
        cursor.setDate(cursor.getDate() - 1);
        if (!dates.has(getTodayStr(cursor))) return 0;
    }

    let streak = 0;
    while (dates.has(getTodayStr(cursor))) {
        streak += 1;
        cursor.setDate(cursor.getDate() - 1);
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

    // 기도 버튼: 누를 때마다 내 기도 횟수(myPrayerCount) +1, 오늘 날짜도 기록
    // (기존 문서에 남아 있는 prayerCount도 같은 값으로 함께 맞춰 준다)
    async pressPrayed(id) {
        const todayStr = getTodayStr();
        const docRef = db.collection(this.collection).doc(id);
        let result = null;

        try {
            await db.runTransaction(async (transaction) => {
                const doc = await transaction.get(docRef);
                if (!doc.exists) throw new Error('Document does not exist!');

                const data = doc.data() || {};
                const current = (data.myPrayerCount !== undefined && data.myPrayerCount !== null)
                    ? toNumber(data.myPrayerCount, 0)
                    : toNumber(data.prayerCount, 0);
                const existingDates = Array.isArray(data.prayerDates)
                    ? data.prayerDates.filter(d => isDateStr(d))
                    : [];

                let dates = existingDates.filter(d => d !== todayStr);
                dates.push(todayStr);
                dates.sort();
                // 최근 365일만 유지
                if (dates.length > 365) dates = dates.slice(dates.length - 365);

                const nextCount = current + 1;
                transaction.update(docRef, {
                    myPrayerCount: nextCount,
                    prayerCount: nextCount,
                    lastPrayedDate: todayStr,
                    prayerDates: dates
                });
                result = {
                    myPrayerCount: nextCount,
                    prayerCount: nextCount,
                    prayerDates: dates,
                    lastPrayedDate: todayStr
                };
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

// UI 관리자
const UI = {
    view: 'notebook',          // 'notebook' (2027년 기도노트) | 'past' (지난 기도)
    pastYearFilter: 'all',     // 'all' | '2026' | '2025' | ...
    prayers: [],
    prayers2027: [],
    pastPrayers: [],
    onboard: { count: 0, drafts: [] },
    pendingHomeAfterLogin: false,
    _toastTimer: null,

    init() {
        this.main = document.getElementById('main-content');
        this.modal = document.getElementById('modal-overlay');
        const loginBtn = document.getElementById('btn-login');
        const logoutBtn = document.getElementById('btn-logout');
        const addBtn = document.getElementById('btn-add-prayer');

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
            logoutBtn.onclick = () => auth.signOut();
        }

        // 상단바의 '+ 기도제목' 버튼
        if (addBtn) {
            addBtn.addEventListener('click', async (e) => {
                e.preventDefault();
                if (!currentUser) {
                    this.showToast('로그인 후 기도제목을 추가할 수 있어요');
                    return;
                }
                const url = new URL(window.location);
                if (url.searchParams.has('share')) {
                    url.searchParams.delete('share');
                    window.history.pushState({}, '', url);
                    this.view = 'notebook';
                    await this.renderHome();
                    this.openPrayerForm2027(null);
                    return;
                }
                if (this.view === 'past') {
                    this.openPastForm(null);
                    return;
                }
                this.openPrayerForm2027(null);
            });
        }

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
                this.handleInitialView();
            } else {
                currentUser = null;
                loginBtn.classList.remove('hidden');
                document.getElementById('user-profile').classList.add('hidden');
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
    },

    // ---------- 2027년 첫 진입: 몇 개의 기도제목을 정했나요? ----------
    renderOnboarding() {
        const quick = Array.from({ length: 10 }, (_, i) => `<button type="button" class="num-btn" data-count="${i + 1}">${i + 1}</button>`).join('');

        this.main.innerHTML = `
            <section class="onboard-view" aria-label="2027년 기도제목 정하기">
                <div class="onboard-hero">
                    <span class="onboard-eyebrow">2027년 기도노트</span>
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
                    <button type="button" class="link-btn" id="ob-to-past">지난 기도(2026·2025) 보러 가기 →</button>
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

    // ---------- 공통 탭 헤더 ----------
    viewHeader(active, title, lead) {
        const isNb = active === 'notebook';
        const isPast = active === 'past';
        return `
            <header class="nb-header">
                <div class="nb-head-copy">
                    <h1 class="nb-title">${escapeHtml(title)}</h1>
                    <p class="nb-lead">${lead}</p>
                </div>
                <div class="nb-tabs" role="tablist" aria-label="기도노트 탭">
                    <button type="button" class="nb-tab ${isNb ? 'active' : ''}" data-view="notebook" role="tab" aria-selected="${isNb ? 'true' : 'false'}">2027년 기도노트</button>
                    <button type="button" class="nb-tab ${isPast ? 'active' : ''}" data-view="past" role="tab" aria-selected="${isPast ? 'true' : 'false'}">지난 기도(2026·2025)</button>
                </div>
            </header>
        `;
    },

    bindTabs() {
        this.main.querySelectorAll('.nb-tab').forEach(tab => {
            tab.onclick = () => {
                const next = tab.dataset.view;
                if (next === this.view) return;
                this.view = next;
                this.renderLoggedInView();
                window.scrollTo({ top: 0, behavior: 'smooth' });
            };
        });
    },

    // ---------- 메인: 2027년 기도노트 ----------
    renderNotebook() {
        const list = this.prayers2027;
        const todayStr = getTodayStr();
        const doneToday = list.filter(p => p.lastPrayedDate === todayStr).length;
        const streak = getStreak(list);
        const answered = list.filter(p => p.answered === true).length;
        const myTotal = list.reduce((s, p) => s + getMyCount(p), 0);
        const tgTotal = list.reduce((s, p) => s + getTogetherCount(p), 0);

        this.main.innerHTML = `
            <section class="notebook-view" aria-label="2027년 기도노트">
                ${this.viewHeader('notebook', '2027년 기도노트', `기도제목 ${list.length}개 · 기도 버튼을 누르면 내 기도와 함께 기도가 나란히 쌓여요.`)}

                <div class="summary-bar" id="nb-summary" aria-label="2027년 기도 요약">
                    <span class="summary-item blue" id="sum-today">오늘 기도 ${doneToday} / ${list.length}</span>
                    <span class="summary-item amber" id="sum-streak">🔥 ${streak}일 연속</span>
                    <span class="summary-item green" id="sum-answered">응답 ${answered}건</span>
                    <span class="summary-item" id="sum-my">🙏 내 기도 ${myTotal}회</span>
                    <span class="summary-item indigo" id="sum-together">🤝 함께 기도 ${tgTotal}회</span>
                </div>

                <div class="prayer-list" id="home-prayer-list">
                    ${list.map((p, i) => this.createPrayerCard(p, i + 1)).join('')}
                </div>

                <div class="nb-footer-actions">
                    <button type="button" class="btn-add-2027" id="btn-add-2027">+ 2027년 기도제목 추가</button>
                </div>
            </section>
        `;

        this.bindNotebookEvents();
    },

    createPrayerCard(p, no) {
        const isAnswered = p.answered === true;
        const isPublic = p.isPublic === 'public';
        const my = getMyCount(p);
        const tg = getTogetherCount(p);
        const total = my + tg;
        const hasAnswer = !!(p.answerContent || p.answerDate);

        return `
            <article class="pcard ${isAnswered ? 'answered' : ''}" id="prayer-${p.id}" data-id="${p.id}">
                <div class="pcard-head">
                    <span class="pcard-no" aria-label="${no}번 기도제목">${no}</span>
                    <h3 class="pcard-title">${escapeHtml(p.title)}</h3>
                    <span class="vis-chip ${isPublic ? 'pub' : 'priv'}">${isPublic ? '공개' : '비공개'}</span>
                </div>

                ${hasAnswer ? `
                    <div class="p-answer-box">
                        <span class="answer-label">응답${p.answerDate ? ` · ${escapeHtml(p.answerDate)}` : ''}</span>
                        <span class="answer-text">${escapeHtml(p.answerContent || '')}</span>
                    </div>
                ` : ''}

                <div class="pcard-pray">
                    <button type="button" class="btn-prayed" data-id="${p.id}">
                        <span aria-hidden="true">🙏</span> 기도하기
                    </button>
                    <div class="count-pair" aria-label="기도 횟수">
                        <div class="cp-cell mine">
                            <span class="cp-label">내 기도</span>
                            <span class="cp-val"><strong class="cp-num" id="my-count-${p.id}">${my}</strong><span class="cp-unit">회</span></span>
                        </div>
                        <div class="cp-cell together">
                            <span class="cp-label">함께 기도</span>
                            <span class="cp-val"><strong class="cp-num" id="tg-count-${p.id}">${tg}</strong><span class="cp-unit">회</span></span>
                        </div>
                    </div>
                </div>

                <div class="pcard-foot">
                    <span class="pcard-total">누적 <strong id="total-count-${p.id}">${total}</strong>회</span>
                    <div class="pcard-actions">
                        <button type="button" class="act-btn btn-share" data-id="${p.id}">🔗 공유</button>
                        ${isPublic ? `<button type="button" class="act-btn btn-toggle-public" data-id="${p.id}" data-public="0">비공개로</button>` : ''}
                        <button type="button" class="act-btn btn-edit" data-id="${p.id}">수정</button>
                        <button type="button" class="act-btn btn-answer" data-id="${p.id}">${isAnswered ? '응답 수정' : '응답 기록'}</button>
                        <button type="button" class="act-btn danger btn-delete" data-id="${p.id}">삭제</button>
                    </div>
                </div>
            </article>
        `;
    },

    bindNotebookEvents() {
        this.bindTabs();

        const addBtn = document.getElementById('btn-add-2027');
        if (addBtn) addBtn.onclick = () => this.openPrayerForm2027(null);

        this.main.querySelectorAll('.btn-prayed').forEach(btn => {
            btn.onclick = () => this.onPrayClick(btn);
        });
        this.main.querySelectorAll('.btn-share').forEach(btn => {
            btn.onclick = () => this.sharePrayer(btn.dataset.id);
        });
        this.main.querySelectorAll('.btn-toggle-public').forEach(btn => {
            btn.onclick = async () => {
                const id = btn.dataset.id;
                if (!confirm('비공개로 전환하면 기존 공유 링크로 기도제목이 보이지 않습니다. 비공개로 바꿀까요?')) return;
                try {
                    await store.update(id, { isPublic: 'private' });
                    this.showToast('비공개로 전환했습니다');
                    await this.reloadAndRender();
                } catch (err) {
                    console.error('비공개 전환 실패:', err);
                    alert('변경에 실패했습니다. 잠시 후 다시 시도해 주세요.');
                }
            };
        });
        this.main.querySelectorAll('.btn-edit').forEach(btn => {
            btn.onclick = () => {
                const p = this.prayers2027.find(x => x.id === btn.dataset.id);
                if (p) this.openPrayerForm2027(p);
            };
        });
        this.main.querySelectorAll('.btn-answer').forEach(btn => {
            btn.onclick = () => this.openAnswerModal(btn.dataset.id);
        });
        this.main.querySelectorAll('.btn-delete').forEach(btn => {
            btn.onclick = () => this.onDeleteClick(btn.dataset.id);
        });
    },

    updateSummaryChips() {
        const list = this.prayers2027;
        const todayStr = getTodayStr();
        const doneToday = list.filter(p => p.lastPrayedDate === todayStr).length;
        const streak = getStreak(list);
        const answered = list.filter(p => p.answered === true).length;
        const myTotal = list.reduce((s, p) => s + getMyCount(p), 0);
        const tgTotal = list.reduce((s, p) => s + getTogetherCount(p), 0);

        const set = (id, text) => { const el = document.getElementById(id); if (el) el.textContent = text; };
        set('sum-today', `오늘 기도 ${doneToday} / ${list.length}`);
        set('sum-streak', `🔥 ${streak}일 연속`);
        set('sum-answered', `응답 ${answered}건`);
        set('sum-my', `🙏 내 기도 ${myTotal}회`);
        set('sum-together', `🤝 함께 기도 ${tgTotal}회`);
    },

    async onPrayClick(btn) {
        const id = btn.dataset.id;
        if (!id || btn.disabled) return;
        btn.disabled = true;
        btn.classList.add('praying');

        try {
            const res = await store.pressPrayed(id);
            const target = this.prayers.find(p => p.id === id);
            if (target) {
                target.myPrayerCount = res.myPrayerCount;
                target.prayerCount = res.prayerCount;
                target.prayerDates = res.prayerDates;
                target.lastPrayedDate = res.lastPrayedDate;
            }

            const myEl = document.getElementById(`my-count-${id}`);
            if (myEl) {
                myEl.textContent = String(res.myPrayerCount);
                bumpEl(myEl);
            }
            const totalEl = document.getElementById(`total-count-${id}`);
            if (totalEl) totalEl.textContent = String(res.myPrayerCount + (target ? getTogetherCount(target) : 0));

            this.updateSummaryChips();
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

        this.showModal(isEdit ? '2027년 기도제목 수정' : '2027년 기도제목 추가', `
            <form id="prayer-form-2027">
                <div class="input-group">
                    <label for="pf-title">기도제목</label>
                    <textarea id="pf-title" name="title" rows="3" maxlength="200" placeholder="2027년에 기도할 제목을 적어 주세요" required>${isEdit ? escapeHtml(editData.title) : ''}</textarea>
                </div>
                <div class="input-group">
                    <label for="pf-public">공개 여부</label>
                    <select id="pf-public" name="isPublic">
                        <option value="private" ${pub ? '' : 'selected'}>비공개 (나만 보기)</option>
                        <option value="public" ${pub ? 'selected' : ''}>공개 (공유 링크로 기도 부탁)</option>
                    </select>
                </div>
                <button type="submit" class="submit-btn">${isEdit ? '수정 저장' : '2027년 기도제목 등록'}</button>
            </form>
        `);

        const form = document.getElementById('prayer-form-2027');
        const titleEl = document.getElementById('pf-title');
        if (titleEl) titleEl.focus();

        form.onsubmit = async (e) => {
            e.preventDefault();
            const title = titleEl.value.trim();
            if (!title) {
                alert('기도제목을 입력해 주세요.');
                return;
            }
            const isPublic = document.getElementById('pf-public').value === 'public' ? 'public' : 'private';
            const submitBtn = form.querySelector('.submit-btn');
            if (submitBtn) submitBtn.disabled = true;

            try {
                if (isEdit) {
                    await store.update(editData.id, { title, isPublic });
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
                        isPublic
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

    // ---------- 지난 기도(2026·2025) ----------
    renderPast() {
        const years = new Set();
        this.pastPrayers.forEach(p => {
            const y = getPrayerYear(p);
            if (y) years.add(String(y));
        });
        years.add('2026');
        years.add('2025');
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
            <section class="past-view" aria-label="지난 기도 기록">
                ${this.viewHeader('past', '지난 기도 기록', '2026·2025년 등 지난 기도제목과 응답 여부를 txt처럼 간단히 남겨 두는 곳입니다.')}

                <div class="past-toolbar">
                    <div class="year-chips" role="group" aria-label="연도 선택">
                        <button type="button" class="year-chip ${filter === 'all' ? 'active' : ''}" data-year="all">전체 ${this.pastPrayers.length}</button>
                        ${sortedYears.map(y => `<button type="button" class="year-chip ${filter === String(y) ? 'active' : ''}" data-year="${y}">${y}년</button>`).join('')}
                        ${hasNoYear ? `<button type="button" class="year-chip ${filter === 'none' ? 'active' : ''}" data-year="none">연도 미상</button>` : ''}
                    </div>
                    <button type="button" class="btn-soft" id="btn-add-past">+ 지난 기도 추가</button>
                </div>

                <div class="past-list" id="past-list">
                    ${filtered.length
                        ? filtered.map(p => this.createPastCard(p)).join('')
                        : `<div class="empty-state">${filter === 'all' ? '아직 기록된 지난 기도가 없습니다.' : (filter === 'none' ? '연도 미상인 지난 기도가 없습니다.' : `${escapeHtml(filter)}년에 기록된 지난 기도가 없습니다.`)}<br><strong>+ 지난 기도 추가</strong>로 2026·2025년 기도제목과 응답을 남겨 보세요.</div>`}
                </div>

                <p class="past-hint">기존에 쓰던 ‘올해의 기도 · 수시 기도’ 기록도 모두 여기에 그대로 남아 있어요.</p>
            </section>
        `;

        this.bindPastEvents();
    },

    createPastCard(p) {
        const year = getPrayerYear(p);
        const yearLabel = year ? `${year}년` : '연도 미상';
        const isAnswered = p.answered === true;
        const isPublic = p.isPublic === 'public';
        const hasAnswer = !!(p.answerContent || p.answerDate);
        const createdText = formatDateShort(p.createdAt);

        return `
            <article class="past-card ${isAnswered ? 'answered' : ''}" id="prayer-${p.id}" data-id="${p.id}">
                <div class="past-card-head">
                    <span class="year-badge">${escapeHtml(yearLabel)}</span>
                    <h3 class="past-card-title">${escapeHtml(p.title)}</h3>
                    <span class="badge ${isAnswered ? 'success' : 'muted'}">${isAnswered ? '응답' : '미응답'}</span>
                    ${isPublic ? '<span class="vis-chip pub">공개</span>' : ''}
                </div>

                ${hasAnswer ? `
                    <div class="p-answer-box">
                        <span class="answer-label">응답${p.answerDate ? ` · ${escapeHtml(p.answerDate)}` : ''}</span>
                        <span class="answer-text">${escapeHtml(p.answerContent || '')}</span>
                    </div>
                ` : ''}

                <div class="past-card-foot">
                    <span class="past-meta">${createdText ? `${escapeHtml(createdText)} 기록` : ''}</span>
                    <div class="pcard-actions">
                        ${isPublic ? `<button type="button" class="act-btn btn-share" data-id="${p.id}">🔗 공유</button>` : ''}
                        <button type="button" class="act-btn btn-edit-past" data-id="${p.id}">수정</button>
                        <button type="button" class="act-btn danger btn-delete" data-id="${p.id}">삭제</button>
                    </div>
                </div>
            </article>
        `;
    },

    bindPastEvents() {
        this.bindTabs();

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
        const answered = isEdit && editData.answered === true;
        const pub = isEdit && editData.isPublic === 'public';

        this.showModal(isEdit ? '지난 기도 기록 수정' : '지난 기도 기록 추가', `
            <form id="past-form">
                <div class="form-row">
                    <div class="input-group">
                        <label for="past-year">연도</label>
                        <input id="past-year" name="year" type="number" min="1990" max="2026" inputmode="numeric" value="${escapeHtml(String(yearValue))}" required>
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
                    <label for="past-title-input">지난 기도제목</label>
                    <textarea id="past-title-input" name="title" rows="2" maxlength="200" placeholder="예: 2026년 우리 가정의 평안" required>${isEdit ? escapeHtml(editData.title) : ''}</textarea>
                </div>
                <div class="input-group">
                    <label class="check-label"><input type="checkbox" id="past-answered" name="answered" ${answered ? 'checked' : ''}> 응답 받음</label>
                </div>
                <div class="input-group">
                    <label for="past-answer-input">응답 내용 (선택 · txt 기록)</label>
                    <textarea id="past-answer-input" name="answerContent" rows="4" maxlength="2000" placeholder="응답 여부와 내용을 자유롭게 적어 주세요">${isEdit ? escapeHtml(editData.answerContent || '') : ''}</textarea>
                </div>
                <button type="submit" class="submit-btn">${isEdit ? '수정 저장' : '지난 기도 등록'}</button>
            </form>
        `);

        const form = document.getElementById('past-form');
        const titleEl = document.getElementById('past-title-input');
        if (titleEl) titleEl.focus();

        form.onsubmit = async (e) => {
            e.preventDefault();
            const yearNum = parseInt(document.getElementById('past-year').value, 10);
            if (!Number.isFinite(yearNum) || yearNum < 1900 || yearNum > 2026) {
                alert('지난 기도 연도는 2026년 이하로 입력해 주세요.\n2027년 기도제목은 메인 화면의 + 기도제목으로 추가합니다.');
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
                    await store.update(editData.id, {
                        title,
                        year: yearNum,
                        answered: answeredNow,
                        answerContent,
                        answerDate: answeredNow ? (editData.answerDate || getTodayStr()) : '',
                        isPublic
                    });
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
                this.showToast(isEdit ? '지난 기도 기록을 수정했습니다' : '지난 기도 기록을 추가했습니다');
                await this.reloadAndRender();
            } catch (err) {
                console.error('지난 기도 저장 실패:', err);
                if (submitBtn) submitBtn.disabled = false;
                alert('저장 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.');
            }
        };
    },

    // ---------- 응답 기록 모달 (2027년 카드) ----------
    async openAnswerModal(id) {
        const p = this.prayers.find(item => item.id === id);
        if (!p) return alert('기도 제목을 찾을 수 없습니다.');

        this.showModal('기도 응답 기록', `
            <form id="answer-form">
                <div class="input-group">
                    <label for="answer-date">응답 날짜</label>
                    <input type="date" id="answer-date" name="answerDate" value="${escapeHtml(p.answerDate || getTodayStr())}" required>
                </div>
                <div class="input-group">
                    <label for="answer-content">응답·간증 내용</label>
                    <textarea id="answer-content" name="answerContent" rows="5" placeholder="하나님이 어떻게 응답하셨나요? 오늘의 간증을 자유롭게 남겨 주세요." required>${escapeHtml(p.answerContent || '')}</textarea>
                </div>
                <button type="submit" class="submit-btn">${p.answered ? '응답·간증 수정 저장' : '응답·간증 저장'}</button>
                ${p.answered ? '<button type="button" class="link-danger-btn" id="clear-answer-btn">응답 기록 지우기</button>' : ''}
            </form>
        `);

        const form = document.getElementById('answer-form');
        const contentEl = document.getElementById('answer-content');
        if (contentEl) contentEl.focus();

        form.onsubmit = async (e) => {
            e.preventDefault();
            const content = contentEl.value.trim();
            if (!content) {
                alert('응답·간증 내용을 입력해 주세요.');
                return;
            }
            const submitBtn = form.querySelector('.submit-btn');
            if (submitBtn) submitBtn.disabled = true;

            try {
                await store.update(id, {
                    answered: true,
                    answerContent: content,
                    answerDate: document.getElementById('answer-date').value
                });
                this.closeModal();
                this.showToast('응답을 기록했습니다');
                await this.reloadAndRender();
            } catch (err) {
                console.error('응답 저장 실패:', err);
                if (submitBtn) submitBtn.disabled = false;
                alert('응답 저장에 실패했습니다. 잠시 후 다시 시도해 주세요.');
            }
        };

        const clearBtn = document.getElementById('clear-answer-btn');
        if (clearBtn) clearBtn.onclick = async () => {
            if (!confirm('응답 기록을 지우고 미응답으로 되돌릴까요?')) return;
            try {
                await store.update(id, { answered: false, answerContent: '', answerDate: '' });
                this.closeModal();
                this.showToast('응답 기록을 지웠습니다');
                await this.reloadAndRender();
            } catch (err) {
                console.error('응답 기록 지우기 실패:', err);
                alert('응답 기록을 지우지 못했습니다. 잠시 후 다시 시도해 주세요.');
            }
        };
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
                : (p.type === 'urgent' ? '수시 기도' : (year ? `${year}년 기도` : '지난 기도'));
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
                                <span class="ss-label">함께 기도</span>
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

    // ---------- 모달 · 토스트 ----------
    showModal(title, content) {
        document.getElementById('modal-title').innerText = title;
        document.getElementById('modal-body').innerHTML = content;
        this.modal.classList.remove('hidden');
    },

    closeModal() {
        this.modal.classList.add('hidden');
    },

    showToast(message) {
        const el = document.getElementById('toast');
        if (!el) return;
        el.textContent = message;
        el.classList.remove('hidden');
        el.classList.add('show');
        clearTimeout(this._toastTimer);
        this._toastTimer = setTimeout(() => {
            el.classList.remove('show');
            el.classList.add('hidden');
        }, 2400);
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
    { id: 's1', title: '2027년 우리 가정이 사랑과 평안으로 가득하게 하소서', year: 2027, type: 'annual', order: 1, isPublic: 'public', authorName: '도현', answered: false, answerContent: '', answerDate: '', myPrayerCount: 12, prayerCount: 12, togetherCount: 4, lastPrayedDate: getTodayStr(), createdAt: '2026-12-27T00:00:00Z' },
    { id: 's2', title: '솔루션북 사업이 하나님의 기쁨이 되는 통로가 되게 하소서', year: 2027, type: 'annual', order: 2, isPublic: 'private', authorName: '도현', answered: false, answerContent: '', answerDate: '', myPrayerCount: 8, prayerCount: 8, togetherCount: 0, lastPrayedDate: getTodayStr(), createdAt: '2026-12-27T00:01:00Z' },
    { id: 's3', title: '아이들이 2027년에도 믿음 안에서 건강하게 자라게 하소서', year: 2027, type: 'annual', order: 3, isPublic: 'public', authorName: '도현', answered: true, answerContent: '새 학기 첫 주부터 아이가 기도제목을 스스로 적기 시작했어요. 감사합니다!', answerDate: '2026-12-27', myPrayerCount: 15, prayerCount: 15, togetherCount: 7, lastPrayedDate: '', createdAt: '2026-12-27T00:02:00Z' },
    { id: 's4', title: '기도노트를 통해 더 많은 지인이 기도로 연결되게 하소서', year: 2027, type: 'annual', order: 4, isPublic: 'private', authorName: '도현', answered: false, answerContent: '', answerDate: '', myPrayerCount: 3, prayerCount: 3, togetherCount: 0, lastPrayedDate: '', createdAt: '2026-12-27T00:03:00Z' },
    { id: 's5', title: '건강한 몸과 마음으로 2027년을 감사하며 보내게 하소서', year: 2027, type: 'annual', order: 5, isPublic: 'private', authorName: '도현', answered: false, answerContent: '', answerDate: '', myPrayerCount: 5, prayerCount: 5, togetherCount: 2, lastPrayedDate: '', createdAt: '2026-12-27T00:04:00Z' },
    { id: 'p1', title: '건강한 몸과 마음으로 신앙생활 하기', year: '2025', type: 'annual', isPublic: 'public', authorName: 'DH K', answered: false, answerContent: '', answerDate: '', prayerCount: 3, togetherCount: 2, createdAt: '2026-03-01T15:04:53.476Z' },
    { id: 'p2', title: '영혼구원을 위한 기도', year: 2026, type: 'urgent', isPublic: 'private', authorName: '도현', answered: true, answerContent: '오랜 기도 끝에 가족 한 사람이 교회에 나오기 시작했습니다.', answerDate: '2026-11-20', prayerCount: 10, togetherCount: 0, createdAt: '2026-02-28T00:00:00Z' },
    { id: 'p3', title: '세계평화를 위한 기도', year: 2026, type: 'urgent', isPublic: 'private', authorName: '도현', answered: false, answerContent: '', answerDate: '', prayerCount: 6, togetherCount: 0, createdAt: '2026-02-28T00:00:00Z' }
];

window.__pwPreview = function (mode) {
    currentUser = { uid: 'preview-user', displayName: '도현', photoURL: '' };
    document.getElementById('btn-login').classList.add('hidden');
    document.getElementById('user-profile').classList.remove('hidden');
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
    } else {
        UI.setPrayers(SAMPLE_PRAYERS);
        UI.view = 'notebook';
        UI.renderLoggedInView();
    }
};

// 인앱 브라우저 체크 실행
if (!Utils.checkExternalBrowser()) {
    UI.init();
}
