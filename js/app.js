/**
 * Van Linh auto — Web iPhone PWA Main Controller
 * 100% Client-Side Video/Audio/AI + Free Cloudflare Pages Functions for Auth/TTS/Proxy
 */

import { API_BASE } from './api-config.js';
import { parseSrt, formatSrt, compactCues } from './srt.js';
import { parseApiKeys, translateWithGroq, translateWithGemini, generateViralMeta } from './ai-engine.js';
import { extractAudio16kWav, decodeMediaAudio, synthesizeSingleTts, synthesizeAllCues, mixMasterAudio } from './audio-engine.js';
import { createFrameDrawer, exportVideoMp4, isIosDevice } from './video-exporter.js';

const $ = (id) => document.getElementById(id);

const STORAGE_KEYS = {
  cfg: 'vl_ios_cfg_v1',
  token: 'vl_ios_auth_token',
  device: 'vl_ios_device_hash',
  theme: 'vl_ios_theme',
  iosDismiss: 'vl_ios_install_dismissed',
};

const VOICE_CATALOG = [
  { id: 'vi-VN-HoaiMyNeural', label: '⭐ Hoài My (Edge-TTS — Mặc định)', desc: 'Giọng nữ miền Bắc rõ chữ, tự nhiên, miễn phí 100%', sample: 'Xin chào, đây là giọng đọc Hoài My chuẩn tự nhiên dành cho video trên iPhone.' },
  { id: 'vi-VN-NamMinhNeural', label: '🎙️ Nam Minh (Edge-TTS)', desc: 'Giọng nam miền Bắc trầm rõ, miễn phí 100%', sample: 'Xin chào, đây là giọng đọc Nam Minh miền Bắc chuẩn review phim.' },
  { id: 'google-vi', label: '🌐 Google Tiếng Việt (Dự phòng nhanh)', desc: 'Ổn định cực cao, tốc độ tạo siêu nhanh', sample: 'Xin chào, đây là giọng đọc tiếng Việt ổn định nhanh gọn.' },
  { id: 'gemini:Zephyr', label: '✨ Gemini AI: Nữ Sáng Trong (Zephyr)', desc: 'Cần Gemini Key miễn phí — Sáng trong, cuốn hút', sample: 'Xin chào, tôi là giọng nữ sáng trong Zephyr chuẩn Hà Nội.' },
  { id: 'gemini:Autonoe', label: '✨ Gemini AI: Nữ MC Review (Autonoe)', desc: 'Cần Gemini Key — Chuẩn MC & review phim', sample: 'Cùng khám phá bí mật đằng sau cảnh phim đỉnh cao này ngay nhé.' },
  { id: 'gemini:Leda', label: '✨ Gemini AI: Nữ Trẻ Trung (Leda)', desc: 'Cần Gemini Key — Tươi sáng, năng lượng TikTok', sample: 'Ôi trời ơi, cảnh này đỉnh thật sự luôn mọi người ạ!' },
  { id: 'gemini:Kore', label: '✨ Gemini AI: Nữ Sắc Sảo (Kore)', desc: 'Cần Gemini Key — Dứt khoát, mạnh mẽ', sample: 'Sự thật đằng sau câu chuyện này chắc chắn sẽ khiến bạn bất ngờ.' },
  { id: 'gemini:Aoede', label: '✨ Gemini AI: Nữ Mềm Mại (Aoede)', desc: 'Cần Gemini Key — Mượt mà, dễ nghe', sample: 'Câu chuyện bắt đầu vào một buổi chiều mưa thật yên bình.' },
  { id: 'gemini:Puck', label: '🐻 Gemini AI: Nam Gấu Hài Hước (Puck)', desc: 'Cần Gemini Key — Hóm hỉnh cực hợp clip hài', sample: 'Ơ kìa anh bạn, tưởng thế nào hóa ra tự vả vào mặt luôn à!' },
  { id: 'gemini:Fenrir', label: '🎬 Gemini AI: Nam Review Phim (Fenrir)', desc: 'Cần Gemini Key — Nội lực, nhịp nhanh', sample: 'Chỉ trong ba giây, anh ta đã xoay chuyển toàn bộ cục diện trận đấu!' },
  { id: 'gemini:Charon', label: '🎙️ Gemini AI: Nam Trầm Ấm (Charon)', desc: 'Cần Gemini Key — Trầm ấm, uy lực thuyết minh', sample: 'Trong lịch sử nhân loại, có những bước ngoặt làm thay đổi cả thời đại.' },
];

const state = {
  // Video loaded state
  videoFile: null,
  videoObjectUrl: '',
  videoDuration: 0,
  videoWidth: 0,
  videoHeight: 0,
  origAudioBuffer: null,
  wavBlob16k: null,
  bgmBufferCache: new Map(),
  customBgmFile: null,
  customBgmUrl: '',

  // Translation & export cache
  lastCues: [],
  lastSrt: '',
  lastResultBlob: null,
  lastResultUrl: '',
  lastResultExt: 'mp4',
  abortCtrl: null,
  busy: false,

  // Auth state
  auth: { configured: true, loggedIn: false, user: null, paymentInfo: null },
  ownerData: null,
  selectedVipPkg: { days: 30, amt: 99000 },
  activeVipOrder: null,
  vipOrderTimer: null,
  vipReceiptDataUrl: '',
  ownerReceiptOrderCode: '',

  // Settings (persisted)
  cfg: {
    groqApiKey: '',
    geminiApiKey: '',
    styles: ['modern'],
    glossary: '',
    zoom: 1.0,
    canvas916: false,
    hookEnabled: false,
    hookText: '',
    hookStyle: 'yellow',
    hookPos: 'top',
    preferVision: false,
    dubEnabled: true,
    dubVoice: 'vi-VN-HoaiMyNeural',
    dubSpeed: 1.1,
    subEnabled: true,
    subColor: '#ffffff',
    subFont: 'Be Vietnam Pro ExtraBold',
    subSize: 32,
    subMarginV: 16,
    subMaxLines: 2,
    autoCompact: true,
    subBg: false,
    blurEnabled: true,
    blurMode: 'blur',
    blurStrength: 16,
    blurRect: { x: 0.08, y: 0.74, w: 0.84, h: 0.13 },
    mirror: false,
    origVol: 0,
    bgmPath: 'none',
    bgmVol: 15,
    wmEnabled: false,
    wmText: '',
    wmSize: 24,
    wmOpacity: 42,
    quality: 'auto',
    exportEngine: 'auto',
  },
};

let previewDrawer = null;
let toastTimer = null;

function showToast(msg, kind = '') {
  const el = $('toast');
  el.textContent = msg;
  el.className = `toast show ${kind}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = 'toast'; }, 3200);
}

function getOrCreateDeviceHash() {
  let h = localStorage.getItem(STORAGE_KEYS.device);
  if (!h || h.length < 16) {
    const arr = new Uint8Array(16);
    crypto.getRandomValues(arr);
    h = 'iosweb_' + Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
    localStorage.setItem(STORAGE_KEYS.device, h);
  }
  return h;
}

function getAuthToken() {
  return localStorage.getItem(STORAGE_KEYS.token) || '';
}

function saveAuthToken(t) {
  if (t) localStorage.setItem(STORAGE_KEYS.token, t);
  else localStorage.removeItem(STORAGE_KEYS.token);
}

function loadSavedConfig() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.cfg);
    if (raw) {
      const parsed = JSON.parse(raw);
      Object.assign(state.cfg, parsed);
      if (parsed.blurRect) state.cfg.blurRect = { ...state.cfg.blurRect, ...parsed.blurRect };
    }
  } catch {}
}

function saveConfig() {
  try {
    localStorage.setItem(STORAGE_KEYS.cfg, JSON.stringify(state.cfg));
  } catch {}
  renderQuickSummary();
}

function openModal(id) {
  $(id)?.classList.add('open');
}
function closeModal(id) {
  $(id)?.classList.remove('open');
}

// ===== THEME & PWA INSTALL =====
function applyTheme(theme) {
  const dark = theme === 'dark';
  document.body.classList.toggle('theme-dark', dark);
  document.body.classList.toggle('theme-liquid', !dark);
  $('btnToggleTheme').textContent = dark ? '🌙' : '☀️';
  const mt = document.getElementById('metaThemeColor');
  if (mt) mt.setAttribute('content', dark ? '#070b16' : '#eef4fc');
  localStorage.setItem(STORAGE_KEYS.theme, dark ? 'dark' : 'liquid');
}

function setupPwa() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
  const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  if (isIosDevice() && !isStandalone && !localStorage.getItem(STORAGE_KEYS.iosDismiss)) {
    $('iosInstallBanner').style.display = 'block';
  }
  $('btnDismissIosBanner').onclick = () => {
    $('iosInstallBanner').style.display = 'none';
    localStorage.setItem(STORAGE_KEYS.iosDismiss, '1');
  };
}

// ===== AUTH & VIP (SHARED SUPABASE VIA CLOUDFLARE PAGES FUNCTION) =====
async function authApi(action, payload = {}) {
  const r = await fetch(`${API_BASE}/auth/${action}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      token: getAuthToken(),
      deviceHash: getOrCreateDeviceHash(),
      ...payload,
    }),
  });
  const data = await r.json().catch(() => ({ ok: false, error: `HTTP ${r.status}` }));
  if (!r.ok && data.ok !== false) data.ok = false;
  return data;
}

function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtVnd(n) {
  return `${Number(n || 0).toLocaleString('vi-VN')}đ`;
}

function stopWebOrderPolling() {
  if (state.vipOrderTimer) { clearInterval(state.vipOrderTimer); state.vipOrderTimer = null; }
}

function startWebOrderPolling() {
  stopWebOrderPolling();
  if (!state.activeVipOrder || state.activeVipOrder.status === 'paid') return;
  state.vipOrderTimer = setInterval(async () => {
    const modal = $('authModal');
    if (!modal || !modal.classList.contains('open') || !state.activeVipOrder) { stopWebOrderPolling(); return; }
    try {
      const r = await authApi('check-order', { orderCode: state.activeVipOrder.orderCode, markReported: false });
      if (r.order) state.activeVipOrder = r.order;
      if (r.paid) {
        stopWebOrderPolling();
        await refreshAuthStatus();
        showToast(`🎉 Thanh toán thành công! Đã kích hoạt +${state.activeVipOrder.days} ngày VIP!`, 'ok');
      }
    } catch {}
  }, 5000);
}

function resetWebReceiptPicker() {
  state.vipReceiptDataUrl = '';
  if ($('inpWebVipReceipt')) $('inpWebVipReceipt').value = '';
  if ($('lblWebReceiptStatus')) {
    $('lblWebReceiptStatus').textContent = 'Chưa chọn ảnh (bắt buộc)';
    $('lblWebReceiptStatus').style.color = 'var(--muted)';
  }
  if ($('webReceiptPreviewWrap')) $('webReceiptPreviewWrap').style.display = 'none';
}

function compressWebReceiptFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Không đọc được ảnh biên lai.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('File không phải ảnh hợp lệ.'));
      img.onload = () => {
        const maxDim = 760;
        let w = img.naturalWidth || img.width || 720;
        let h = img.naturalHeight || img.height || 1280;
        if (Math.max(w, h) > maxDim) {
          const r = maxDim / Math.max(w, h);
          w = Math.max(120, Math.round(w * r));
          h = Math.max(120, Math.round(h * r));
        }
        const cv = document.createElement('canvas');
        cv.width = w;
        cv.height = h;
        const ctx = cv.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        let q = 0.72;
        let out = cv.toDataURL('image/jpeg', q);
        while (out.length > 220000 && q > 0.35) {
          q -= 0.1;
          out = cv.toDataURL('image/jpeg', q);
        }
        resolve(out);
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

async function createOrRefreshWebOrder(days) {
  resetWebReceiptPicker();
  const stBar = $('webOrderStatusBar');
  if (!state.auth.loggedIn || state.auth.user?.role === 'owner') {
    updatePaymentQrUi();
    return;
  }
  if (stBar) { stBar.style.display = 'block'; stBar.textContent = '⏳ Đang tạo mã nội dung CK riêng biệt...'; }
  try {
    const r = await authApi('create-order', { days });
    if (r.ok && r.order) {
      state.activeVipOrder = r.order;
      if (r.paymentInfo) state.auth.paymentInfo = r.paymentInfo;
      updatePaymentQrUi();
      startWebOrderPolling();
      return;
    }
  } catch {}
  updatePaymentQrUi();
}

function updatePaymentQrUi() {
  const pay = state.auth.paymentInfo || {
    bankId: 'TCB',
    accountNo: '19077338959013',
    accountName: 'PHAM VAN LINH',
    zaloContact: '0366926840',
    note: 'Chuyển khoản đúng nội dung đơn để tự kích VIP sau 5 giây!',
  };
  const order = state.activeVipOrder;
  const pkg = state.selectedVipPkg || { days: 30, amt: 99000 };
  const uname = state.auth.user?.username || 'VIP';
  const addInfo = order?.orderCode || `VIP ${pkg.days}N ${uname}`;
  const amt = order?.amountVnd || pkg.amt;
  const bankId = encodeURIComponent(pay.bankId || 'TCB');
  const accNo = encodeURIComponent(pay.accountNo || '19077338959013');
  const accName = encodeURIComponent(pay.accountName || 'PHAM VAN LINH');
  const qrUrl = `https://img.vietqr.io/image/${bankId}-${accNo}-compact2.png?amount=${amt}&addInfo=${encodeURIComponent(addInfo)}&accountName=${accName}`;

  const stBar = $('webOrderStatusBar');
  if (stBar) {
    if (order) {
      stBar.style.display = 'block';
      if (order.status === 'paid') stBar.innerHTML = `<strong style="color:#10b981;">🎉 Đơn ${escapeHtml(order.orderCode)} đã kích hoạt VIP!</strong>`;
      else if (order.status === 'reported') stBar.innerHTML = `<strong style="color:#f59e0b;">⏳ Đã báo chuyển khoản (${escapeHtml(order.orderCode)}) — đang xác nhận...</strong>`;
      else stBar.innerHTML = `⚡ Mã đơn: <strong>${escapeHtml(order.orderCode)}</strong> · <strong>${fmtVnd(amt)}</strong> (tự mở VIP sau 5 giây khi tiền vào)`;
    } else {
      stBar.style.display = 'none';
    }
  }

  const qrImg = $('vietQrImg');
  if (qrImg) qrImg.src = qrUrl;
  const meta = $('paymentBankMeta');
  if (meta) {
    meta.innerHTML =
      `🏦 <strong>${escapeHtml(pay.bankId || 'TCB')}</strong> · STK: <strong>${escapeHtml(pay.accountNo || '19077338959013')}</strong> (${escapeHtml(pay.accountName || 'PHAM VAN LINH')})<br />` +
      `💰 Số tiền: <strong style="color:#fbbf24;">${fmtVnd(amt)}</strong> · Nội dung: <strong style="color:#10b981;">${escapeHtml(addInfo)}</strong><br />` +
      `${escapeHtml(pay.note || 'Chuyển khoản xong hệ thống tự mở VIP hoặc bấm Đã chuyển khoản!')}`;
  }
  const zaloBtn = $('btnZaloAdmin');
  if (zaloBtn && pay.zaloContact) {
    const cleanPhone = String(pay.zaloContact).replace(/\D+/g, '');
    zaloBtn.href = cleanPhone ? `https://zalo.me/${cleanPhone}` : 'https://zalo.me/0366926840';
  }
}

function updateAuthUi() {
  const btn = $('btnOpenAuth');
  const banner = $('authBanner');
  const bText = $('authBannerText');
  const bAct = $('btnBannerAction');
  const u = state.auth.user;

  if (!state.auth.configured) {
    btn.textContent = '👤 Chưa cấu hình';
    banner.style.display = 'block';
    bText.innerHTML = '⚙️ Server chưa gắn biến <code>SUPABASE_URL</code> / <code>SUPABASE_ANON_KEY</code>.';
    bAct.style.display = 'none';
    return;
  }

  bAct.style.display = 'inline-flex';
  if (state.auth.loggedIn && u) {
    const isOwner = u.role === 'owner';
    const isVip = Boolean(u.isVip || isOwner || u.role === 'vip');
    btn.className = `key-pill ${isVip ? 'vip' : 'ok'}`;
    btn.textContent = isOwner ? `👑 ${u.username}` : (isVip ? `💎 ${u.username}` : `👤 ${u.username}`);

    $('authLoggedOutBox').style.display = 'none';
    $('authLoggedInBox').style.display = 'block';
    $('ownerQuickBox').style.display = isOwner ? 'block' : 'none';
    $('customerVipBoxes').style.display = isOwner ? 'none' : 'block';

    const vipText = isOwner
      ? '👑 Chủ sở hữu (Toàn quyền · Không giới hạn)'
      : (isVip
        ? `💎 VIP đến ${u.vipUntilText || u.vipUntil || 'đang kích hoạt'}`
        : `🆓 Tài khoản Free — còn ${u.freeRemaining ?? '?'} lượt hôm nay (≤60s/video)`);

    $('accountInfoCard').innerHTML =
      `<div style="font-weight:800; font-size:15px; margin-bottom:4px;">${isOwner ? '👑' : '👤'} ${escapeHtml(u.username)}</div>` +
      `<div style="font-size:12.5px; color:var(--muted);">${escapeHtml(vipText)}</div>`;

    if (!isOwner) {
      if (!state.activeVipOrder) createOrRefreshWebOrder(state.selectedVipPkg.days);
      else updatePaymentQrUi();
    }

    if (!isVip) {
      banner.style.display = 'block';
      bText.innerHTML = `<strong>🆓 Free:</strong> còn <strong>${u.freeRemaining ?? 2}</strong> lượt/ngày (≤60s). Nhập Key VIP để mở không giới hạn!`;
      bAct.textContent = '💎 Nhập Key';
      bAct.onclick = () => openModal('authModal');
    } else {
      banner.style.display = 'none';
    }
  } else {
    btn.className = 'key-pill';
    btn.textContent = '👤 Đăng nhập';
    $('authLoggedOutBox').style.display = 'block';
    $('authLoggedInBox').style.display = 'none';
    banner.style.display = 'block';
    bText.innerHTML = '🔐 <strong>Đăng nhập tài khoản Van Linh auto</strong> để nhận 2 lượt Free/ngày hoặc dùng VIP.';
    bAct.textContent = 'Đăng nhập';
    bAct.onclick = () => openModal('authModal');
  }
}

async function refreshAuthStatus() {
  try {
    const res = await authApi('status');
    state.auth = {
      configured: res.configured !== false,
      loggedIn: Boolean(res.loggedIn),
      user: res.user || null,
      paymentInfo: res.paymentInfo || state.auth.paymentInfo || null,
    };
    if (!state.auth.loggedIn && getAuthToken()) saveAuthToken('');
  } catch {
    state.auth = { configured: false, loggedIn: false, user: null, paymentInfo: null };
  }
  updateAuthUi();
}

// ===== OWNER ADMIN PANEL (WEB) =====
function fmtOwnerDate(iso) {
  if (!iso) return '—';
  try {
    const d = new Date(iso);
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(d.getHours())}:${pad(d.getMinutes())} · ${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
  } catch { return String(iso); }
}

async function copyTextSafe(txt, msg = 'Đã sao chép!') {
  try {
    await navigator.clipboard.writeText(txt);
    showToast(`📋 ${msg}`, 'ok');
  } catch {
    const ta = document.createElement('textarea');
    ta.value = txt; document.body.appendChild(ta); ta.select();
    document.execCommand('copy'); ta.remove();
    showToast(`📋 ${msg}`, 'ok');
  }
}

function renderOwnerUsers() {
  const listEl = $('ownerUsersList');
  if (!listEl || !state.ownerData) return;
  const q = ($('inpOwnerSearch')?.value || '').trim().toLowerCase();
  const users = (state.ownerData.users || []).filter((u) => {
    if (!q) return true;
    return String(u.username || '').toLowerCase().includes(q) || String(u.email || '').toLowerCase().includes(q);
  });

  if (!users.length) {
    listEl.innerHTML = '<div style="text-align:center; padding:18px; color:var(--muted);">Không tìm thấy tài khoản nào.</div>';
    return;
  }

  listEl.innerHTML = users.map((u) => {
    const isOwner = u.role === 'owner';
    const badge = isOwner
      ? '👑 Owner'
      : (u.is_frozen ? '❄️ VIP Bảo lưu' : (u.role === 'vip' ? (u.vip_source === 'event' ? '🎁 VIP Event' : '💎 VIP Mua') : '🆓 Free'));
    const sub = isOwner
      ? 'Chủ sở hữu'
      : `${u.email || ''} · Tạo: ${fmtOwnerDate(u.created_at)}`;
    const actions = isOwner ? '' : `
      <div class="row" style="gap:5px; margin-top:6px;">
        <button type="button" class="btn btn-sm btn-accent" data-uact="grant_vip" data-uid="${u.id}">+30d VIP</button>
        <button type="button" class="btn btn-sm" data-uact="reset_device" data-uid="${u.id}">🔓 Đổi máy</button>
        ${u.role === 'vip' ? `<button type="button" class="btn btn-sm btn-danger" data-uact="revoke_vip" data-uid="${u.id}">Gỡ VIP</button>` : ''}
        <button type="button" class="btn btn-sm ${u.is_banned ? 'btn-success' : 'btn-danger'}" data-uact="${u.is_banned ? 'unban' : 'ban'}" data-uid="${u.id}">${u.is_banned ? 'Mở khóa' : 'Khóa'}</button>
      </div>
    `;
    return `
      <div class="soft-group" style="padding:9px 10px; margin-bottom:7px;">
        <div class="row" style="justify-content:space-between; flex-wrap:nowrap;">
          <strong style="font-size:13px;">${escapeHtml(u.username)} ${u.is_banned ? '🚫' : ''}</strong>
          <span class="sum-pill" style="font-size:11px;">${badge}</span>
        </div>
        <div style="font-size:11px; color:var(--muted); margin-top:2px;">${escapeHtml(sub)}</div>
        ${actions}
      </div>
    `;
  }).join('');

  listEl.querySelectorAll('[data-uact]').forEach((btn) => {
    btn.onclick = async () => {
      const uid = btn.dataset.uid;
      const act = btn.dataset.uact;
      btn.disabled = true;
      try {
        const r = await authApi('owner-update-user', { userId: uid, action: act, days: act === 'grant_vip' ? 30 : 0 });
        if (!r.ok) throw new Error(r.error || 'Thao tác thất bại');
        showToast('✅ Đã cập nhật tài khoản!', 'ok');
        await loadOwnerDashboard();
      } catch (e) { showToast(e.message, 'err'); btn.disabled = false; }
    };
  });
}

function renderOwnerCodes() {
  const listEl = $('ownerCodesList');
  if (!listEl || !state.ownerData) return;
  const codes = state.ownerData.codes || [];
  if (!codes.length) {
    listEl.innerHTML = '<div style="text-align:center; padding:18px; color:var(--muted);">Chưa có mã VIP nào.</div>';
    return;
  }
  listEl.innerHTML = codes.slice(0, 60).map((c) => {
    const used = Boolean(c.redeemed_by || c.is_revoked);
    const tag = c.is_revoked ? '🚫 Đã hủy' : (c.is_public ? `📢 Chung (${c.redeem_count || 0} lượt)` : (c.redeemed_by ? '✅ Đã dùng' : (c.key_type === 'event' ? '🎁 Event' : '💳 Chưa dùng')));
    return `
      <div class="soft-group" style="padding:8px 10px; margin-bottom:6px;">
        <div class="row" style="justify-content:space-between; flex-wrap:nowrap;">
          <code style="font-weight:800; font-size:13px;">${escapeHtml(c.code)}</code>
          <span class="sum-pill" style="font-size:10.5px;">${tag} · ${c.days}d</span>
        </div>
        <div class="row" style="justify-content:space-between; margin-top:5px;">
          <span style="font-size:11px; color:var(--muted);">${escapeHtml(c.note || fmtOwnerDate(c.created_at))}</span>
          <div class="row" style="gap:5px;">
            <button type="button" class="btn btn-sm" data-copycode="${escapeHtml(c.code)}">📋</button>
            ${!c.is_revoked && (!used || c.is_public) ? `<button type="button" class="btn btn-sm btn-danger" data-revokecode="${escapeHtml(c.code)}">Thu hồi</button>` : ''}
          </div>
        </div>
      </div>
    `;
  }).join('');

  listEl.querySelectorAll('[data-copycode]').forEach((b) => {
    b.onclick = () => copyTextSafe(b.dataset.copycode, `Đã copy mã ${b.dataset.copycode}`);
  });
  listEl.querySelectorAll('[data-revokecode]').forEach((b) => {
    b.onclick = async () => {
      b.disabled = true;
      try {
        const r = await authApi('owner-revoke-code', { code: b.dataset.revokecode });
        if (!r.ok) throw new Error(r.error || 'Không thu hồi được mã');
        showToast('🗑️ Đã thu hồi mã!', 'ok');
        await loadOwnerDashboard();
      } catch (e) { showToast(e.message, 'err'); b.disabled = false; }
    };
  });
}

function renderOwnerOrders() {
  const listEl = $('ownerOrdersList');
  const revEl = $('ownerRevBar');
  if (!listEl || !state.ownerData) return;
  const rev = state.ownerData.revenue || {};
  if (revEl) {
    revEl.innerHTML = `
      <div class="soft-group" style="text-align:center; padding:6px; margin:0;"><div style="font-size:13px; font-weight:800; color:#10b981;">${fmtVnd(rev.todayVnd || 0)}</div><div style="font-size:10px; color:var(--muted);">Hôm nay (${rev.paidToday || 0})</div></div>
      <div class="soft-group" style="text-align:center; padding:6px; margin:0;"><div style="font-size:13px; font-weight:800; color:#38bdf8;">${fmtVnd(rev.monthVnd || 0)}</div><div style="font-size:10px; color:var(--muted);">Tháng (${rev.paidMonth || 0})</div></div>
      <div class="soft-group" style="text-align:center; padding:6px; margin:0;"><div style="font-size:13px; font-weight:800; color:#f59e0b;">${fmtVnd(rev.totalVnd || 0)}</div><div style="font-size:10px; color:var(--muted);">Tổng (${rev.paidTotal || 0})</div></div>
    `;
  }
  const orders = state.ownerData.orders || [];
  if (!orders.length) {
    listEl.innerHTML = '<div style="text-align:center; padding:18px; color:var(--muted);">Chưa có đơn VietQR nào.</div>';
    return;
  }
  const viaMap = { auto_tcb: '🤖 TCB Auto', sepay: '⚡ SePay', owner_manual: '👑 Duyệt tay' };
  listEl.innerHTML = orders.slice(0, 60).map((o) => {
    const isPaid = o.status === 'paid';
    const isRep = o.status === 'reported';
    const isPend = o.status === 'pending' || isRep;
    const tag = isPaid ? `✅ ${viaMap[o.paid_via] || 'Đã TT'}` : (isRep ? '🔔 Báo đã CK' : (o.status === 'pending' ? '⏳ Chờ CK' : o.status));
    return `
      <div class="soft-group" style="padding:8px 10px; margin-bottom:6px; ${isRep ? 'border-color:rgba(245,158,11,0.65);' : ''}">
        <div class="row" style="justify-content:space-between; flex-wrap:nowrap;">
          <code style="font-weight:800; font-size:12.5px;">${escapeHtml(o.order_code)}</code>
          <span class="sum-pill" style="font-size:10.5px;">${tag}${o.has_receipt ? ' · 📸' : ''}</span>
        </div>
        <div style="font-size:11.5px; margin-top:3px;">👤 <strong>${escapeHtml(o.username)}</strong> · <strong style="color:#fbbf24;">${fmtVnd(o.amount_vnd)}</strong> (${o.days}d)</div>
        <div class="row" style="justify-content:space-between; margin-top:5px;">
          <span style="font-size:10.5px; color:var(--muted);">${fmtOwnerDate(o.reported_at || o.created_at)}</span>
          <div class="row" style="gap:5px;">
            ${o.has_receipt ? `<button type="button" class="btn btn-sm btn-primary" data-wreceipt="${escapeHtml(o.order_code)}">🖼️ Ảnh CK</button>` : ''}
            ${isPend ? `<button type="button" class="btn btn-sm btn-success" data-oact="approve" data-ocode="${escapeHtml(o.order_code)}">✅ Duyệt</button>
            <button type="button" class="btn btn-sm btn-danger" data-oact="cancel" data-ocode="${escapeHtml(o.order_code)}">✕</button>` : ''}
          </div>
        </div>
      </div>
    `;
  }).join('');

  listEl.querySelectorAll('[data-wreceipt]').forEach((b) => {
    b.onclick = async () => {
      b.disabled = true;
      try {
        const r = await authApi('owner-order-receipt', { orderCode: b.dataset.wreceipt });
        if (!r.ok || !r.receiptImage) throw new Error(r.error || 'Không có ảnh biên lai');
        state.ownerReceiptOrderCode = r.orderCode;
        if ($('webReceiptMeta')) {
          $('webReceiptMeta').innerHTML = `🧾 Mã đơn: <code>${escapeHtml(r.orderCode)}</code> · 👤 <strong>${escapeHtml(r.username)}</strong> · <strong style="color:#fbbf24;">${fmtVnd(r.amountVnd)}</strong> (${r.days} ngày)`;
        }
        if ($('imgWebOwnerReceipt')) $('imgWebOwnerReceipt').src = r.receiptImage;
        if ($('btnWebReceiptApprove')) $('btnWebReceiptApprove').style.display = r.status === 'paid' ? 'none' : 'inline-flex';
        openModal('webReceiptModal');
      } catch (e) { showToast(e.message, 'err'); }
      finally { b.disabled = false; }
    };
  });

  listEl.querySelectorAll('[data-oact]').forEach((b) => {
    b.onclick = async () => {
      b.disabled = true;
      try {
        const r = await authApi('owner-resolve-order', { orderCode: b.dataset.ocode, action: b.dataset.oact });
        if (!r.ok) throw new Error(r.error || 'Thao tác thất bại');
        showToast(r.message || '✅ Đã xử lý đơn!', 'ok');
        await loadOwnerDashboard();
      } catch (e) { showToast(e.message, 'err'); b.disabled = false; }
    };
  });
}

async function loadOwnerDashboard() {
  const statsEl = $('ownerStatsBar');
  if (statsEl) statsEl.innerHTML = '<div class="soft-group" style="grid-column:1/-1; text-align:center;">⏳ Đang tải dữ liệu Owner...</div>';
  try {
    const res = await authApi('owner-dashboard');
    if (!res.ok) throw new Error(res.error || 'Không tải được bảng Owner');
    state.ownerData = res;
    const st = res.stats || {};
    if (statsEl) {
      statsEl.innerHTML = `
        <div class="soft-group" style="text-align:center; padding:8px; margin:0;"><div style="font-size:16px; font-weight:800;">${st.totalUsers ?? 0}</div><div style="font-size:11px; color:var(--muted);">Tổng TK</div></div>
        <div class="soft-group" style="text-align:center; padding:8px; margin:0;"><div style="font-size:16px; font-weight:800; color:var(--accent);">${st.activeVips ?? 0}</div><div style="font-size:11px; color:var(--muted);">VIP (${st.paidVips ?? 0} mua)</div></div>
        <div class="soft-group" style="text-align:center; padding:8px; margin:0;"><div style="font-size:16px; font-weight:800; color:var(--success);">${st.exportsToday ?? 0}</div><div style="font-size:11px; color:var(--muted);">Xuất hôm nay</div></div>
      `;
    }
    const tabOrd = $('tabOwnerOrders');
    if (tabOrd) {
      const pend = Number(res.revenue?.pendingCount || st.pendingOrders || 0);
      tabOrd.textContent = pend > 0 ? `🧾 Đơn (${pend})` : '🧾 Đơn VIP';
    }
    const freezeBtn = $('btnOwnerToggleFreeze');
    if (freezeBtn) {
      const hasFrozen = (st.frozenVips || 0) > 0;
      freezeBtn.dataset.frozen = hasFrozen ? '1' : '0';
      freezeBtn.textContent = hasFrozen ? `🔥 Mở băng VIP (${st.frozenVips})` : '❄️ Đóng băng VIP Mua';
    }
    renderOwnerOrders();
    renderOwnerUsers();
    renderOwnerCodes();
  } catch (e) {
    showToast(e.message || 'Lỗi tải Owner Admin', 'err');
  }
}

function updateKeyPill() {
  const hasG = parseApiKeys(state.cfg.groqApiKey).length > 0;
  const hasGem = parseApiKeys(state.cfg.geminiApiKey).length > 0;
  const pill = $('btnOpenKey');
  if (hasG || hasGem) {
    pill.className = 'key-pill ok';
    pill.textContent = hasG ? '⚡ Key OK' : '🤖 Key OK';
  } else {
    pill.className = 'key-pill';
    pill.textContent = '🔑 Nhập Key';
  }
}

// ===== PREVIEW CANVAS & TOUCH-DRAG AUTO-BLUR =====
function syncBlurRectOverlay() {
  const rect = $('blurRect');
  if (!state.cfg.blurEnabled || !state.videoWidth) {
    rect.style.display = 'none';
    return;
  }
  rect.style.display = 'block';
  const r = state.cfg.blurRect;
  rect.style.left = `${(r.x * 100).toFixed(2)}%`;
  rect.style.top = `${(r.y * 100).toFixed(2)}%`;
  rect.style.width = `${(r.w * 100).toFixed(2)}%`;
  rect.style.height = `${(r.h * 100).toFixed(2)}%`;
}

function buildDrawOpts(previewSample = false) {
  const cues = state.lastCues.length
    ? state.lastCues
    : (previewSample ? [{ start: 0, end: 99999, text: 'Phụ đề tiếng Việt sẽ hiển thị sắc nét ở đây' }] : []);
  return {
    mirror: state.cfg.mirror,
    zoom: state.cfg.zoom || 1.0,
    canvas916: Boolean(state.cfg.canvas916),
    hookEnabled: Boolean(state.cfg.hookEnabled),
    hookText: String(state.cfg.hookText || '').trim(),
    hookStyle: state.cfg.hookStyle || 'yellow',
    hookPos: state.cfg.hookPos || 'top',
    blurEnabled: state.cfg.blurEnabled,
    blurMode: state.cfg.blurMode,
    blurStrength: state.cfg.blurStrength,
    blurRect: state.cfg.blurRect,
    subEnabled: state.cfg.subEnabled,
    subColor: state.cfg.subColor,
    subFont: state.cfg.subFont,
    subSize: state.cfg.subSize,
    subMarginV: state.cfg.subMarginV,
    subMaxLines: state.cfg.subMaxLines,
    subBg: state.cfg.subBg,
    wmEnabled: state.cfg.wmEnabled,
    wmText: state.cfg.wmText.trim(),
    wmSize: state.cfg.wmSize,
    wmOpacity: state.cfg.wmOpacity,
    cues,
  };
}

function renderPreviewCanvas() {
  const video = $('sourceVideo');
  const canvas = $('previewCanvas');
  if (!state.videoWidth || !video.readyState) return;

  const maxPreview = 640;
  let cw, ch;
  if (state.cfg.canvas916 && state.videoWidth / Math.max(1, state.videoHeight) > 0.66) {
    ch = maxPreview;
    cw = Math.round(ch * 9 / 16);
  } else {
    const scale = Math.min(1, maxPreview / Math.max(state.videoWidth, state.videoHeight));
    cw = Math.max(16, Math.round(state.videoWidth * scale));
    ch = Math.max(16, Math.round(state.videoHeight * scale));
  }
  if (canvas.width !== cw || canvas.height !== ch) {
    canvas.width = cw;
    canvas.height = ch;
    previewDrawer = createFrameDrawer(cw, ch);
  }
  const ctx = canvas.getContext('2d');
  const t = video.currentTime || 0;
  previewDrawer(ctx, video, t, buildDrawOpts(true));
  syncBlurRectOverlay();
}

function setupBlurDrag() {
  const rect = $('blurRect');
  const handle = $('blurHandle');
  const stageInner = $('stageInner');
  let mode = null;
  let startX = 0, startY = 0;
  let orig = null;

  const getPt = (e) => (e.touches && e.touches[0]) ? e.touches[0] : e;

  const startDrag = (m, e) => {
    e.preventDefault();
    e.stopPropagation();
    mode = m;
    const p = getPt(e);
    startX = p.clientX;
    startY = p.clientY;
    orig = { ...state.cfg.blurRect };
  };

  rect.addEventListener('mousedown', (e) => startDrag('move', e));
  rect.addEventListener('touchstart', (e) => startDrag('move', e), { passive: false });
  handle.addEventListener('mousedown', (e) => startDrag('resize', e));
  handle.addEventListener('touchstart', (e) => startDrag('resize', e), { passive: false });

  const onMove = (e) => {
    if (!mode || !orig) return;
    e.preventDefault();
    const p = getPt(e);
    const box = stageInner.getBoundingClientRect();
    if (!box.width || !box.height) return;
    const dx = (p.clientX - startX) / box.width;
    const dy = (p.clientY - startY) / box.height;

    if (mode === 'move') {
      state.cfg.blurRect.x = Math.max(0, Math.min(1 - orig.w, orig.x + dx));
      state.cfg.blurRect.y = Math.max(0, Math.min(1 - orig.h, orig.y + dy));
    } else {
      state.cfg.blurRect.w = Math.max(0.12, Math.min(1 - orig.x, orig.w + dx));
      state.cfg.blurRect.h = Math.max(0.05, Math.min(1 - orig.y, orig.h + dy));
    }
    renderPreviewCanvas();
  };

  const onEnd = () => {
    if (!mode) return;
    mode = null;
    orig = null;
    saveConfig();
  };

  window.addEventListener('mousemove', onMove);
  window.addEventListener('touchmove', onMove, { passive: false });
  window.addEventListener('mouseup', onEnd);
  window.addEventListener('touchend', onEnd);
}

// ===== LOAD VIDEO FILE =====
async function loadVideoFile(file, label = '') {
  if (!file) return;
  if (state.videoObjectUrl) URL.revokeObjectURL(state.videoObjectUrl);
  state.videoFile = file;
  state.videoObjectUrl = URL.createObjectURL(file);
  state.origAudioBuffer = null;
  state.wavBlob16k = null;
  state.lastCues = [];
  state.lastSrt = '';
  $('resultCard').style.display = 'none';
  $('errorCard').style.display = 'none';

  const video = $('sourceVideo');
  video.src = state.videoObjectUrl;
  video.load();

  await new Promise((resolve, reject) => {
    const ok = () => { video.removeEventListener('error', err); resolve(); };
    const err = () => { video.removeEventListener('loadedmetadata', ok); reject(new Error('Trình duyệt không đọc được định dạng video này. Hãy chọn file MP4/MOV từ Ảnh iPhone!')); };
    video.addEventListener('loadedmetadata', ok, { once: true });
    video.addEventListener('error', err, { once: true });
  });

  state.videoDuration = Number(video.duration) || 0;
  state.videoWidth = video.videoWidth || 720;
  state.videoHeight = video.videoHeight || 1280;

  $('stageEmpty').style.display = 'none';
  $('stageInner').style.display = 'inline-block';
  $('videoLoadedControls').style.display = 'block';

  const rng = $('rngFrameTime');
  rng.max = Math.max(1, state.videoDuration).toFixed(1);
  const initT = Math.min(1.5, state.videoDuration * 0.2);
  rng.value = initT.toFixed(1);
  $('lblFrameTime').textContent = `${initT.toFixed(1)}s`;

  video.currentTime = initT;
  video.addEventListener('seeked', () => renderPreviewCanvas(), { once: true });
  // Prime iOS Safari video decoder so first preview frame is never black
  video.muted = true;
  video.play().then(() => {
    video.pause();
    video.currentTime = initT;
    renderPreviewCanvas();
  }).catch(() => {});
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => renderPreviewCanvas()).catch(() => {});
  }

  // Duration & iPhone RAM guidance banner
  const notice = $('videoDurationNotice');
  const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
  const durStr = `${Math.floor(state.videoDuration / 60)}p${String(Math.round(state.videoDuration % 60)).padStart(2, '0')}s`;
  if (state.videoDuration > 185) {
    notice.style.display = 'block';
    notice.innerHTML =
      `⚠️ Video dài <strong>${durStr}</strong> (${sizeMb} MB). Trên iPhone Safari bản Web Free, khuyến nghị clip <strong>≤ 3 phút</strong> để tránh tràn RAM. Hệ thống đã tự chọn chế độ tiết kiệm RAM (720p/540p).`;
  } else {
    notice.style.display = 'block';
    notice.style.borderColor = 'rgba(16,185,129,0.45)';
    notice.style.background = 'rgba(16,185,129,0.1)';
    notice.innerHTML =
      `✅ Đã nạp <strong>${label || file.name || 'Video'}</strong> · ${state.videoWidth}×${state.videoHeight} · <strong>${durStr}</strong> (${sizeMb} MB) — Chuẩn mượt cho iPhone!`;
  }

  renderQuickSummary();
  showToast('✅ Đã nạp video thành công!', 'ok');
}

// ===== VOICE & BGM PREVIEWS =====
function getVoiceMeta(id) {
  return VOICE_CATALOG.find((v) => v.id === id) || VOICE_CATALOG[0];
}

function renderVoiceModal() {
  const wrap = $('voiceListContainer');
  wrap.innerHTML = '';
  for (const v of VOICE_CATALOG) {
    const row = document.createElement('div');
    row.className = `voice-item ${state.cfg.dubVoice === v.id ? 'active' : ''}`;
    row.innerHTML = `
      <div class="grow" style="cursor:pointer;">
        <div style="font-weight:800; font-size:13px;">${v.label}</div>
        <div style="font-size:11.5px; color:var(--muted);">${v.desc}</div>
      </div>
      <div class="row" style="gap:5px; flex-wrap:nowrap;">
        <button type="button" class="btn btn-sm btn-accent" data-play="${v.id}">▶️</button>
        <button type="button" class="btn btn-sm btn-primary" data-pick="${v.id}">Chọn</button>
      </div>
    `;
    row.querySelector('[data-pick]').onclick = () => {
      state.cfg.dubVoice = v.id;
      $('selDubVoice').value = v.id;
      $('lblSelectedVoice').textContent = v.label;
      saveConfig();
      closeModal('voiceModal');
      showToast(`Đã chọn giọng: ${v.label}`, 'ok');
    };
    row.querySelector('[data-play]').onclick = (e) => playVoiceSample(v.id, e.currentTarget);
    wrap.appendChild(row);
  }
}

async function playVoiceSample(voiceId, btnEl) {
  const v = getVoiceMeta(voiceId);
  if (voiceId.startsWith('gemini:') && !parseApiKeys(state.cfg.geminiApiKey).length) {
    showToast('Nhập Gemini API Key miễn phí ở nút 🔑 Key để nghe giọng Gemini AI!', 'err');
    openModal('keyModal');
    return;
  }
  const origTxt = btnEl?.textContent || '';
  if (btnEl) { btnEl.disabled = true; btnEl.textContent = '⏳'; }
  try {
    const { blob, provider } = await synthesizeSingleTts({
      text: v.sample,
      voice: voiceId,
      rate: state.cfg.dubSpeed,
      geminiKey: state.cfg.geminiApiKey,
    });
    const audio = $('previewTtsAudio');
    if (audio.dataset.url) URL.revokeObjectURL(audio.dataset.url);
    const url = URL.createObjectURL(blob);
    audio.dataset.url = url;
    audio.src = url;
    await audio.play();
    showToast(`🔊 Đang phát thử (${provider})`, 'ok');
  } catch (e) {
    showToast(e.message || 'Không phát thử được giọng', 'err');
  } finally {
    if (btnEl) { btnEl.disabled = false; btnEl.textContent = origTxt; }
  }
}

async function loadSelectedBgmBuffer() {
  const path = state.cfg.bgmPath;
  if (!path || path === 'none') return null;
  if (path === 'custom') {
    if (!state.customBgmFile) return null;
    return await decodeMediaAudio(state.customBgmFile);
  }
  if (state.bgmBufferCache.has(path)) return state.bgmBufferCache.get(path);
  const r = await fetch(path);
  if (!r.ok) return null;
  const blob = await r.blob();
  const decoded = await decodeMediaAudio(blob);
  if (decoded) state.bgmBufferCache.set(path, decoded);
  return decoded;
}

// ===== MAIN PIPELINE (TRANSLATE -> TTS -> MIX -> EXPORT MP4) =====
function setProgress(pct, msg) {
  $('progressCard').style.display = 'block';
  $('progressFill').style.width = `${Math.max(2, Math.min(100, pct))}%`;
  $('progressMsg').textContent = msg;
}

function showError(msg) {
  $('errorCard').style.display = 'block';
  $('errorText').textContent = msg;
}

async function runPipeline({ reuseSrt = false } = {}) {
  if (state.busy) return;
  if (!state.videoFile) {
    showToast('Vui lòng chọn video trước!', 'err');
    return;
  }

  // Unlock iOS Safari media playback & Web Audio inside the user tap gesture (before any await!)
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) {
      const unlockCtx = new AC();
      if (unlockCtx.state === 'suspended') unlockCtx.resume().catch(() => {});
      setTimeout(() => { try { unlockCtx.close(); } catch {} }, 300);
    }
    const sv = $('sourceVideo');
    if (sv && sv.readyState >= 1) {
      sv.muted = true;
      sv.play().then(() => sv.pause()).catch(() => {});
    }
  } catch {}

  const hasGroq = parseApiKeys(state.cfg.groqApiKey).length > 0;
  const hasGemini = parseApiKeys(state.cfg.geminiApiKey).length > 0;
  if (!reuseSrt && !hasGroq && !hasGemini) {
    showToast('Hãy nhập Groq Key hoặc Gemini Key miễn phí trước!', 'err');
    openModal('keyModal');
    return;
  }
  if (state.cfg.dubEnabled && state.cfg.dubVoice.startsWith('gemini:') && !hasGemini) {
    showToast('Bạn đang chọn giọng Gemini AI nhưng chưa nhập Gemini API Key!', 'err');
    openModal('keyModal');
    return;
  }

  // Quota check with shared Supabase backend (when configured)
  if (state.auth.configured) {
    if (!state.auth.loggedIn) {
      showToast('Vui lòng đăng nhập tài khoản (miễn phí 2 video/ngày) để xuất!', 'err');
      openModal('authModal');
      return;
    }
    const qAction = reuseSrt ? 'redo' : 'consume';
    const qRes = await authApi(qAction, { durationSec: state.videoDuration });
    if (!qRes.ok) {
      showError(qRes.error || 'Tài khoản đã hết lượt miễn phí hôm nay hoặc cần nâng cấp VIP.');
      if (qRes.code === 'AUTH_REQUIRED') openModal('authModal');
      return;
    }
    refreshAuthStatus();
  }

  state.busy = true;
  state.abortCtrl = new AbortController();
  const signal = state.abortCtrl.signal;

  $('btnGo').disabled = true;
  $('btnQuickRedo').disabled = true;
  $('btnReRenderSrt').disabled = true;
  $('errorCard').style.display = 'none';
  setProgress(5, '🔒 Đang khóa chống tắt màn hình & chuẩn bị dữ liệu...');

  try {
    // 1. Extract 16kHz audio + decode original audio once per video
    if (!state.wavBlob16k && !state.origAudioBuffer) {
      const { wavBlob, origBuffer } = await extractAudio16kWav(state.videoFile, setProgress);
      state.wavBlob16k = wavBlob;
      state.origAudioBuffer = origBuffer;
    }

    // 2. AI Translation (unless reusing edited SRT)
    let cues = state.lastCues;
    if (!reuseSrt || !cues.length) {
      if (!state.wavBlob16k) {
        throw new Error('Video không có âm thanh để AI nghe chép. Hãy chọn video có tiếng hoặc nhập sẵn phụ đề SRT!');
      }
      const useGeminiDirect = (!hasGroq) || (state.cfg.preferVision && hasGemini);
      const aiRes = useGeminiDirect
        ? await translateWithGemini({
            wavBlob: state.wavBlob16k,
            videoEl: $('sourceVideo'),
            durationSec: state.videoDuration,
            geminiApiKey: state.cfg.geminiApiKey,
            styles: state.cfg.styles,
            glossary: state.cfg.glossary || '',
            sourceLang: state.cfg.sourceLang || 'auto',
            preferVision: state.cfg.preferVision,
            onProgress: setProgress,
            signal,
          })
        : await translateWithGroq({
            wavBlob: state.wavBlob16k,
            durationSec: state.videoDuration,
            groqApiKey: state.cfg.groqApiKey,
            geminiApiKey: state.cfg.geminiApiKey,
            styles: state.cfg.styles,
            glossary: state.cfg.glossary || '',
            sourceLang: state.cfg.sourceLang || 'auto',
            onProgress: setProgress,
            signal,
          });

      cues = state.cfg.autoCompact
        ? compactCues(aiRes.cues, state.cfg.subMaxLines, state.videoHeight >= state.videoWidth)
        : aiRes.cues;
      state.lastCues = cues;
      state.lastSrt = formatSrt(cues);
      $('txtTranslatedSrt').value = state.lastSrt;
    }

    // 3. Synthesize Vietnamese TTS clips if Dubbing enabled
    let ttsClips = [];
    if (state.cfg.dubEnabled && cues.length) {
      setProgress(52, `🎙️ Đang tạo giọng lồng tiếng cho ${cues.length} câu...`);
      ttsClips = await synthesizeAllCues({
        cues,
        voice: state.cfg.dubVoice,
        speed: state.cfg.dubSpeed,
        geminiKey: state.cfg.geminiApiKey,
        onProgress: setProgress,
        signal,
      });
    }

    // 4. Load BGM & Mix Master Audio
    setProgress(70, '🎚️ Đang trộn giọng Việt + nhạc nền tự hạ tiếng...');
    const bgmBuffer = await loadSelectedBgmBuffer();
    const masterAudioBuffer = await mixMasterAudio({
      origBuffer: state.origAudioBuffer,
      ttsClips,
      bgmBuffer,
      durationSec: state.videoDuration,
      origVol: state.cfg.origVol / 100,
      bgmVol: state.cfg.bgmPath !== 'none' ? state.cfg.bgmVol / 100 : 0,
      dubEnabled: state.cfg.dubEnabled,
    });

    // 5. Export MP4 via WebCodecs -> Safari Hardware MP4 Fallback
    setProgress(73, '🎬 Đang xuất video MP4 trực tiếp trên máy...');
    const exportRes = await exportVideoMp4({
      videoEl: $('sourceVideo'),
      masterAudioBuffer,
      durationSec: state.videoDuration,
      quality: state.cfg.quality,
      enginePreference: state.cfg.exportEngine,
      drawOpts: buildDrawOpts(false),
      onProgress: setProgress,
      signal,
    });

    if (state.lastResultUrl) URL.revokeObjectURL(state.lastResultUrl);
    state.lastResultBlob = exportRes.blob;
    state.lastResultUrl = URL.createObjectURL(exportRes.blob);
    state.lastResultExt = exportRes.mimeType.includes('webm') ? 'webm' : 'mp4';

    const rv = $('resultVideo');
    rv.src = state.lastResultUrl;
    rv.load();

    const mb = (exportRes.blob.size / (1024 * 1024)).toFixed(2);
    $('resultMeta').textContent = `${mb} MB · ${exportRes.engineUsed}`;
    $('resultCard').style.display = 'block';
    setProgress(100, `✅ Hoàn tất! (${mb} MB — ${exportRes.engineUsed})`);
    showToast('🎉 Đã xuất video MP4 xong! Bấm "Lưu vào Ảnh iPhone" nhé!', 'ok');
    $('resultCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (err) {
    const msg = err?.message || String(err);
    if (msg.includes('Đã hủy')) {
      showToast('⏹️ Đã dừng tác vụ.', '');
    } else {
      showError(msg);
    }
  } finally {
    state.busy = false;
    state.abortCtrl = null;
    $('btnGo').disabled = false;
    $('btnQuickRedo').disabled = false;
    $('btnReRenderSrt').disabled = false;
  }
}

// ===== SAVE TO IPHONE PHOTOS (SHARE SHEET) & DOWNLOAD =====
async function shareToIosPhotos() {
  if (!state.lastResultBlob) return;
  const filename = `VanLinh_Auto_${Date.now()}.${state.lastResultExt}`;
  const file = new File([state.lastResultBlob], filename, { type: state.lastResultBlob.type || 'video/mp4' });

  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({
        files: [file],
        title: 'Van Linh auto — Video Vietsub',
      });
      showToast('✅ Đã mở bảng Chia sẻ — chọn "Lưu video" để lưu vào Ảnh!', 'ok');
      return;
    } catch (e) {
      if (e?.name === 'AbortError') return;
    }
  }
  downloadMp4File();
}

function downloadMp4File() {
  if (!state.lastResultUrl) return;
  const a = document.createElement('a');
  a.href = state.lastResultUrl;
  a.download = `VanLinh_Auto_${Date.now()}.${state.lastResultExt}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  showToast('⬇️ Đang tải file MP4 về Tệp (Files)!', 'ok');
}

// ===== QUICK SUMMARY BAR =====
function renderQuickSummary() {
  const bar = $('quickSummaryBar');
  const pills = [];
  pills.push(`💬 ${state.cfg.styles.join(' + ')}`);
  pills.push(state.cfg.dubEnabled ? `🔊 ${getVoiceMeta(state.cfg.dubVoice).label.split('(')[0].trim()} ${state.cfg.dubSpeed.toFixed(2)}x` : '🔇 Không lồng tiếng');
  pills.push(state.cfg.subEnabled ? `📝 Sub ${state.cfg.subSize}px` : '📝 Tắt sub');
  if (state.cfg.bgmPath !== 'none') pills.push(`🎵 BGM ${state.cfg.bgmVol}%`);
  if (state.cfg.blurEnabled) pills.push('🟨 Auto-Blur');
  if (state.cfg.wmEnabled && state.cfg.wmText.trim()) pills.push(`🏷️ ${state.cfg.wmText.trim()}`);
  pills.push(`📱 ${state.cfg.quality === 'auto' ? '720p' : state.cfg.quality}`);
  bar.innerHTML = pills.map((p) => `<span class="sum-pill">${p}</span>`).join('');
}

// ===== BIND ALL CONTROLS =====
function syncUiFromConfig() {
  const c = state.cfg;
  $('inpGroqKey').value = c.groqApiKey;
  $('inpGeminiKey').value = c.geminiApiKey;
  updateKeyPill();

  document.querySelectorAll('#styleGroup .chip-btn').forEach((btn) => {
    btn.classList.toggle('active', c.styles.includes(btn.dataset.style));
  });
  $('chkPreferVision').checked = c.preferVision;
  $('chkDub').checked = c.dubEnabled;
  $('dubOpts').style.display = c.dubEnabled ? 'block' : 'none';
  $('selDubVoice').value = c.dubVoice;
  $('lblSelectedVoice').textContent = getVoiceMeta(c.dubVoice).label;
  $('rngDubSpeed').value = c.dubSpeed;
  $('lblDubSpeed').textContent = `${Number(c.dubSpeed).toFixed(2)}x`;

  $('chkSubEnabled').checked = c.subEnabled;
  $('subOpts').style.display = c.subEnabled ? 'block' : 'none';
  $('selFont').value = c.subFont;
  $('rngSize').value = c.subSize;
  $('lblSize').textContent = c.subSize;
  $('rngMarginV').value = c.subMarginV;
  $('lblMarginV').textContent = `${c.subMarginV}%`;
  $('selMaxLines').value = String(c.subMaxLines);
  $('chkAutoCompact').checked = c.autoCompact;
  $('chkSubBg').checked = c.subBg;
  $('clrCustom').value = c.subColor;
  document.querySelectorAll('#colorSwatches .swatch').forEach((s) => {
    s.classList.toggle('active', s.dataset.color.toLowerCase() === c.subColor.toLowerCase());
  });

  $('chkBlur').checked = c.blurEnabled;
  $('blurOpts').style.display = c.blurEnabled ? 'block' : 'none';
  $('selBlurMode').value = c.blurMode;
  $('rngBlurStr').value = c.blurStrength;
  $('lblBlurStr').textContent = c.blurStrength;
  $('chkMirror').checked = c.mirror;

  $('rngOrigVol').value = c.origVol;
  $('lblOrigVol').textContent = c.origVol === 0 ? '0% (Tắt)' : `${c.origVol}%`;
  $('selBgm').value = c.bgmPath;
  $('bgmVolRow').style.display = c.bgmPath !== 'none' ? 'block' : 'none';
  $('customBgmRow').style.display = c.bgmPath === 'custom' ? 'block' : 'none';
  $('rngBgmVol').value = c.bgmVol;
  $('lblBgmVol').textContent = `${c.bgmVol}%`;

  $('chkWatermark').checked = c.wmEnabled;
  $('wmOpts').style.display = c.wmEnabled ? 'block' : 'none';
  $('inpWatermarkText').value = c.wmText;
  $('rngWmSize').value = c.wmSize;
  $('lblWmSize').textContent = c.wmSize;
  $('rngWmOpacity').value = c.wmOpacity;
  $('lblWmOpacity').textContent = `${c.wmOpacity}%`;

  $('selQuality').value = c.quality;
  $('selExportEngine').value = c.exportEngine;
  renderQuickSummary();
}

function bindEvents() {
  // Theme toggle
  $('btnToggleTheme').onclick = () => {
    applyTheme(document.body.classList.contains('theme-dark') ? 'liquid' : 'dark');
  };

  // Modal open/close
  $('btnOpenKey').onclick = () => openModal('keyModal');
  $('btnOpenAuth').onclick = () => openModal('authModal');
  $('btnOpenDownload').onclick = () => openModal('dlModal');
  $('btnPickVoice').onclick = () => { renderVoiceModal(); openModal('voiceModal'); };
  document.querySelectorAll('[data-close]').forEach((b) => {
    b.onclick = () => closeModal(b.dataset.close);
  });
  document.querySelectorAll('.modal-backdrop').forEach((bg) => {
    bg.addEventListener('click', (e) => { if (e.target === bg) bg.classList.remove('open'); });
  });

  // Main 3 tabs
  document.querySelectorAll('#mainTabs .main-tab').forEach((tab) => {
    tab.onclick = () => {
      document.querySelectorAll('#mainTabs .main-tab').forEach((t) => t.classList.remove('active'));
      document.querySelectorAll('.main-pane').forEach((p) => p.classList.remove('active'));
      tab.classList.add('active');
      $(tab.dataset.pane).classList.add('active');
    };
  });

  // Video file input
  $('inpVideoFile').onchange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      await loadVideoFile(file);
    } catch (err) {
      showError(err.message);
    }
    e.target.value = '';
  };

  // Frame scrubber
  $('rngFrameTime').oninput = (e) => {
    const t = Number(e.target.value) || 0;
    $('lblFrameTime').textContent = `${t.toFixed(1)}s`;
    const video = $('sourceVideo');
    if (video.readyState >= 1) {
      video.currentTime = t;
      video.addEventListener('seeked', () => renderPreviewCanvas(), { once: true });
    }
  };

  // Blur & Mirror controls
  $('chkBlur').onchange = (e) => {
    state.cfg.blurEnabled = e.target.checked;
    $('blurOpts').style.display = e.target.checked ? 'block' : 'none';
    saveConfig(); renderPreviewCanvas();
  };
  $('chkMirror').onchange = (e) => {
    state.cfg.mirror = e.target.checked;
    saveConfig(); renderPreviewCanvas();
  };
  $('selBlurMode').onchange = (e) => { state.cfg.blurMode = e.target.value; saveConfig(); renderPreviewCanvas(); };
  $('rngBlurStr').oninput = (e) => {
    state.cfg.blurStrength = Number(e.target.value);
    $('lblBlurStr').textContent = state.cfg.blurStrength;
    saveConfig(); renderPreviewCanvas();
  };
  $('btnAlignSubBlur').onclick = () => {
    const bottomPct = Math.round((1 - (state.cfg.blurRect.y + state.cfg.blurRect.h)) * 100);
    state.cfg.subMarginV = Math.max(3, Math.min(48, bottomPct));
    $('rngMarginV').value = state.cfg.subMarginV;
    $('lblMarginV').textContent = `${state.cfg.subMarginV}%`;
    saveConfig(); renderPreviewCanvas();
    showToast('🎯 Đã căn phụ đề khớp khung làm mờ!', 'ok');
  };

  // Styles (max 2)
  document.querySelectorAll('#styleGroup .chip-btn').forEach((btn) => {
    btn.onclick = () => {
      const s = btn.dataset.style;
      const cur = state.cfg.styles;
      if (cur.includes(s)) {
        if (cur.length > 1) state.cfg.styles = cur.filter((x) => x !== s);
      } else {
        state.cfg.styles = cur.length >= 2 ? [cur[1], s] : [...cur, s];
      }
      document.querySelectorAll('#styleGroup .chip-btn').forEach((b) => {
        b.classList.toggle('active', state.cfg.styles.includes(b.dataset.style));
      });
      saveConfig();
    };
  });

  $('chkPreferVision').onchange = (e) => { state.cfg.preferVision = e.target.checked; saveConfig(); };
  $('chkDub').onchange = (e) => {
    state.cfg.dubEnabled = e.target.checked;
    $('dubOpts').style.display = e.target.checked ? 'block' : 'none';
    saveConfig();
  };
  $('rngDubSpeed').oninput = (e) => {
    state.cfg.dubSpeed = Number(e.target.value);
    $('lblDubSpeed').textContent = `${state.cfg.dubSpeed.toFixed(2)}x`;
    saveConfig();
  };
  $('btnQuickPlayVoice').onclick = (e) => playVoiceSample(state.cfg.dubVoice, e.currentTarget);

  // Subtitle controls
  $('chkSubEnabled').onchange = (e) => {
    state.cfg.subEnabled = e.target.checked;
    $('subOpts').style.display = e.target.checked ? 'block' : 'none';
    saveConfig(); renderPreviewCanvas();
  };
  document.querySelectorAll('#colorSwatches .swatch').forEach((s) => {
    s.onclick = () => {
      state.cfg.subColor = s.dataset.color;
      $('clrCustom').value = s.dataset.color;
      document.querySelectorAll('#colorSwatches .swatch').forEach((x) => x.classList.remove('active'));
      s.classList.add('active');
      saveConfig(); renderPreviewCanvas();
    };
  });
  $('clrCustom').oninput = (e) => {
    state.cfg.subColor = e.target.value;
    document.querySelectorAll('#colorSwatches .swatch').forEach((x) => x.classList.remove('active'));
    saveConfig(); renderPreviewCanvas();
  };
  $('selFont').onchange = (e) => { state.cfg.subFont = e.target.value; saveConfig(); renderPreviewCanvas(); };
  $('rngSize').oninput = (e) => { state.cfg.subSize = Number(e.target.value); $('lblSize').textContent = state.cfg.subSize; saveConfig(); renderPreviewCanvas(); };
  $('rngMarginV').oninput = (e) => { state.cfg.subMarginV = Number(e.target.value); $('lblMarginV').textContent = `${state.cfg.subMarginV}%`; saveConfig(); renderPreviewCanvas(); };
  $('selMaxLines').onchange = (e) => { state.cfg.subMaxLines = Number(e.target.value); saveConfig(); renderPreviewCanvas(); };
  $('chkAutoCompact').onchange = (e) => { state.cfg.autoCompact = e.target.checked; saveConfig(); };
  $('chkSubBg').onchange = (e) => { state.cfg.subBg = e.target.checked; saveConfig(); renderPreviewCanvas(); };

  // Audio, BGM, Watermark, Export settings
  $('rngOrigVol').oninput = (e) => {
    state.cfg.origVol = Number(e.target.value);
    $('lblOrigVol').textContent = state.cfg.origVol === 0 ? '0% (Tắt)' : `${state.cfg.origVol}%`;
    saveConfig();
  };
  $('selBgm').onchange = (e) => {
    state.cfg.bgmPath = e.target.value;
    $('bgmVolRow').style.display = state.cfg.bgmPath !== 'none' ? 'block' : 'none';
    $('customBgmRow').style.display = state.cfg.bgmPath === 'custom' ? 'block' : 'none';
    const a = $('previewBgmAudio'); a.pause(); $('btnPlayBgm').textContent = '▶️ Nghe';
    saveConfig();
  };
  $('inpCustomBgm').onchange = (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    state.customBgmFile = f;
    if (state.customBgmUrl) URL.revokeObjectURL(state.customBgmUrl);
    state.customBgmUrl = URL.createObjectURL(f);
    $('lblCustomBgm').textContent = `🎵 ${f.name}`;
    showToast(`Đã chọn nhạc: ${f.name}`, 'ok');
  };
  $('rngBgmVol').oninput = (e) => {
    state.cfg.bgmVol = Number(e.target.value);
    $('lblBgmVol').textContent = `${state.cfg.bgmVol}%`;
    $('previewBgmAudio').volume = Math.min(1, state.cfg.bgmVol / 100);
    saveConfig();
  };
  $('btnPlayBgm').onclick = async () => {
    const a = $('previewBgmAudio');
    if (!a.paused) { a.pause(); $('btnPlayBgm').textContent = '▶️ Nghe'; return; }
    const src = state.cfg.bgmPath === 'custom' ? state.customBgmUrl : (state.cfg.bgmPath !== 'none' ? state.cfg.bgmPath : '');
    if (!src) { showToast('Hãy chọn 1 bài nhạc nền trước!', 'err'); return; }
    a.src = src;
    a.volume = Math.min(1, state.cfg.bgmVol / 100);
    try { await a.play(); $('btnPlayBgm').textContent = '⏹️ Dừng'; } catch { showToast('Không phát được nhạc nền', 'err'); }
  };

  $('chkWatermark').onchange = (e) => {
    state.cfg.wmEnabled = e.target.checked;
    $('wmOpts').style.display = e.target.checked ? 'block' : 'none';
    saveConfig(); renderPreviewCanvas();
  };
  $('inpWatermarkText').oninput = (e) => { state.cfg.wmText = e.target.value; saveConfig(); renderPreviewCanvas(); };
  $('rngWmSize').oninput = (e) => { state.cfg.wmSize = Number(e.target.value); $('lblWmSize').textContent = state.cfg.wmSize; saveConfig(); renderPreviewCanvas(); };
  $('rngWmOpacity').oninput = (e) => { state.cfg.wmOpacity = Number(e.target.value); $('lblWmOpacity').textContent = `${state.cfg.wmOpacity}%`; saveConfig(); renderPreviewCanvas(); };

  $('selQuality').onchange = (e) => { state.cfg.quality = e.target.value; saveConfig(); };
  $('selExportEngine').onchange = (e) => { state.cfg.exportEngine = e.target.value; saveConfig(); };

  // Save API keys
  $('btnSaveKeys').onclick = () => {
    state.cfg.groqApiKey = $('inpGroqKey').value.trim();
    state.cfg.geminiApiKey = $('inpGeminiKey').value.trim();
    saveConfig();
    updateKeyPill();
    closeModal('keyModal');
    showToast('✅ Đã lưu API Key an toàn trên máy!', 'ok');
  };

  // Auth modal tabs & buttons
  $('tabLoginMode').onclick = () => {
    $('tabLoginMode').classList.add('active'); $('tabRegMode').classList.remove('active');
    $('loginFields').style.display = 'block'; $('regFields').style.display = 'none';
  };
  $('tabRegMode').onclick = () => {
    $('tabRegMode').classList.add('active'); $('tabLoginMode').classList.remove('active');
    $('regFields').style.display = 'block'; $('loginFields').style.display = 'none';
  };
  $('btnDoLogin').onclick = async () => {
    const identifier = $('inpLoginId').value.trim();
    const password = $('inpLoginPass').value;
    const errBox = $('loginErrBox');
    if (errBox) errBox.style.display = 'none';
    if (!identifier || !password) { showToast('Nhập đầy đủ tài khoản & mật khẩu!', 'err'); return; }
    $('btnDoLogin').disabled = true;
    $('btnDoLogin').textContent = '⏳ Đang kết nối máy chủ...';
    try {
      const res = await authApi('login', { identifier, password });
      if (!res.ok) throw new Error(res.error || 'Đăng nhập thất bại');
      saveAuthToken(res.token || '');
      await refreshAuthStatus();
      closeModal('authModal');
      showToast('✅ Đăng nhập thành công!', 'ok');
    } catch (e) {
      showToast(e.message, 'err');
      if (errBox) {
        errBox.textContent = '❌ ' + e.message;
        errBox.style.display = 'block';
      }
    }
    finally {
      $('btnDoLogin').disabled = false;
      $('btnDoLogin').textContent = '🔐 Đăng nhập';
    }
  };
  if ($('btnDoChangePass')) {
    $('btnDoChangePass').onclick = async () => {
      const oldPassword = $('inpOldPass').value;
      const newPassword = $('inpNewPass').value;
      const newPassword2 = $('inpNewPass2').value;
      if (!oldPassword || !newPassword) return showToast('Nhập mật khẩu hiện tại và mật khẩu mới!', 'err');
      if (newPassword.length < 6) return showToast('Mật khẩu mới phải từ 6 ký tự trở lên!', 'err');
      if (newPassword !== newPassword2) return showToast('Mật khẩu nhập lại không khớp!', 'err');
      const b = $('btnDoChangePass');
      b.disabled = true; b.textContent = '⏳ Đang đổi mật khẩu...';
      try {
        const res = await authApi('change-password', { oldPassword, newPassword });
        if (!res.ok) throw new Error(res.error || 'Đổi mật khẩu thất bại');
        $('inpOldPass').value = ''; $('inpNewPass').value = ''; $('inpNewPass2').value = '';
        showToast('✅ Đã đổi mật khẩu thành công!', 'ok');
      } catch (e) { showToast(e.message, 'err'); }
      finally { b.disabled = false; b.textContent = '💾 Lưu mật khẩu mới'; }
    };
  }

  // v6.0.0 Web iPhone sync: Zoom, 9:16, Hook Title, Glossary, Presets & AI Viral Meta
  const syncWebV6Inputs = () => {
    if ($('txtGlossary')) $('txtGlossary').value = state.cfg.glossary || '';
    if ($('chkCanvas916')) $('chkCanvas916').checked = Boolean(state.cfg.canvas916);
    if ($('rngZoom')) {
      $('rngZoom').value = state.cfg.zoom || 1.0;
      if ($('lblZoom')) $('lblZoom').textContent = Number(state.cfg.zoom || 1.0).toFixed(2) + 'x';
    }
    if ($('chkHookTitle')) {
      $('chkHookTitle').checked = Boolean(state.cfg.hookEnabled);
      if ($('hookOpts')) $('hookOpts').style.display = state.cfg.hookEnabled ? 'block' : 'none';
    }
    if ($('inpHookText')) $('inpHookText').value = state.cfg.hookText || '';
    if ($('selHookStyle')) $('selHookStyle').value = state.cfg.hookStyle || 'yellow';
    if ($('selHookPos')) $('selHookPos').value = state.cfg.hookPos || 'top';
  };
  syncWebV6Inputs();

  if ($('txtGlossary')) $('txtGlossary').oninput = (e) => { state.cfg.glossary = e.target.value; saveConfig(); };
  if ($('chkCanvas916')) $('chkCanvas916').onchange = (e) => { state.cfg.canvas916 = e.target.checked; saveConfig(); renderPreviewCanvas(); };
  if ($('rngZoom')) $('rngZoom').oninput = (e) => {
    state.cfg.zoom = Number(e.target.value) || 1.0;
    if ($('lblZoom')) $('lblZoom').textContent = state.cfg.zoom.toFixed(2) + 'x';
    saveConfig(); renderPreviewCanvas();
  };
  if ($('chkHookTitle')) $('chkHookTitle').onchange = (e) => {
    state.cfg.hookEnabled = e.target.checked;
    if ($('hookOpts')) $('hookOpts').style.display = e.target.checked ? 'block' : 'none';
    saveConfig(); renderPreviewCanvas();
  };
  if ($('inpHookText')) $('inpHookText').oninput = (e) => { state.cfg.hookText = e.target.value; saveConfig(); renderPreviewCanvas(); };
  if ($('selHookStyle')) $('selHookStyle').onchange = (e) => { state.cfg.hookStyle = e.target.value; saveConfig(); renderPreviewCanvas(); };
  if ($('selHookPos')) $('selHookPos').onchange = (e) => { state.cfg.hookPos = e.target.value; saveConfig(); renderPreviewCanvas(); };

  // Channel Presets (localStorage)
  const PRESET_KEY = 'vl_ios_channel_presets_v1';
  const loadPresets = () => { try { return JSON.parse(localStorage.getItem(PRESET_KEY) || '{}') || {}; } catch { return {}; } };
  const savePresets = (obj) => { try { localStorage.setItem(PRESET_KEY, JSON.stringify(obj)); } catch {} };
  const renderPresets = () => {
    const sel = $('selChannelPreset');
    if (!sel) return;
    const all = loadPresets();
    const cur = sel.value;
    sel.innerHTML = '<option value="">-- Preset Kênh --</option>' +
      Object.keys(all).sort().map((n) => `<option value="${n.replace(/"/g, '&quot;')}">📌 ${n}</option>`).join('');
    if (cur && all[cur]) sel.value = cur;
    if ($('btnDelPreset')) $('btnDelPreset').style.display = sel.value ? 'inline-flex' : 'none';
  };
  renderPresets();
  if ($('selChannelPreset')) {
    $('selChannelPreset').onchange = () => {
      const n = $('selChannelPreset').value;
      const all = loadPresets();
      if ($('btnDelPreset')) $('btnDelPreset').style.display = n ? 'inline-flex' : 'none';
      if (n && all[n]) {
        const keepKeys = { groqApiKey: state.cfg.groqApiKey, geminiApiKey: state.cfg.geminiApiKey };
        state.cfg = { ...state.cfg, ...all[n], ...keepKeys };
        saveConfig();
        applyConfigToUi();
        syncWebV6Inputs();
        renderPreviewCanvas();
        showToast(`📌 Đã nạp Preset "${n}"!`, 'ok');
      }
    };
  }
  if ($('btnSavePreset')) {
    $('btnSavePreset').onclick = () => {
      const name = prompt('Đặt tên Preset Kênh (VD: Review Phim, Bán Hàng):', $('selChannelPreset')?.value || 'Kênh 1');
      if (!name || !name.trim()) return;
      const key = name.trim().slice(0, 32);
      const all = loadPresets();
      const copy = { ...state.cfg };
      delete copy.groqApiKey;
      delete copy.geminiApiKey;
      all[key] = copy;
      savePresets(all);
      renderPresets();
      if ($('selChannelPreset')) $('selChannelPreset').value = key;
      if ($('btnDelPreset')) $('btnDelPreset').style.display = 'inline-flex';
      showToast(`✅ Đã lưu Preset "${key}"!`, 'ok');
    };
  }
  if ($('btnDelPreset')) {
    $('btnDelPreset').onclick = () => {
      const key = $('selChannelPreset')?.value;
      if (!key) return;
      const all = loadPresets();
      delete all[key];
      savePresets(all);
      renderPresets();
      showToast(`Đã xóa Preset "${key}".`, '');
    };
  }

  // AI Viral Meta Generator
  if ($('btnGenViralMeta')) {
    $('btnGenViralMeta').onclick = async () => {
      const srt = ($('txtTranslatedSrt')?.value || state.lastSrt || '').trim();
      if (!srt) return showToast('Chưa có phụ đề tiếng Việt!', 'err');
      const b = $('btnGenViralMeta');
      const box = $('viralMetaBox');
      b.disabled = true; b.textContent = '⏳ AI đang viết Tiêu đề & Hashtag...';
      try {
        const meta = await generateViralMeta({
          srtContent: srt,
          styles: state.cfg.styles,
          geminiApiKey: state.cfg.geminiApiKey,
          groqApiKey: state.cfg.groqApiKey,
        });
        const tags = (meta.hashtags || []).join(' ');
        box.innerHTML =
          '<div style="font-weight:800; color:#c084fc; margin-bottom:6px;">🔥 Gợi ý Tiêu đề Móc Câu:</div>' +
          (meta.titles || []).map((t, i) => `<div style="display:flex; gap:6px; margin-bottom:5px; align-items:center;"><span class="grow"><strong>${i + 1}.</strong> ${t}</span><button type="button" class="btn btn-sm btn-accent btn-web-hook" data-t="${t.replace(/"/g, '&quot;')}">🔥 Hook</button><button type="button" class="btn btn-sm btn-web-cp" data-t="${t.replace(/"/g, '&quot;')}">📋</button></div>`).join('') +
          (meta.description ? `<div style="margin-top:6px;"><strong>📝 Mô tả:</strong> ${meta.description} <button type="button" class="btn btn-sm btn-web-cp" data-t="${meta.description.replace(/"/g, '&quot;')}">📋</button></div>` : '') +
          (tags ? `<div style="margin-top:6px; color:#38bdf8;">${tags} <button type="button" class="btn btn-sm btn-web-cp" data-t="${tags.replace(/"/g, '&quot;')}">📋</button></div>` : '');
        box.style.display = 'block';
        box.querySelectorAll('.btn-web-cp').forEach((btn) => {
          btn.onclick = () => { navigator.clipboard?.writeText(btn.dataset.t || ''); showToast('Đã copy!', 'ok'); };
        });
        box.querySelectorAll('.btn-web-hook').forEach((btn) => {
          btn.onclick = () => {
            state.cfg.hookEnabled = true;
            state.cfg.hookText = btn.dataset.t || '';
            saveConfig(); syncWebV6Inputs(); renderPreviewCanvas();
            showToast('🔥 Đã gắn làm Hook Title! Bấm 🔁 Xuất lại để in lên video.', 'ok');
          };
        });
      } catch (e) { showToast(e.message, 'err'); }
      finally { b.disabled = false; b.textContent = '✨ Tạo Tiêu đề Móc Câu + Mô tả + Hashtag Viral (AI)'; }
    };
  }
  $('btnDoReg').onclick = async () => {
    const username = $('inpRegUser').value.trim();
    const email = $('inpRegEmail').value.trim();
    const password = $('inpRegPass').value;
    if (!username || !email || password.length < 6) { showToast('Nhập đủ tên, email & mật khẩu ≥ 6 ký tự!', 'err'); return; }
    $('btnDoReg').disabled = true;
    try {
      const res = await authApi('register', { username, email, password });
      if (!res.ok) throw new Error(res.error || 'Đăng ký thất bại');
      saveAuthToken(res.token || '');
      await refreshAuthStatus();
      closeModal('authModal');
      showToast('🎉 Tạo tài khoản thành công!', 'ok');
    } catch (e) { showToast(e.message, 'err'); }
    finally { $('btnDoReg').disabled = false; }
  };
  $('btnRedeemVip').onclick = async () => {
    const code = $('inpVipCode').value.trim();
    if (!code) { showToast('Nhập mã VIP trước!', 'err'); return; }
    $('btnRedeemVip').disabled = true;
    try {
      const res = await authApi('redeem', { code });
      if (!res.ok) throw new Error(res.error || 'Mã VIP không hợp lệ');
      $('inpVipCode').value = '';
      await refreshAuthStatus();
      showToast('👑 Kích hoạt VIP thành công!', 'ok');
    } catch (e) { showToast(e.message, 'err'); }
    finally { $('btnRedeemVip').disabled = false; }
  };
  $('btnLogout').onclick = () => {
    saveAuthToken('');
    state.auth.loggedIn = false;
    state.auth.user = null;
    updateAuthUi();
    showToast('Đã đăng xuất', '');
  };

  // VietQR package switcher & Order actions
  document.querySelectorAll('#vipPkgChips .chip-btn').forEach((chip) => {
    chip.onclick = () => {
      document.querySelectorAll('#vipPkgChips .chip-btn').forEach((c) => c.classList.remove('active'));
      chip.classList.add('active');
      state.selectedVipPkg = { days: Number(chip.dataset.days), amt: Number(chip.dataset.amt) };
      createOrRefreshWebOrder(state.selectedVipPkg.days);
    };
  });
  $('btnCopyBankNo').onclick = () => {
    const acc = state.auth.paymentInfo?.accountNo || '19077338959013';
    copyTextSafe(acc, `Đã copy STK ${acc}`);
  };
  if ($('btnCopyOrderCode')) {
    $('btnCopyOrderCode').onclick = () => {
      const code = state.activeVipOrder?.orderCode || '';
      if (!code) { showToast('Hãy chọn gói VIP để tạo mã đơn trước!', 'err'); return; }
      copyTextSafe(code, `Đã copy nội dung CK: ${code}`);
    };
  }
  if ($('btnWebRegenCode')) {
    $('btnWebRegenCode').onclick = () => createOrRefreshWebOrder(state.selectedVipPkg.days);
  }
  if ($('btnPickWebReceipt') && $('inpWebVipReceipt')) {
    $('btnPickWebReceipt').onclick = () => $('inpWebVipReceipt').click();
    $('inpWebVipReceipt').onchange = async (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      if ($('lblWebReceiptStatus')) $('lblWebReceiptStatus').textContent = '⏳ Đang nén ảnh biên lai...';
      try {
        state.vipReceiptDataUrl = await compressWebReceiptFile(f);
        const kb = Math.round((state.vipReceiptDataUrl.length * 0.75) / 1024);
        if ($('lblWebReceiptStatus')) {
          $('lblWebReceiptStatus').textContent = `✅ Đã chọn biên lai (~${kb} KB)`;
          $('lblWebReceiptStatus').style.color = '#10b981';
        }
        if ($('imgWebReceiptPreview')) $('imgWebReceiptPreview').src = state.vipReceiptDataUrl;
        if ($('webReceiptPreviewWrap')) $('webReceiptPreviewWrap').style.display = 'block';
      } catch (err) {
        resetWebReceiptPicker();
        showToast(err.message || 'Không xử lý được ảnh biên lai', 'err');
      }
    };
  }
  if ($('btnWebMarkPaid')) {
    $('btnWebMarkPaid').onclick = async () => {
      if (!state.activeVipOrder?.orderCode) { showToast('Hãy chọn gói VIP trước!', 'err'); return; }
      if (!state.vipReceiptDataUrl && !state.activeVipOrder.hasReceipt) {
        showToast('📸 Bắt buộc đính kèm ảnh chụp biên lai chuyển khoản trước!', 'err');
        if ($('inpWebVipReceipt')) $('inpWebVipReceipt').click();
        return;
      }
      const b = $('btnWebMarkPaid');
      b.disabled = true;
      b.textContent = '⏳ Đang gửi ảnh biên lai...';
      try {
        const r = await authApi('check-order', {
          orderCode: state.activeVipOrder.orderCode,
          markReported: true,
          receiptImage: state.vipReceiptDataUrl,
        });
        if (!r.ok) throw new Error(r.error || 'Không gửi được xác nhận');
        if (r.order) state.activeVipOrder = r.order;
        updatePaymentQrUi();
        if (r.paid) {
          stopWebOrderPolling();
          await refreshAuthStatus();
          showToast(`🎉 Thanh toán thành công! +${state.activeVipOrder.days} ngày VIP!`, 'ok');
        } else {
          showToast('✅ Đã gửi ảnh biên lai! Hệ thống đang đối soát & gửi lên Owner duyệt.', 'ok');
        }
      } catch (e) { showToast(e.message, 'err'); }
      finally { b.disabled = false; b.textContent = '✅ Gửi ảnh & Xác nhận CK'; }
    };
  }
  if ($('btnWebReceiptApprove')) {
    $('btnWebReceiptApprove').onclick = async () => {
      if (!state.ownerReceiptOrderCode) return;
      const b = $('btnWebReceiptApprove');
      b.disabled = true;
      try {
        const r = await authApi('owner-resolve-order', { orderCode: state.ownerReceiptOrderCode, action: 'approve' });
        if (!r.ok) throw new Error(r.error || 'Duyệt đơn thất bại');
        showToast(r.message || '✅ Đã duyệt đơn!', 'ok');
        closeModal('webReceiptModal');
        await loadOwnerDashboard();
      } catch (e) { showToast(e.message, 'err'); }
      finally { b.disabled = false; }
    };
  }

  // Owner Admin modal events
  $('btnOpenOwnerAdmin').onclick = () => {
    closeModal('authModal');
    openModal('ownerModal');
    loadOwnerDashboard();
  };
  $('btnRefreshOwner').onclick = loadOwnerDashboard;
  $('inpOwnerSearch').oninput = renderOwnerUsers;
  $('selOwnerKeyType').onchange = (e) => {
    const isPub = e.target.value === 'public';
    $('inpOwnerCustomCode').style.display = isPub ? 'block' : 'none';
  };
  const setWebOwnerTab = (tab) => {
    if ($('tabOwnerOrders')) $('tabOwnerOrders').classList.toggle('active', tab === 'orders');
    $('tabOwnerUsers').classList.toggle('active', tab === 'users');
    $('tabOwnerCodes').classList.toggle('active', tab === 'codes');
    if ($('ownerOrdersPane')) $('ownerOrdersPane').style.display = tab === 'orders' ? 'block' : 'none';
    $('ownerUsersPane').style.display = tab === 'users' ? 'block' : 'none';
    $('ownerCodesPane').style.display = tab === 'codes' ? 'block' : 'none';
  };
  if ($('tabOwnerOrders')) $('tabOwnerOrders').onclick = () => setWebOwnerTab('orders');
  $('tabOwnerUsers').onclick = () => setWebOwnerTab('users');
  $('tabOwnerCodes').onclick = () => setWebOwnerTab('codes');
  $('btnOwnerGenCode').onclick = async () => {
    const days = Number($('selOwnerDays').value || 30);
    const count = Math.max(1, Math.min(50, Number($('inpOwnerCount').value || 1)));
    const mode = $('selOwnerKeyType').value;
    const isPublic = mode === 'public';
    const keyType = isPublic ? 'event' : mode;
    const note = $('inpOwnerNote').value.trim();
    const customCode = isPublic ? $('inpOwnerCustomCode').value.trim() : '';
    const btn = $('btnOwnerGenCode');
    btn.disabled = true;
    try {
      const res = await authApi('owner-create-codes', { days, count, note, isPublic, customCode, keyType });
      if (!res.ok) throw new Error(res.error || 'Không tạo được mã VIP');
      const list = res.codes || (res.code ? [res.code] : []);
      const box = $('ownerNewCodesBox');
      box.style.display = 'block';
      box.innerHTML =
        `<div class="row" style="justify-content:space-between; margin-bottom:5px;"><strong>🎉 Đã tạo ${list.length} mã:</strong><button type="button" class="btn btn-sm btn-primary" id="btnCopyAllNewCodes">📋 Copy hết</button></div>` +
        `<pre style="margin:0; font-size:12.5px; font-weight:800; white-space:pre-wrap;">${escapeHtml(list.join('\n'))}</pre>`;
      $('btnCopyAllNewCodes').onclick = () => copyTextSafe(list.join('\n'), 'Đã copy toàn bộ mã mới!');
      showToast(`✨ Tạo thành công ${list.length} mã VIP!`, 'ok');
      await loadOwnerDashboard();
    } catch (e) { showToast(e.message, 'err'); }
    finally { btn.disabled = false; }
  };
  $('btnOwnerToggleFreeze').onclick = async () => {
    const btn = $('btnOwnerToggleFreeze');
    const shouldFreeze = btn.dataset.frozen !== '1';
    btn.disabled = true;
    try {
      const res = await authApi('owner-freeze-paid-vips', { freeze: shouldFreeze });
      if (!res.ok) throw new Error(res.error || 'Thao tác thất bại');
      showToast(shouldFreeze ? '❄️ Đã đóng băng bảo lưu VIP Mua!' : '🔥 Đã mở băng lại VIP Mua!', 'ok');
      await loadOwnerDashboard();
    } catch (e) { showToast(e.message, 'err'); }
    finally { btn.disabled = false; }
  };

  // Download video from Link
  $('btnStartDownload').onclick = async () => {
    const url = $('inpDlUrl').value.trim();
    if (!url) { showToast('Hãy dán link video trước!', 'err'); return; }
    const btn = $('btnStartDownload');
    btn.disabled = true;
    btn.textContent = '⏳ Đang bóc link & tải video...';
    try {
      const authHdrs = { 'X-VL-Token': getAuthToken(), 'X-VL-Device': getOrCreateDeviceHash() };
      const r = await fetch(`${API_BASE}/proxy-download`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHdrs },
        body: JSON.stringify({ url }),
      });
      const meta = await r.json();
      if (!r.ok || !meta.ok) throw new Error(meta.error || 'Không tải được link này');

      const vr = await fetch(meta.proxyUrl, { headers: authHdrs });
      if (!vr.ok) throw new Error(`Lỗi tải luồng video (${vr.status})`);
      const blob = await vr.blob();
      const file = new File([blob], `${(meta.title || 'video').replace(/[^\w.-]+/g, '_')}.mp4`, { type: 'video/mp4' });
      closeModal('dlModal');
      await loadVideoFile(file, meta.title || 'Video từ Link');
    } catch (e) {
      showToast(e.message || 'Lỗi tải video từ link', 'err');
    } finally {
      btn.disabled = false;
      btn.textContent = '⚡ Tải & Nạp Video Ngay';
    }
  };

  // Main pipeline actions
  $('btnGo').onclick = () => runPipeline({ reuseSrt: false });
  $('btnCancel').onclick = () => { state.abortCtrl?.abort(); };
  $('btnCloseError').onclick = () => { $('errorCard').style.display = 'none'; };
  $('btnShareIos').onclick = shareToIosPhotos;
  $('btnDownloadMp4').onclick = downloadMp4File;
  $('btnQuickRedo').onclick = () => runPipeline({ reuseSrt: true });
  $('btnTidySrt').onclick = () => {
    const parsed = parseSrt($('txtTranslatedSrt').value);
    if (!parsed.length) return showToast('SRT đang trống hoặc sai định dạng', 'err');
    const compacted = compactCues(parsed, state.cfg.subMaxLines, state.videoHeight >= state.videoWidth);
    $('txtTranslatedSrt').value = formatSrt(compacted);
    showToast(`✨ Đã chia gọn thành ${compacted.length} câu!`, 'ok');
  };
  $('btnReRenderSrt').onclick = () => {
    const edited = parseSrt($('txtTranslatedSrt').value);
    if (!edited.length) return showToast('Phụ đề SRT không hợp lệ!', 'err');
    state.lastCues = edited;
    state.lastSrt = formatSrt(edited);
    runPipeline({ reuseSrt: true });
  };
}

// ===== BOOTSTRAP =====
loadSavedConfig();
applyTheme(localStorage.getItem(STORAGE_KEYS.theme) || 'liquid');
setupPwa();
syncUiFromConfig();
setupBlurDrag();
bindEvents();
refreshAuthStatus();

// ===== v7.1.0 SPLASH INTRO, LIQUID SLIDER FILL & TOUCH GLINT =====
(function initIosSplashAndSliders() {
  const splash = document.getElementById('appSplashIntro');
  if (splash) {
    let done = false;
    const hide = () => {
      if (done) return;
      done = true;
      splash.classList.add('hide');
      setTimeout(() => { splash.style.display = 'none'; }, 460);
    };
    splash.addEventListener('click', hide, { passive: true });
    setTimeout(hide, 1650);
  }
  const updateRange = (el) => {
    if (!el || el.type !== 'range') return;
    const lo = parseFloat(el.min) || 0, hi = parseFloat(el.max) || 100, cur = parseFloat(el.value) || 0;
    const pct = hi > lo ? Math.max(0, Math.min(100, ((cur - lo) / (hi - lo)) * 100)) : 0;
    el.style.setProperty('--pct', pct.toFixed(2) + '%');
  };
  const syncAll = () => document.querySelectorAll('input[type="range"]').forEach(updateRange);
  document.addEventListener('input', (e) => { if (e.target && e.target.type === 'range') updateRange(e.target); }, { passive: true });
  document.addEventListener('change', (e) => { if (e.target && e.target.type === 'range') updateRange(e.target); }, { passive: true });
  try {
    const d = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    if (d && d.set && d.get) {
      Object.defineProperty(HTMLInputElement.prototype, 'value', {
        configurable: true,
        get() { return d.get.call(this); },
        set(v) { d.set.call(this, v); if (this.type === 'range') updateRange(this); }
      });
    }
  } catch (_) {}
  syncAll();
  const slGroup = document.getElementById('sourceLangGroup');
  if (slGroup) {
    const curLang = state.cfg.sourceLang || 'auto';
    slGroup.querySelectorAll('.chip-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.lang === curLang);
      b.onclick = () => {
        state.cfg.sourceLang = b.dataset.lang || 'auto';
        slGroup.querySelectorAll('.chip-btn').forEach((x) => x.classList.toggle('active', x === b));
        try { saveConfig(); } catch (_) {}
      };
    });
  }
  document.addEventListener('pointerdown', (e) => {
    const btn = e.target && e.target.closest && e.target.closest('.btn, .btn-go, .chip-btn, .main-tab, .seg-btn, .key-pill');
    if (!btn || btn.disabled || typeof e.clientX !== 'number') return;
    const r = btn.getBoundingClientRect();
    const g = document.createElement('span');
    g.className = 'lg-touch-glint';
    g.style.left = `${Math.round(e.clientX - r.left)}px`;
    g.style.top = `${Math.round(e.clientY - r.top)}px`;
    btn.appendChild(g);
    setTimeout(() => { if (g.parentNode) g.parentNode.removeChild(g); }, 380);
  }, { passive: true });
})();
