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
                .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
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
                prayerCount: 0, // 기도 횟수 초기화
                ...prayer
            };
            const docRef = await db.collection(this.collection).add(newPrayer);
            return { id: docRef.id, ...newPrayer };
        } catch (error) {
            console.error("데이터 저장 실패:", error);
            throw error;
        }
    }

    async incrementCount(id) {
        try {
            const docRef = db.collection(this.collection).doc(id);
            await db.runTransaction(async (transaction) => {
                const doc = await transaction.get(docRef);
                if (!doc.exists) throw "Document does not exist!";
                const newCount = (doc.data().prayerCount || 0) + 1;
                transaction.update(docRef, { prayerCount: newCount });
                return newCount;
            });
        } catch (error) {
            console.error("기도 횟수 업데이트 실패:", error);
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
}

const store = new PrayerStore();
let currentUser = null;

// UI 관리자
const UI = {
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
            const isMobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
            googleProvider.setCustomParameters({ prompt: 'select_account' });
            
            try {
                if (isMobile) {
                    await auth.signInWithRedirect(googleProvider);
                } else {
                    await auth.signInWithPopup(googleProvider);
                }
            } catch (error) {
                console.error("Login error:", error);
                if (error.code === 'auth/popup-blocked') {
                    auth.signInWithRedirect(googleProvider);
                } else if (error.code !== 'auth/cancelled-popup-request') {
                    alert("로그인 중 오류가 발생했습니다: " + error.message);
                }
            }
        });

        if (logoutBtn) {
            logoutBtn.onclick = () => auth.signOut();
        }

        // 인증 상태 변경 감지
        auth.onAuthStateChanged(user => {
            if (user) {
                currentUser = user;
                loginBtn.classList.add('hidden');
                document.getElementById('user-profile').classList.remove('hidden');
                document.getElementById('user-photo').src = user.photoURL;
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

    // 공유된 기도 제목 렌더링
    async renderSharedPrayer(id) {
        this.main.innerHTML = '<div style="padding: 4rem; text-align: center; color: var(--text-muted);">기도 제목을 불러오는 중...</div>';
        
        try {
            const doc = await db.collection('prayers').doc(id).get();
            if (!doc.exists || doc.data().isPublic !== 'public') {
                this.main.innerHTML = `
                    <div class="shared-error" style="text-align:center; padding: 4rem 2rem;">
                        <h2>찾을 수 없는 기도 제목입니다.</h2>
                        <p>비공개 상태이거나 삭제된 기도 제목일 수 있습니다.</p>
                        <button class="nav-btn primary" onclick="location.href='/'" style="margin-top: 1.5rem;">메인으로 가기</button>
                    </div>
                `;
                return;
            }

            const p = { id: doc.id, ...doc.data() };
            let typeText = p.type === 'urgent' ? '간절한 기도' : '올해의 기도';
            let targetDate = p.type === 'urgent' ? p.deadline : `${p.year}년`;

            this.main.innerHTML = `
                <div class="shared-view-container" style="max-width: 600px; margin: 2rem auto; padding: 1rem;">
                    <div class="shared-card" style="background: white; border: 1px solid var(--border); border-radius: 16px; padding: 2rem; box-shadow: var(--shadow-sm);">
                        <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 1.5rem;">
                            <span class="badge ${p.type}" style="font-size: 0.7rem; letter-spacing: 0.1em; padding: 0.4rem 0.8rem;">SHARED ${typeText.toUpperCase()}</span>
                            <span style="font-size: 0.8rem; color: var(--text-muted);">${new Date(p.createdAt).toLocaleDateString()}</span>
                        </div>
                        
                        <h2 style="font-size: 1.8rem; margin-bottom: 1.5rem; line-height: 1.4; font-weight: 700;">
                            "${p.title}"
                        </h2>

                        <div style="background: var(--bg-soft); padding: 1.2rem; border-radius: 12px; margin-bottom: 2rem; border: 1px solid var(--border);">
                            <p style="margin: 0; font-size: 0.95rem; color: var(--text-main);">
                                <strong style="color: var(--primary);">${targetDate}</strong> 까지 
                                <strong style="color: var(--primary);">${p.cycle}</strong> 기도하고 있습니다.
                            </p>
                        </div>

                        ${p.answered ? `
                            <div class="p-answer-box" style="margin-top: 0; margin-bottom: 2rem; border-left: 4px solid var(--success);">
                                <span style="font-weight: 800; font-size: var(--fs-sm); display: block; margin-bottom: 0.5rem; color: var(--success);">>>> ANSWER RECEIVED</span>
                                ${p.answerContent}
                            </div>
                        ` : ''}

                        <hr style="border: 0; border-top: 1px solid var(--border); margin: 2rem 0;">

                        <div class="cta-section" style="text-align: center;">
                            <p style="margin-bottom: 1.5rem; color: var(--text-muted); font-size: 0.9rem;">이 기도를 함께 응원해 주세요!<br>당신도 기도의 능력을 경험할 수 있습니다.</p>
                            <div style="display: flex; flex-direction: column; gap: 0.8rem;">
                                <button class="nav-btn primary" onclick="location.href='/'" style="width: 100%; height: 50px; font-weight: 700;">나도 기도 등록하기</button>
                                <button class="nav-btn" onclick="location.href='/'" style="width: 100%; border: 1px solid var(--border);">PRAYER WEB 알아보기</button>
                            </div>
                        </div>
                    </div>
                </div>
            `;

        } catch (error) {
            console.error("공유 데이터 로드 실패:", error);
            this.main.innerHTML = '<div style="padding: 4rem; text-align: center;">데이터를 불러오는 중 오류가 발생했습니다.</div>';
        }
    },

    async renderHome() {
        const template = document.getElementById('home-view');
        if (!template) return;
        this.main.innerHTML = '';
        this.main.appendChild(template.content.cloneNode(true));

        const btnAdd = document.getElementById('btn-add-prayer');
        if (btnAdd) {
            btnAdd.onclick = () => {
                if (!currentUser) return alert('로그인이 필요한 기능입니다.');
                this.openInlineForm('urgent'); // Default to urgent
            };
        }

        if (currentUser) {
            const listSection = document.getElementById('home-list-section');
            const listContainer = document.getElementById('home-prayer-list');
            
            if (listSection && listContainer) {
                listSection.classList.remove('hidden');
                listContainer.innerHTML = '<div style="padding: 2rem; text-align: center; color: var(--text-muted);">기도 목록을 불러오는 중...</div>';

                const prayers = await store.getAll(currentUser.uid);
                
                if (prayers.length === 0) {
                    listContainer.innerHTML = '<p style="padding: 2rem; border: 1px dashed var(--border); text-align:center; color: var(--text-muted); border-radius: 12px;">아직 등록된 기도 제목이 없습니다.</p>';
                } else {
                    listContainer.innerHTML = prayers.map(p => this.createPrayerItemTemplate(p)).join('');
                    
                    listContainer.querySelectorAll('.btn-edit').forEach(btn => {
                        btn.onclick = () => this.openEditModal(btn.dataset.id);
                    });
                    listContainer.querySelectorAll('.btn-answer').forEach(btn => {
                        btn.onclick = () => this.openAnswerModal(btn.dataset.id);
                    });
                    listContainer.querySelectorAll('.btn-share').forEach(btn => {
                        btn.onclick = () => this.sharePrayer(btn.dataset.id);
                    });
                    listContainer.querySelectorAll('.btn-prayed').forEach(btn => {
                        btn.onclick = async () => {
                            const id = btn.dataset.id;
                            const countEl = document.getElementById(`count-${id}`);
                            
                            // 낙관적 업데이트 (UI 먼저 업데이트)
                            let currentCount = parseInt(countEl.innerText);
                            countEl.innerText = currentCount + 1;
                            
                            try {
                                await store.incrementCount(id);
                            } catch (err) {
                                // 실패 시 복구
                                countEl.innerText = currentCount;
                                alert("기도 횟수 업데이트에 실패했습니다.");
                            }
                        };
                    });
                }
            }
        }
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
            
            container.innerHTML = `
                <h3>
                    <span>${titleText}</span>
                    <div class="header-actions">
                        <button type="button" class="header-action-btn" id="save-inline">${isEdit ? '수정완료' : '저장하기'}</button>
                        ${isEdit ? `<button type="button" class="header-action-btn" id="delete-inline" style="background: var(--urgent);">삭제</button>` : ''}
                        <button type="button" class="header-action-btn cancel" id="close-inline">취소</button>
                    </div>
                </h3>
                
                <div class="type-toggle-group">
                    <button type="button" class="type-toggle-btn ${type === 'urgent' ? 'active urgent' : ''}" data-type="urgent">집중 기도</button>
                    <button type="button" class="type-toggle-btn ${type === 'annual' ? 'active annual' : ''}" data-type="annual">올해의 기도</button>
                </div>

                <form id="inline-prayer-form">
                    <input type="hidden" name="type" value="${type}">
                    <div class="input-group full-row">
                        <label>기도 내용</label>
                        <textarea name="title" rows="2" placeholder="기도하고 싶은 내용을 적어주세요" required>${isEdit ? editData.title : ''}</textarea>
                    </div>
                    <div class="form-row-three">
                        ${!isUrgent ? `
                            <div class="input-group">
                                <label>목표 연도</label>
                                <input type="number" name="year" value="${isEdit ? (editData.year || new Date().getFullYear()) : new Date().getFullYear()}" required>
                            </div>
                        ` : `
                            <div class="input-group">
                                <label>목표 날짜</label>
                                <input type="date" name="deadline" value="${isEdit ? (editData.deadline || new Date().toISOString().split('T')[0]) : new Date().toISOString().split('T')[0]}" required>
                            </div>
                        `}
                        <div class="input-group">
                            <label>기도 주기</label>
                            <input type="text" name="cycle" placeholder="예: 매일 저녁 9시" value="${isEdit ? editData.cycle : ''}" required>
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
                    if (confirm('정말 삭제하시겠습니까?')) {
                        await store.delete(editData.id);
                        container.classList.add('hidden');
                        this.renderHome();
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
                    this.renderHome();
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
        let typeBadge = '';
        let targetDateText = '';
        const count = p.prayerCount || 0;
        
        if (p.type === 'urgent') {
            typeBadge = `<span class="badge urgent">FOCUSED</span>`;
            targetDateText = p.deadline;
        } else {
            typeBadge = `<span class="badge annual">YEARLY</span>`;
            targetDateText = `${p.year}년`;
        }

        const statusBadge = p.answered ? `<span class="badge success">ANSWERED</span>` : '';
        const answeredPrefix = p.answered ? `<span style="color: var(--success); font-weight: 800; margin-right: 0.4rem;">[기도응답]</span>` : '';
        const visibility = p.isPublic === 'public' ? '공개' : '비공개';

        return `
            <div class="prayer-item" id="prayer-${p.id}">
                <div class="p-main-content">
                    <div class="p-title-row" style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 0.5rem;">
                        <h3 class="p-title" style="margin: 0; display: flex; align-items: center;">
                            ${answeredPrefix}
                            ${p.title}
                        </h3>
                        <div style="display: flex; gap: 0.3rem;">
                            ${typeBadge}
                            ${statusBadge}
                        </div>
                    </div>
                    
                    <div class="p-meta-line" style="display: flex; align-items: center; justify-content: space-between; color: var(--text-muted); font-size: var(--fs-sm);">
                        <div class="p-meta-text">
                            <span style="font-weight: 500;">${targetDateText}</span> 까지 
                            <span style="font-weight: 500;">${p.cycle}</span> 기도합니다.
                            <span style="margin-left: 0.8rem; opacity: 0.7;">● ${visibility}</span>
                        </div>
                    </div>

                    <div class="p-action-row" style="display: flex; justify-content: space-between; align-items: center; margin-top: 1rem; padding-top: 0.8rem; border-top: 1px dashed var(--border);">
                        <div class="prayer-counter" style="display: flex; align-items: center; gap: 0.5rem;">
                            <button class="btn-prayed" data-id="${p.id}" style="background: var(--primary); color: white; border: none; padding: 0.4rem 0.8rem; border-radius: 8px; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 0.3rem;">
                                <span>🙏 기도하기</span>
                            </button>
                            <span class="count-text" style="font-size: var(--fs-sm); font-weight: 600; color: var(--text-main);">
                                누적 <span class="count-num" id="count-${p.id}">${count}</span>회
                            </span>
                        </div>
                        <div class="p-meta-actions" style="display: flex; gap: 0.8rem;">
                            ${p.isPublic === 'public' ? `<button class="txt-action-btn btn-share" data-id="${p.id}" style="color: var(--primary);">공유</button>` : ''}
                            <button class="txt-action-btn btn-edit" data-id="${p.id}">수정</button>
                            <button class="txt-action-btn btn-answer" data-id="${p.id}">${p.answered ? '응답기록' : '응답'}</button>
                        </div>
                    </div>

                    ${p.answerContent ? `
                        <div class="p-answer-box">
                            <span style="font-weight: 800; font-size: var(--fs-sm); display: block; margin-bottom: 0.3rem; letter-spacing: 0.05em;">>>> RESPONSE RECEIVED (${p.answerDate})</span>
                            ${p.answerContent}
                        </div>
                    ` : ''}
                </div>
            </div>
        `;
    },

    async openEditModal(id) {
        const prayers = await store.getAll(currentUser.uid);
        const p = prayers.find(item => item.id === id);
        this.openInlineForm(p.type, p);
    },

    async openAnswerModal(id) {
        const prayers = await store.getAll(currentUser.uid);
        const p = prayers.find(item => item.id === id);
        this.showModal('기도 응답 기록', `
            <form id="answer-form">
                <div class="input-group">
                    <label>응답 내용</label>
                    <textarea name="answerContent" rows="4" placeholder="하나님이 어떻게 응답하셨나요?" required>${p.answerContent || ''}</textarea>
                </div>
                <div class="input-group">
                    <label>응답 날짜</label>
                    <input type="date" name="answerDate" value="${p.answerDate || new Date().toISOString().split('T')[0]}" required>
                </div>
                <button type="submit" class="submit-btn">응답 저장하기</button>
            </form>
        `);

        document.getElementById('answer-form').onsubmit = async (e) => {
            e.preventDefault();
            await store.update(id, { 
                answered: true, 
                answerContent: e.target.answerContent.value, 
                answerDate: e.target.answerDate.value 
            });
            this.closeModal();
            this.renderHome();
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
