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
                createdAt: new Date().toISOString(),
                answered: false,
                answerContent: '',
                answerDate: '',
                prayerCount: 0,
                prayerDates: [],
                lastPrayedDate: '',
                togetherCount: 0,
                ...prayer
            };
            const docRef = await db.collection(this.collection).add(newPrayer);
            return { id: docRef.id, ...newPrayer };
        } catch (error) {
            console.error("데이터 저장 실패:", error);
            throw error;
        }
    }

    // 하루 한 번 출석체크: lastPrayedDate가 오늘이 아닐 때만 카운트 + 날짜 기록
    async markPrayedToday(id) {
        const todayStr = getTodayStr();
        const docRef = db.collection(this.collection).doc(id);
        let result = null;

        try {
            await db.runTransaction(async (transaction) => {
                const doc = await transaction.get(docRef);
                if (!doc.exists) throw new Error('Document does not exist!');

                const data = doc.data() || {};
                const currentCount = data.prayerCount || 0;
                const existingDates = Array.isArray(data.prayerDates)
                    ? data.prayerDates.filter(d => isDateStr(d))
                    : [];

                if (data.lastPrayedDate === todayStr) {
                    result = { already: true, prayerCount: currentCount, prayerDates: existingDates };
                    return;
                }

                let dates = existingDates.filter(d => d !== todayStr);
                dates.push(todayStr);
                dates.sort();
                // 최근 365일만 유지
                if (dates.length > 365) dates = dates.slice(dates.length - 365);

                const newCount = currentCount + 1;
                transaction.update(docRef, {
                    prayerCount: newCount,
                    lastPrayedDate: todayStr,
                    prayerDates: dates
                });
                result = { already: false, prayerCount: newCount, prayerDates: dates };
            });
            return result;
        } catch (error) {
            console.error("오늘 기도 기록 실패:", error);
            throw error;
        }
    }

    async update(id, updatedFields) {
        try {
            await db.collection(this.collection).doc(id).update(updatedFields);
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

    // 함께 기도 카운트 +1 (공유 페이지)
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

// UI 관리자
const UI = {
    filter: 'all',
    prayers: [],
    todayStr: getTodayStr(),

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

        // 상단바의 컴팩트 '+ 새 기도' 버튼
        if (addBtn) {
            addBtn.addEventListener('click', (e) => {
                e.preventDefault();
                this.openNewPrayer();
            });
        }

        // 인증 상태 변경 감지
        auth.onAuthStateChanged(user => {
            if (user) {
                currentUser = user;
                loginBtn.classList.add('hidden');
                document.getElementById('user-profile').classList.remove('hidden');
                document.getElementById('user-photo').src = user.photoURL || '';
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
        document.getElementById('go-home').onclick = () => {
            const url = new URL(window.location);
            url.searchParams.delete('share');
            window.history.pushState({}, '', url);
            this.renderHome();
        };
        window.onclick = (e) => { if (e.target === this.modal) this.closeModal(); };
    },

    // 초기 뷰 결정 (공유 링크인지 일반 접속인지)
    async handleInitialView() {
        const urlParams = new URLSearchParams(window.location.search);
        const shareId = urlParams.get('share');
        
        if (shareId) {
            await this.renderSharedPrayer(shareId);
        } else {
            this.renderHome();
        }
    },

    async openNewPrayer() {
        if (!currentUser) return alert('로그인이 필요한 기능입니다.');

        const url = new URL(window.location);
        const onSharePage = url.searchParams.has('share');
        if (onSharePage) {
            url.searchParams.delete('share');
            window.history.pushState({}, '', url);
            await this.renderHome();
        }
        if (!document.getElementById('inline-form-container')) {
            await this.renderHome();
        }
        this.openInlineForm('urgent');
    },

    // 공유된 기도 제목 렌더링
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
            const typeText = p.type === 'urgent' ? '수시 기도' : '올해의 기도';
            const targetDate = p.type === 'urgent' ? (p.deadline || '') : `${p.year || ''}년`;
            const togetherCount = p.togetherCount || 0;
            const alreadyPrayed = localStorage.getItem(`prayed_shared_${p.id}`) === '1';
            const createdText = p.createdAt ? new Date(p.createdAt).toLocaleDateString() : '';

            this.main.innerHTML = `
                <div class="shared-view-container">
                    <div class="shared-card">
                        <div class="shared-top">
                            <span class="badge ${p.type === 'urgent' ? 'urgent' : 'annual'}">SHARED ${typeText}</span>
                            <span class="shared-date">${escapeHtml(createdText)}</span>
                        </div>

                        <h2 class="shared-title">"${escapeHtml(p.title)}"</h2>

                        <div class="shared-info">
                            <p>
                                <strong>${escapeHtml(targetDate)}</strong> 까지
                                <strong>${escapeHtml(p.cycle || '')}</strong> 기도하고 있습니다.
                            </p>
                        </div>

                        ${p.answered ? `
                            <div class="p-answer-box shared-answer">
                                <span class="answer-label">>>> ANSWER RECEIVED${p.answerDate ? ` (${escapeHtml(p.answerDate)})` : ''}</span>
                                <span class="answer-text">${escapeHtml(p.answerContent || '')}</span>
                            </div>
                        ` : ''}

                        <div class="shared-together">
                            <div class="together-count">🤝 함께 기도 <strong id="shared-together-count">${togetherCount}</strong>명</div>
                            <button type="button" id="btn-together" class="together-btn ${alreadyPrayed ? 'done' : ''}" ${alreadyPrayed ? 'disabled' : ''}>
                                ${alreadyPrayed ? '✅ 함께 기도했어요' : '🙏 함께 기도했어요'}
                            </button>
                            <p id="together-msg" class="together-msg hidden"></p>
                        </div>

                        <hr class="shared-divider">

                        <div class="shared-cta">
                            <p>이 기도를 함께 응원해 주세요!<br>당신도 기도의 능력을 경험할 수 있습니다.</p>
                            <div class="shared-cta-buttons">
                                <button class="nav-btn primary" onclick="location.href='/'" style="width: 100%; height: 50px; font-weight: 700;">나도 기도 등록하기</button>
                                <button class="nav-btn outline" onclick="location.href='/'" style="width: 100%; border: 1px solid var(--border);">PRAYER WEB 알아보기</button>
                            </div>
                        </div>
                    </div>
                </div>
            `;

            const togetherBtn = document.getElementById('btn-together');
            const msgEl = document.getElementById('together-msg');
            const countEl = document.getElementById('shared-together-count');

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
                        }
                        togetherBtn.classList.add('done');
                        togetherBtn.innerText = '✅ 함께 기도했어요';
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

        } catch (error) {
            console.error("공유 데이터 로드 실패:", error);
            this.main.innerHTML = '<div class="loading-box">데이터를 불러오는 중 오류가 발생했습니다.</div>';
        }
    },

    async renderHome() {
        const template = document.getElementById('home-view');
        if (!template) return;

        this.todayStr = getTodayStr();
        this.main.innerHTML = '';
        this.main.appendChild(template.content.cloneNode(true));

        const listContainer = document.getElementById('home-prayer-list');
        const summaryBar = document.getElementById('prayer-summary');
        const tabs = document.getElementById('filter-tabs');
        const introSection = document.getElementById('intro-section');
        const consoleHeader = this.main.querySelector('.console-header');
        const listSection = document.getElementById('home-list-section');

        if (tabs) {
            tabs.querySelectorAll('.filter-tab').forEach(btn => {
                btn.onclick = () => this.setFilter(btn.dataset.filter);
            });
        }

        // 로그인 전(로그아웃): 인트로를 첫 화면으로 보여 주고, 중복되는 상단 말씀 배너와 목록 영역은 숨깁니다.
        if (introSection) {
            introSection.classList.toggle('hidden', !!currentUser);
        }
        if (consoleHeader) consoleHeader.classList.toggle('hidden', !currentUser);

        if (!currentUser) {
            if (listSection) listSection.classList.add('hidden');
            this.prayers = [];
            if (summaryBar) summaryBar.classList.add('hidden');
            if (tabs) tabs.classList.add('hidden');

            const introLoginBtn = document.getElementById('intro-login-btn');
            if (introLoginBtn) {
                introLoginBtn.addEventListener('click', (e) => {
                    e.preventDefault();
                    const navLoginBtn = document.getElementById('btn-login');
                    if (navLoginBtn) navLoginBtn.click();
                });
            }
            return;
        }

        if (listContainer) {
            listContainer.innerHTML = '<div class="empty-state">기도 목록을 불러오는 중...</div>';
        }

        const prayers = await store.getAll(currentUser.uid);
        this.prayers = prayers;

        if (summaryBar) summaryBar.classList.remove('hidden');
        if (tabs) tabs.classList.remove('hidden');

        this.applyTabState();
        this.refreshHomeList();
    },

    setFilter(filter) {
        this.filter = filter;
        this.applyTabState();
        this.refreshHomeList();
    },

    applyTabState() {
        document.querySelectorAll('.filter-tab').forEach(tab => {
            tab.classList.toggle('active', tab.dataset.filter === this.filter);
        });
    },

    refreshSummary() {
        const active = this.prayers.filter(p => p.answered !== true);
        const doneToday = active.filter(p => p.lastPrayedDate === this.todayStr).length;
        const streak = getStreak(this.prayers);
        const answeredCount = this.prayers.filter(p => p.answered === true).length;

        const todayEl = document.getElementById('summary-today');
        const streakEl = document.getElementById('summary-streak');
        const answeredEl = document.getElementById('summary-answered');

        if (todayEl) todayEl.innerText = `오늘 기도 ${doneToday} / ${active.length}`;
        if (streakEl) streakEl.innerText = `🔥 ${streak}일 연속`;
        if (answeredEl) answeredEl.innerText = `응답 ${answeredCount}건`;
    },

    getFilteredPrayers() {
        let filtered;
        switch (this.filter) {
            case 'annual':
                filtered = this.prayers.filter(p => p.type === 'annual');
                break;
            case 'urgent':
                filtered = this.prayers.filter(p => p.type === 'urgent');
                break;
            case 'answered':
                filtered = this.prayers.filter(p => p.answered === true);
                break;
            case 'all':
            default:
                filtered = this.prayers.slice();
                break;
        }

        // 진행 중 기도를 위로, 응답 완료 기도는 아래로
        return filtered.sort((a, b) => {
            const aAns = a.answered === true ? 1 : 0;
            const bAns = b.answered === true ? 1 : 0;
            if (aAns !== bAns) return aAns - bAns;
            return new Date(b.createdAt || 0) - new Date(a.createdAt || 0);
        });
    },

    refreshHomeList() {
        this.refreshSummary();
        const listContainer = document.getElementById('home-prayer-list');
        if (!listContainer) return;

        if (!this.prayers.length) {
            listContainer.innerHTML = '<div class="empty-state">아직 등록된 기도 제목이 없습니다.<br>위쪽 <strong>+ 새 기도</strong> 버튼으로 첫 기도 제목을 남겨 보세요.</div>';
            return;
        }

        const filtered = this.getFilteredPrayers();
        if (!filtered.length) {
            const emptyMsg = {
                annual: '올해의 기도가 아직 없습니다.',
                urgent: '수시 기도가 아직 없습니다.',
                answered: '응답·간증으로 기록된 기도가 아직 없습니다.'
            }[this.filter] || '표시할 기도 제목이 없습니다.';
            listContainer.innerHTML = `<div class="empty-state">${emptyMsg}</div>`;
            return;
        }

        listContainer.innerHTML = filtered.map(p => this.createPrayerItemTemplate(p)).join('');

        listContainer.querySelectorAll('.btn-edit').forEach(btn => {
            btn.onclick = () => this.openEditModal(btn.dataset.id);
        });
        listContainer.querySelectorAll('.btn-answer').forEach(btn => {
            btn.onclick = () => this.openAnswerModal(btn.dataset.id);
        });
        listContainer.querySelectorAll('.btn-share').forEach(btn => {
            btn.onclick = () => this.sharePrayer(btn.dataset.id);
        });
        listContainer.querySelectorAll('.btn-delete').forEach(btn => {
            btn.onclick = async () => {
                if (!confirm('이 기도 제목을 삭제할까요?')) return;
                btn.disabled = true;
                try {
                    await store.delete(btn.dataset.id);
                    await this.renderHome();
                } catch (err) {
                    console.error('기도 삭제 실패:', err);
                    btn.disabled = false;
                    alert('기도 제목 삭제에 실패했습니다. 잠시 후 다시 시도해 주세요.');
                }
            };
        });
        listContainer.querySelectorAll('.btn-prayed').forEach(btn => {
            btn.onclick = async () => {
                const id = btn.dataset.id;
                if (btn.disabled || btn.dataset.done === '1') return;

                btn.disabled = true;
                try {
                    const res = await store.markPrayedToday(id);
                    const target = this.prayers.find(item => item.id === id);
                    if (target && res) {
                        target.prayerCount = res.prayerCount;
                        target.lastPrayedDate = this.todayStr;
                        target.prayerDates = res.prayerDates || target.prayerDates || [];
                    }
                    this.refreshHomeList();
                } catch (err) {
                    console.error('오늘 기도 저장 실패:', err);
                    btn.disabled = false;
                    alert('오늘 기도 기록 저장에 실패했습니다. 잠시 후 다시 시도해 주세요.');
                }
            };
        });
    },

    async sharePrayer(id) {
        const shareUrl = `${window.location.origin}${window.location.pathname}?share=${id}`;
        try {
            await navigator.clipboard.writeText(shareUrl);
            alert("공유 링크가 클립보드에 복사되었습니다. 이 링크를 전달하여 기도를 부탁해 보세요!");
        } catch (err) {
            console.error("Link copy failed:", err);
            prompt("공유 링크를 복사해 주세요:", shareUrl);
        }
    },

    openInlineForm(initialType, editData = null) {
        const container = document.getElementById('inline-form-container');
        if (!container) return;

        const isEdit = !!editData;
        let currentType = editData ? editData.type : initialType;

        const renderFormContent = (type) => {
            const isUrgent = type === 'urgent';
            let titleText = isEdit ? '기도 제목 수정하기' : '새로운 기도 제목 등록하기';
            const defaultDate = getTodayStr();
            const yearValue = isEdit ? (editData.year || new Date().getFullYear()) : new Date().getFullYear();
            const deadlineValue = isEdit ? (editData.deadline || defaultDate) : defaultDate;

            container.innerHTML = `
                <h3>
                    <span>${titleText}</span>
                    <div class="header-actions">
                        <button type="button" class="header-action-btn" id="save-inline">${isEdit ? '수정완료' : '저장하기'}</button>
                        ${isEdit ? `<button type="button" class="header-action-btn danger" id="delete-inline">삭제</button>` : ''}
                        <button type="button" class="header-action-btn cancel" id="close-inline">취소</button>
                    </div>
                </h3>

                <div class="type-toggle-group">
                    <button type="button" class="type-toggle-btn ${type === 'urgent' ? 'active urgent' : ''}" data-type="urgent">수시 기도</button>
                    <button type="button" class="type-toggle-btn ${type === 'annual' ? 'active annual' : ''}" data-type="annual">올해의 기도</button>
                </div>

                <form id="inline-prayer-form">
                    <input type="hidden" name="type" value="${type}">
                    <div class="input-group full-row">
                        <label>기도 내용</label>
                        <textarea name="title" rows="2" placeholder="기도하고 싶은 내용을 적어주세요" required>${isEdit ? escapeHtml(editData.title) : ''}</textarea>
                    </div>
                    <div class="form-row-three">
                        ${!isUrgent ? `
                            <div class="input-group">
                                <label>목표 연도</label>
                                <input type="number" name="year" value="${escapeHtml(yearValue)}" required>
                            </div>
                        ` : `
                            <div class="input-group">
                                <label>목표 날짜</label>
                                <input type="date" name="deadline" value="${escapeHtml(deadlineValue)}" required>
                            </div>
                        `}
                        <div class="input-group">
                            <label>기도 주기</label>
                            <input type="text" name="cycle" placeholder="예: 매일 저녁 9시" value="${isEdit ? escapeHtml(editData.cycle || '') : ''}" required>
                        </div>
                        <div class="input-group">
                            <label>공개 여부</label>
                            <select name="isPublic">
                                <option value="private" ${isEdit && editData.isPublic === 'private' ? 'selected' : ''}>비공개</option>
                                <option value="public" ${isEdit && editData.isPublic === 'public' ? 'selected' : ''}>공개</option>
                            </select>
                        </div>
                    </div>
                </form>
            `;

            // 타입 토글 이벤트
            container.querySelectorAll('.type-toggle-btn').forEach(btn => {
                btn.onclick = () => {
                    const newType = btn.dataset.type;
                    if (newType !== type) {
                        const form = document.getElementById('inline-prayer-form');
                        const currentFormData = Object.fromEntries(new FormData(form).entries());
                        const mergedData = editData ? { ...editData, ...currentFormData } : currentFormData;
                        mergedData.type = newType;
                        this.openInlineForm(newType, mergedData);
                    }
                };
            });

            document.getElementById('close-inline').onclick = () => {
                container.classList.add('hidden');
            };

            if (isEdit) {
                document.getElementById('delete-inline').onclick = async () => {
                    if (confirm('이 기도 제목을 삭제할까요?')) {
                        try {
                            await store.delete(editData.id);
                            container.classList.add('hidden');
                            await this.renderHome();
                        } catch (err) {
                            console.error('기도 삭제 실패:', err);
                            alert('기도 제목 삭제에 실패했습니다.');
                        }
                    }
                };
            }

            const form = document.getElementById('inline-prayer-form');
            document.getElementById('save-inline').onclick = () => {
                form.requestSubmit();
            };

            form.onsubmit = async (e) => {
                e.preventDefault();
                const formData = new FormData(e.target);
                const prayerData = Object.fromEntries(formData.entries());

                try {
                    if (isEdit && editData.id) {
                        await store.update(editData.id, prayerData);
                    } else {
                        await store.save(prayerData, currentUser.uid);
                    }
                    container.classList.add('hidden');
                    await this.renderHome();
                } catch (err) {
                    alert("저장 중 오류가 발생했습니다.");
                }
            };
        };

        renderFormContent(currentType);
        container.classList.remove('hidden');
        if (!isEdit) container.scrollIntoView({ behavior: 'smooth', block: 'center' });
    },

    openFormModal(type) {
        // 기존 모달 폼은 필요시 수정/응답용으로 유지하되, 등록은 openInlineForm을 사용합니다.
    },

    createPrayerItemTemplate(p) {
        const todayStr = this.todayStr;
        const count = p.prayerCount || 0;
        const isAnswered = p.answered === true;
        const isDoneToday = p.lastPrayedDate === todayStr;
        const togetherCount = p.togetherCount || 0;
        const visibility = p.isPublic === 'public' ? '공개' : '비공개';

        let typeBadge = '';
        let targetDateText = '';
        if (p.type === 'urgent') {
            typeBadge = `<span class="badge urgent">수시 기도</span>`;
            targetDateText = p.deadline || '';
        } else {
            typeBadge = `<span class="badge annual">올해의 기도</span>`;
            targetDateText = `${p.year || ''}년`;
        }

        const statusBadge = isAnswered ? `<span class="badge success">ANSWERED</span>` : '';

        return `
            <div class="prayer-item ${isAnswered ? 'answered' : ''}" id="prayer-${p.id}">
                <div class="p-main-content">
                    <div class="p-title-row">
                        <h3 class="p-title">
                            ${isAnswered ? '<span class="answered-mark">[응답]</span>' : ''}${escapeHtml(p.title)}
                        </h3>
                        <div class="p-badges">
                            ${typeBadge}
                            ${statusBadge}
                        </div>
                    </div>

                    <div class="p-meta-line">
                        <div class="p-meta-text">
                            <span><strong>${escapeHtml(targetDateText)}</strong> 까지</span>
                            <span> · ${escapeHtml(p.cycle || '')}</span>
                            <span class="visibility-tag">· ${visibility}</span>
                        </div>
                        ${togetherCount > 0 ? `<span class="together-badge">🤝 함께 기도 ${togetherCount}명</span>` : ''}
                    </div>

                    <div class="p-action-row">
                        <div class="prayer-counter">
                            <button type="button" class="btn-prayed ${isDoneToday ? 'done' : ''}" data-id="${p.id}" data-done="${isDoneToday ? '1' : '0'}" ${isDoneToday ? 'disabled' : ''}>
                                ${isDoneToday ? '✅ 오늘 기도함' : '🙏 기도하기'}
                            </button>
                            <span class="count-text">
                                누적 <span class="count-num" id="count-${p.id}">${count}</span>회
                            </span>
                        </div>
                        <div class="p-meta-actions">
                            ${p.isPublic === 'public' ? `<button type="button" class="txt-action-btn btn-share" data-id="${p.id}">공유</button>` : ''}
                            <button type="button" class="txt-action-btn btn-edit" data-id="${p.id}">수정</button>
                            <button type="button" class="txt-action-btn btn-answer" data-id="${p.id}">${isAnswered ? '응답·간증' : '응답'}</button>
                            <button type="button" class="txt-action-btn btn-delete" data-id="${p.id}">삭제</button>
                        </div>
                    </div>

                    ${(p.answerContent || p.answerDate) ? `
                        <div class="p-answer-box">
                            <span class="answer-label">>>> RESPONSE RECEIVED${p.answerDate ? ` (${escapeHtml(p.answerDate)})` : ''}</span>
                            <span class="answer-text">${escapeHtml(p.answerContent || '')}</span>
                        </div>
                    ` : ''}
                </div>
            </div>
        `;
    },

    async openEditModal(id) {
        const p = this.prayers.find(item => item.id === id)
            || (await store.getAll(currentUser.uid)).find(item => item.id === id);
        if (!p) return alert('기도 제목을 찾을 수 없습니다.');
        this.openInlineForm(p.type, p);
    },

    async openAnswerModal(id) {
        const p = this.prayers.find(item => item.id === id)
            || (await store.getAll(currentUser.uid)).find(item => item.id === id);
        if (!p) return alert('기도 제목을 찾을 수 없습니다.');

        this.showModal('기도 응답 및 간증 기록', `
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
            </form>
        `);

        const form = document.getElementById('answer-form');
        form.onsubmit = async (e) => {
            e.preventDefault();
            const content = e.target.answerContent.value.trim();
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
                    answerDate: e.target.answerDate.value
                });
                this.closeModal();
                await this.renderHome();
            } catch (err) {
                console.error('응답 저장 실패:', err);
                if (submitBtn) submitBtn.disabled = false;
                alert('응답 저장에 실패했습니다. 잠시 후 다시 시도해 주세요.');
            }
        };
    },

    showModal(title, content) {
        document.getElementById('modal-title').innerText = title;
        document.getElementById('modal-body').innerHTML = content;
        this.modal.classList.remove('hidden');
    },

    closeModal() {
        this.modal.classList.add('hidden');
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

// 인앱 브라우저 체크 실행
if (!Utils.checkExternalBrowser()) {
    UI.init();
}
