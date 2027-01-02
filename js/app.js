/**
 * Van Linh AuTo v7.5.5 — Web iPhone PWA Main Controller
 * 100% Client-Side Video/Audio/AI + Free Supabase Edge Function (web-api) for Auth/TTS/Proxy
 */

import { API_BASE } from './api-config.js?v=805';
import { parseSrt, formatSrt, compactCues, extractSpeakerTag } from './srt.js?v=805';
import { parseApiKeys, validateGeminiKeys, translateWithGroq, translateWithGemini, generateViralMeta, callAiJsonText } from './ai-engine.js?v=805';
import { extractAudio16kWav, decodeMediaAudio, synthesizeSingleTts, synthesizeAllCues, synthesizeAllCuesRaw, mixMasterAudio, mixSegmentAudio, computeKeptIntervals, sliceAudioBufferByIntervals } from './audio-engine.js?v=805';
import { createFrameDrawer, exportVideoMp4, exportPostEditedMp4, isIosDevice } from './video-exporter.js?v=805';
import { planSfxEventsFromCues, loadSfxBuffersForEvents } from './sfx-engine.js?v=805';
import { fetchCloudPresets, saveCloudPreset, deleteCloudPreset, extractSeriesMemoryUpdate, saveSeriesMemoryItem } from './cloud-sync.js?v=805';
import { computeSmartSilentMicroCuts, parseMultiVideoLinks } from './v8-pro-tools.js?v=805';
import { finalSanitizeSubtitle } from './viral-subtitles.js?v=805';

const $ = (id) => document.getElementById(id);
const isPcStudioMode = () => document.body?.dataset?.studioMode === 'pc';
function resolvePublicAssetUrl(relPath) {
  const s = String(relPath || '').trim();
  if (!s || s === 'none' || s === 'custom') return s;
  if (/^(https?:|blob:|data:|\/)/i.test(s)) return s;
  try {
    return new URL('../' + s.replace(/^\.\//, ''), import.meta.url).href;
  } catch {
    return s;
  }
}
function emitStudioEvent(name, detail = {}) {
  try {
    window.dispatchEvent(new CustomEvent(name, { detail }));
  } catch {}
}

const STORAGE_KEYS = {
  cfg: 'vl_ios_cfg_v1',
  token: 'vl_ios_auth_token',
  device: 'vl_ios_device_hash',
  theme: 'vl_ios_theme',
  iosDismiss: 'vl_ios_install_dismissed',
  vipOrder: 'vl_ios_vip_order_v1',
  logo: 'vl_ios_channel_logo',
  outroImg: 'vl_ios_outro_img',
  srtCheckpoint: 'vl_ios_srt_ckpt_v1',
};

const DEFAULT_CFG = {
  groqApiKey: '',
  geminiApiKey: '',
  groqEnabled: false,
  groqMode: 'fallback',
  sourceLang: 'auto',
  styles: ['modern'],
  glossary: '',
  zoom: 1.0,
  canvas916: false,
  canvas916Bg: 'blur',
  hookEnabled: false,
  hookText: '',
  hookStyle: 'yellow',
  hookPos: 'top',
  hookSizePct: 100,
  preferVision: false,
  dubEnabled: true,
  dubVoice: 'vi-VN-HoaiMyNeural',
  dubSpeed: 1.1,
  multiSpeaker: false,
  maleVoice: 'studio_nam',
  femaleVoice: 'vi-VN-HoaiMyNeural',
  subEnabled: true,
  subColor: '#ffffff',
  subFont: 'Be Vietnam Pro ExtraBold',
  subSize: 32,
  subMarginV: 16,
  subMaxLines: 2,
  autoCompact: true,
  subBg: false,
  karaokeEnabled: false,
  karaokeColor: '#FFE600',
  viralTemplate: 'classic',
  viralHighlight: true,
  viralAutoEmoji: false,
  autoSfx: false,
  sfxVol: 65,
  activeSeriesName: '',
  antiReupLevel: 'off',
  bilingualEnabled: false,
  bilingualPos: 'top',
  bilingualColor: '#E2E8F0',
  autoSplitEnabled: false,
  splitPartSec: 60,
  splitPrefix: 'Phần ',
  autoJumpCut: false,
  jumpCutSec: 1.0,
  colorFx: 'off',
  outroEnabled: false,
  outroSec: 3.5,
  outroText: '',
  outroSubText: '',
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
  logo: {
    enabled: false,
    channelName: '',
    shape: 'circle',
    layout: 'badge',
    ring: 'pink',
    corner: 'tl',
    sizePct: 14,
    opacity: 85,
    anchorToVideo: true,
  },
  frame: {
    enabled: false,
    style: 'neon',
    thickness: 5,
    radius: 16,
    showHeader: true,
    headerPos: 'top',
    channelName: '',
    subText: '',
  },
  quality: 'auto',
  exportEngine: 'auto',
  iosSafeSplit: true,
  iosSafeSplitSec: 210,
};

function cloneCfg(src = DEFAULT_CFG) {
  return {
    ...DEFAULT_CFG,
    ...src,
    styles: Array.isArray(src?.styles) && src.styles.length ? [...src.styles] : [...DEFAULT_CFG.styles],
    blurRect: { ...DEFAULT_CFG.blurRect, ...(src?.blurRect || {}) },
    logo: { ...DEFAULT_CFG.logo, ...(src?.logo || {}) },
    frame: { ...DEFAULT_CFG.frame, ...(src?.frame || {}) },
  };
}

const VOICE_CATALOG = [
  { id: 'vi-VN-HoaiMyNeural', label: '⭐ Hoài My (Mặc định — Siêu tốc)', desc: 'Giọng nữ miền Bắc sáng rõ, giàu cảm xúc, miễn phí 100%', sample: 'Xin chào, đây là giọng đọc Hoài My chuẩn tự nhiên dành cho video.' },
  { id: 'studio_nam', label: '⭐ Nam Studio (Siêu tốc — Đều 100%)', desc: 'Giọng nam miền Bắc siêu ổn định, không bao giờ nhảy giọng, miễn phí 100%', sample: 'Xin chào, đây là giọng đọc Nam Studio cực kỳ ổn định dành cho review phim.' },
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
  wavChunks16k: [],
  geminiChunks16k: [],
  speechIntervals: [],
  bgmBufferCache: new Map(),
  customBgmFile: null,
  customBgmUrl: '',

  // Translation & export cache
  lastCues: [],
  lastSrt: '',
  lastTtsRawClips: [],
  exportedParts: [],
  activePartIdx: -1,
  lastResultBlob: null,
  lastResultUrl: '',
  lastResultExt: 'mp4',
  uncutResultBlob: null,
  uncutResultUrl: '',
  hasBeenCut: false,
  lastMasterAudioBuffer: null,
  lastExportOutDur: 0,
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

  // Channel avatar logo & custom outro image (persisted separately in localStorage)
  logoImg: null,
  logoDataUrl: '',
  outroImg: null,
  outroImgDataUrl: '',

  // Settings (persisted)
  cfg: cloneCfg(DEFAULT_CFG),
};

let previewDrawer = null;
let toastTimer = null;
let sharedExportAudioCtx = null;
let iosAudioKeepAliveSrc = null;
let iosAudioKeepAliveGain = null;

function startIosAudioKeepAlive() {
  try {
    if (typeof navigator !== 'undefined' && navigator.audioSession) {
      navigator.audioSession.type = 'playback';
    }
  } catch {}
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (!sharedExportAudioCtx || sharedExportAudioCtx.state === 'closed') {
      sharedExportAudioCtx = new AC();
    }
    if (sharedExportAudioCtx.state !== 'running') {
      sharedExportAudioCtx.resume().catch(() => {});
    }
    stopIosAudioKeepAlive();
    const buf = sharedExportAudioCtx.createBuffer(1, Math.max(256, Math.round(sharedExportAudioCtx.sampleRate * 0.5)), sharedExportAudioCtx.sampleRate);
    buf.getChannelData(0)[0] = 1e-6;
    iosAudioKeepAliveSrc = sharedExportAudioCtx.createBufferSource();
    iosAudioKeepAliveSrc.buffer = buf;
    iosAudioKeepAliveSrc.loop = true;
    iosAudioKeepAliveGain = sharedExportAudioCtx.createGain();
    iosAudioKeepAliveGain.gain.value = 0.00001;
    iosAudioKeepAliveSrc.connect(iosAudioKeepAliveGain);
    iosAudioKeepAliveGain.connect(sharedExportAudioCtx.destination);
    iosAudioKeepAliveSrc.start(0);
  } catch {}
}

function stopIosAudioKeepAlive() {
  try { iosAudioKeepAliveSrc?.stop(); } catch {}
  try { iosAudioKeepAliveSrc?.disconnect(); } catch {}
  try { iosAudioKeepAliveGain?.disconnect(); } catch {}
  iosAudioKeepAliveSrc = null;
  iosAudioKeepAliveGain = null;
}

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
    const prefix = isPcStudioMode() ? 'iosweb_pc_' : 'iosweb_';
    h = prefix + Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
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
      const hadExplicitGroq = typeof parsed?.groqEnabled === 'boolean';
      state.cfg = cloneCfg(parsed);
      if (!hadExplicitGroq) {
        const hasQ = parseApiKeys(state.cfg.groqApiKey, 'groq').length > 0;
        const hasG = parseApiKeys(state.cfg.geminiApiKey, 'gemini').length > 0;
        if (hasQ && !hasG) {
          state.cfg.groqEnabled = true;
          state.cfg.groqMode = 'priority';
        }
      }
      if (state.cfg.groqMode !== 'priority') state.cfg.groqMode = 'fallback';
    }
  } catch {}
}

function updateLogoUiStatus() {
  const lbl = $('lblLogoStatus');
  const btnClear = $('btnClearLogo');
  const thumb = $('imgLogoThumb');
  const hasLogo = Boolean(state.logoDataUrl);
  if (lbl) {
    if (hasLogo) {
      const kb = Math.max(1, Math.round((state.logoDataUrl.length * 0.75) / 1024));
      lbl.textContent = `✅ Đã lưu Avatar (~${kb} KB)`;
      lbl.style.color = 'var(--success)';
    } else {
      lbl.textContent = 'Chưa chọn ảnh';
      lbl.style.color = 'var(--muted)';
    }
  }
  if (btnClear) btnClear.style.display = hasLogo ? 'inline-flex' : 'none';
  if (thumb) {
    if (hasLogo) {
      thumb.src = state.logoDataUrl;
      thumb.style.display = 'block';
    } else {
      thumb.removeAttribute('src');
      thumb.style.display = 'none';
    }
  }
}

function setChannelLogoDataUrl(dataUrl, persist = true) {
  const val = String(dataUrl || '').trim();
  if (!val) {
    state.logoDataUrl = '';
    state.logoImg = null;
    if (persist) {
      try { localStorage.removeItem(STORAGE_KEYS.logo); } catch {}
    }
    updateLogoUiStatus();
    renderPreviewCanvas();
    return;
  }
  state.logoDataUrl = val;
  if (persist) {
    try { localStorage.setItem(STORAGE_KEYS.logo, val); } catch {}
  }
  const img = new Image();
  img.onload = () => {
    if (state.logoDataUrl !== val) return;
    state.logoImg = img;
    updateLogoUiStatus();
    renderPreviewCanvas();
  };
  img.onerror = () => {
    if (state.logoDataUrl !== val) return;
    state.logoImg = null;
    updateLogoUiStatus();
  };
  img.src = val;
  updateLogoUiStatus();
}

function loadSavedLogo() {
  try {
    const saved = localStorage.getItem(STORAGE_KEYS.logo);
    if (saved && saved.startsWith('data:image/')) {
      setChannelLogoDataUrl(saved, false);
    } else {
      updateLogoUiStatus();
    }
  } catch {
    updateLogoUiStatus();
  }
}

function updateOutroImgUiStatus() {
  const lbl = $('lblOutroImgStatus');
  const btnClear = $('btnClearOutroImg');
  const hasImg = Boolean(state.outroImgDataUrl);
  if (lbl) {
    if (hasImg) {
      const kb = Math.max(1, Math.round((state.outroImgDataUrl.length * 0.75) / 1024));
      lbl.textContent = `✅ Đang dùng ảnh Outro tùy chọn (~${kb} KB)`;
      lbl.style.color = 'var(--success)';
    } else {
      lbl.textContent = '✨ Đang dùng Thẻ Kênh Tự Động (Avatar + Tên kênh + CTA)';
      lbl.style.color = 'var(--muted)';
    }
  }
  if (btnClear) btnClear.style.display = hasImg ? 'inline-flex' : 'none';
}

function setOutroImgDataUrl(dataUrl, persist = true) {
  const val = String(dataUrl || '').trim();
  if (!val) {
    state.outroImgDataUrl = '';
    state.outroImg = null;
    if (persist) {
      try { localStorage.removeItem(STORAGE_KEYS.outroImg); } catch {}
    }
    updateOutroImgUiStatus();
    return;
  }
  state.outroImgDataUrl = val;
  if (persist) {
    try { localStorage.setItem(STORAGE_KEYS.outroImg, val); } catch {}
  }
  const img = new Image();
  img.onload = () => {
    if (state.outroImgDataUrl !== val) return;
    state.outroImg = img;
    updateOutroImgUiStatus();
  };
  img.onerror = () => {
    if (state.outroImgDataUrl !== val) return;
    state.outroImg = null;
    updateOutroImgUiStatus();
  };
  img.src = val;
  updateOutroImgUiStatus();
}

function loadSavedOutroImg() {
  try {
    const saved = localStorage.getItem(STORAGE_KEYS.outroImg);
    if (saved && saved.startsWith('data:image/')) {
      setOutroImgDataUrl(saved, false);
    } else {
      updateOutroImgUiStatus();
    }
  } catch {
    updateOutroImgUiStatus();
  }
}

function compressOutroImgFile(file) {
  return new Promise((resolve, reject) => {
    const objUrl = URL.createObjectURL(file);
    const img = new Image();
    const revoke = () => { try { URL.revokeObjectURL(objUrl); } catch {} };
    img.onerror = () => {
      revoke();
      reject(new Error('Không đọc được ảnh Outro này. Hãy chọn ảnh JPG/PNG từ thư viện!'));
    };
    img.onload = () => {
      try {
        const nw = img.naturalWidth || img.width || 720;
        const nh = img.naturalHeight || img.height || 1280;
        const maxSide = 720;
        const sc = Math.min(1, maxSide / Math.max(nw, nh));
        const w = Math.max(64, Math.round(nw * sc));
        const h = Math.max(64, Math.round(nh * sc));
        const cv = document.createElement('canvas');
        cv.width = w;
        cv.height = h;
        const ctx = cv.getContext('2d');
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, w, h);
        let out = cv.toDataURL('image/jpeg', 0.84);
        if (out.length > 360000) out = cv.toDataURL('image/jpeg', 0.72);
        resolve(out);
      } catch (err) {
        reject(err);
      } finally {
        revoke();
      }
    };
    img.src = objUrl;
  });
}

function compressChannelLogoFile(file) {
  return new Promise((resolve, reject) => {
    const isHeic = /heic|heif/i.test(file?.type || '') || /\.(heic|heif)$/i.test(file?.name || '');
    const preferPng = /png|webp|gif|svg/i.test(file?.type || '') || /\.(png|webp|gif|svg)$/i.test(file?.name || '');
    const objUrl = URL.createObjectURL(file);
    const img = new Image();
    const revoke = () => { try { URL.revokeObjectURL(objUrl); } catch {} };

    img.onerror = () => {
      revoke();
      reject(new Error(
        isHeic
          ? 'Trình duyệt không giải mã được ảnh HEIC này. Hãy chọn ảnh JPG/PNG từ thư viện!'
          : 'File không phải ảnh hợp lệ (chọn JPG/PNG/WebP).'
      ));
    };
    img.onload = () => {
      try {
        const nw = img.naturalWidth || img.width || 320;
        const nh = img.naturalHeight || img.height || 320;
        const side = Math.min(nw, nh);
        const sx = (nw - side) * 0.5;
        const sy = (nh - side) * 0.5;
        const dim = Math.max(64, Math.min(320, side));

        const cv = document.createElement('canvas');
        const ctx = cv.getContext('2d');
        const renderSquare = (d, mime, quality) => {
          cv.width = d;
          cv.height = d;
          ctx.clearRect(0, 0, d, d);
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, sx, sy, side, side, 0, 0, d, d);
          return mime === 'image/png' ? cv.toDataURL('image/png') : cv.toDataURL('image/jpeg', quality);
        };

        let out = preferPng ? renderSquare(dim, 'image/png') : renderSquare(dim, 'image/jpeg', 0.88);
        if (preferPng && out.length > 220000) {
          out = renderSquare(Math.min(240, dim), 'image/png');
        }
        if (out.length > 260000) {
          out = renderSquare(Math.min(280, dim), 'image/jpeg', 0.82);
        }
        resolve(out);
      } catch (err) {
        reject(err);
      } finally {
        revoke();
      }
    };
    img.src = objUrl;
  });
}

function saveConfig() {
  try {
    localStorage.setItem(STORAGE_KEYS.cfg, JSON.stringify(state.cfg));
  } catch {}
  renderQuickSummary();
  emitStudioEvent('vl:config-changed', { cfg: state.cfg });
}

function openModal(id) {
  if (id === 'keyModal') {
    if ($('inpGeminiKey')) $('inpGeminiKey').value = state.cfg.geminiApiKey || '';
    if ($('inpGroqKey')) $('inpGroqKey').value = state.cfg.groqApiKey || '';
    if ($('chkGroqEnabled')) $('chkGroqEnabled').checked = Boolean(state.cfg.groqEnabled);
    if ($('selGroqMode')) $('selGroqMode').value = state.cfg.groqMode === 'priority' ? 'priority' : 'fallback';
    if ($('groqOptBox')) $('groqOptBox').style.display = state.cfg.groqEnabled ? 'block' : 'none';
  }
  $(id)?.classList.add('open');
  if (id === 'authModal') {
    ensureWebVipOrderAndPoll();
  }
}
function closeModal(id) {
  $(id)?.classList.remove('open');
  if (id === 'authModal') {
    stopWebOrderPolling();
  }
}

// ===== THEME & PWA INSTALL =====
function applyTheme(theme) {
  const dark = theme === 'dark';
  document.body.classList.toggle('theme-dark', dark);
  document.body.classList.toggle('theme-liquid', !dark);
  if ($('btnToggleTheme')) $('btnToggleTheme').textContent = dark ? '🌙' : '☀️';
  const mt = document.getElementById('metaThemeColor');
  if (mt) mt.setAttribute('content', dark ? '#090d16' : '#eef4fc');
  localStorage.setItem(isPcStudioMode() ? 'vl_pc_theme' : STORAGE_KEYS.theme, dark ? 'dark' : 'liquid');
}

let deferredDesktopInstallPrompt = null;

function setupPwa() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js?v=805').then((reg) => {
      reg.update().catch(() => {});
    }).catch(() => {});
  }
  const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  if (!isPcStudioMode() && isIosDevice() && !isStandalone && !localStorage.getItem(STORAGE_KEYS.iosDismiss)) {
    if ($('iosInstallBanner')) $('iosInstallBanner').style.display = 'block';
  }
  if ($('btnDismissIosBanner')) {
    $('btnDismissIosBanner').onclick = () => {
      if ($('iosInstallBanner')) $('iosInstallBanner').style.display = 'none';
      localStorage.setItem(STORAGE_KEYS.iosDismiss, '1');
    };
  }

  // Desktop Windows / Mac PWA 1-click Install (Chrome / Edge)
  const triggerDesktopInstall = async () => {
    if (!deferredDesktopInstallPrompt) {
      showToast('Bấm biểu tượng cài đặt (🖥️+) trên thanh địa chỉ Chrome/Edge để ghim ra Desktop!', 'ok');
      return;
    }
    try {
      deferredDesktopInstallPrompt.prompt();
      const choice = await deferredDesktopInstallPrompt.userChoice;
      if (choice && choice.outcome === 'accepted') {
        showToast('🎉 Đã cài Van Linh AuTo ra màn hình Desktop!', 'ok');
      }
    } catch {}
    deferredDesktopInstallPrompt = null;
    if ($('btnInstallDesktopPwa')) $('btnInstallDesktopPwa').style.display = 'none';
    if ($('pcInstallBanner')) $('pcInstallBanner').style.display = 'none';
  };

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredDesktopInstallPrompt = e;
    if (isStandalone || isIosDevice()) return;
    if ($('btnInstallDesktopPwa')) $('btnInstallDesktopPwa').style.display = 'inline-flex';
    if ($('pcInstallBanner') && !localStorage.getItem('vl_pc_install_dismiss')) {
      $('pcInstallBanner').style.display = 'block';
    }
  });
  window.addEventListener('appinstalled', () => {
    deferredDesktopInstallPrompt = null;
    if ($('btnInstallDesktopPwa')) $('btnInstallDesktopPwa').style.display = 'none';
    if ($('pcInstallBanner')) $('pcInstallBanner').style.display = 'none';
  });
  if ($('btnInstallDesktopPwa')) $('btnInstallDesktopPwa').onclick = triggerDesktopInstall;
  if ($('btnPcBannerInstall')) $('btnPcBannerInstall').onclick = triggerDesktopInstall;
  if ($('btnDismissPcBanner')) {
    $('btnDismissPcBanner').onclick = () => {
      if ($('pcInstallBanner')) $('pcInstallBanner').style.display = 'none';
      localStorage.setItem('vl_pc_install_dismiss', '1');
    };
  }

  // Adapt desktop PC ergonomics without altering iPhone UX
  const isMobileUa = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '') || isIosDevice();
  if (isPcStudioMode() || !isMobileUa) {
    document.body.classList.add('is-desktop-pc');
    if (isPcStudioMode()) {
      document.body.classList.add('pc-studio-pro');
      if (!localStorage.getItem('vl_pc_quality_init')) {
        state.cfg.quality = '1080p';
        localStorage.setItem('vl_pc_quality_init', '1');
      }
    }
    if ($('btnShareIos')) $('btnShareIos').style.display = 'none';
    if ($('btnDownloadMp4')) {
      $('btnDownloadMp4').textContent = '💾 Lưu Video MP4 về Máy tính';
      $('btnDownloadMp4').style.gridColumn = '1 / -1';
    }
    if (!isPcStudioMode()) {
      if ($('btnOpenPcStudioTop')) $('btnOpenPcStudioTop').style.display = 'inline-flex';
      if ($('stageEmptyMain')) {
        $('stageEmptyMain').innerHTML = 'Kéo thả file video từ máy tính vào đây, bấm <strong>🎬 Chọn Video</strong> hoặc <strong>🔗 Từ Link</strong>';
      }
      if ($('stageEmptySub')) {
        $('stageEmptySub').textContent = 'Tăng tốc GPU phần cứng PC (WebCodecs) · Hỗ trợ MP4 / MOV / WebM · Phím tắt CapCut: Space, S, Delete, Ctrl+Z';
      }
    }
    if ($('iosSafeSplitGroup')) $('iosSafeSplitGroup').style.display = 'none';
  }
}

function setupDesktopDragDropAndShortcuts() {
  const stageEl = $('stage');
  if (stageEl && !isPcStudioMode()) {
    let dragDepth = 0;
    const isFileDrag = (e) => e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');
    const clearDrag = () => {
      dragDepth = 0;
      stageEl.classList.remove('drag-over');
    };
    window.addEventListener('dragenter', (e) => {
      if (!isFileDrag(e)) return;
      e.preventDefault();
      dragDepth++;
      stageEl.classList.add('drag-over');
    });
    window.addEventListener('dragover', (e) => {
      if (!isFileDrag(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      stageEl.classList.add('drag-over');
    });
    window.addEventListener('dragleave', (e) => {
      if (!isFileDrag(e)) return;
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) stageEl.classList.remove('drag-over');
    });
    window.addEventListener('drop', async (e) => {
      if (!isFileDrag(e)) return;
      e.preventDefault();
      clearDrag();
      const files = Array.from(e.dataTransfer?.files || []);
      const vidFile = files.find((f) => /^video\//i.test(f.type) || /\.(mp4|mov|m4v|webm|mkv)$/i.test(f.name || ''));
      if (!vidFile) {
        showToast('Hãy thả file video định dạng MP4 / MOV / WebM!', 'err');
        return;
      }
      try {
        await loadVideoFile(vidFile);
      } catch (err) {
        showError(err.message);
      }
    });
  }

  // Mouse wheel horizontal scrub on CapCut timeline (PC Windows/Mac)
  const ccScr = $('ccScroll');
  if (ccScr) {
    ccScr.addEventListener('wheel', (e) => {
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        e.preventDefault();
        ccScr.scrollLeft += e.deltaY;
      }
    }, { passive: false });
  }

  // PC keyboard shortcuts inside CapCut Post-Edit modal
  window.addEventListener('keydown', (e) => {
    const ccModal = $('capcutModal');
    if (!ccModal || !ccModal.classList.contains('open')) return;
    const tag = (e.target && e.target.tagName) ? e.target.tagName.toUpperCase() : '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable) return;
    const exporting = $('ccExportOverlay')?.classList.contains('open');
    if (exporting) return;

    if (e.code === 'Space') {
      e.preventDefault();
      $('btnCcPlay')?.click();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      $('btnCcUndo')?.click();
    } else if (e.key.toLowerCase() === 's' && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      $('btnCcSplit')?.click();
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      $('btnCcToggleDel')?.click();
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      const delta = (e.shiftKey ? 1.0 : 0.1) * (e.key === 'ArrowLeft' ? -1 : 1);
      const stepBtn = document.querySelector(`.cc-step-btn[data-step="${delta > 0 ? '+' + delta : String(delta)}"]`)
        || document.querySelector(`.cc-step-btn[data-step="${delta}"]`);
      if (stepBtn) stepBtn.click();
      else {
        const v = $('ccVideo');
        if (v && v.duration) {
          v.pause();
          v.currentTime = Math.max(0, Math.min(v.duration, (v.currentTime || 0) + delta));
        }
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      $('btnCcClose')?.click();
    }
  });
}

// ===== AUTH & VIP (SHARED SUPABASE VIA CLOUDFLARE PAGES FUNCTION) =====
function isSafariNetworkError(err) {
  const m = String(err?.message || err || '').toLowerCase();
  return (
    err?.name === 'TypeError' ||
    m.includes('load failed') ||
    m.includes('failed to fetch') ||
    m.includes('networkerror') ||
    m.includes('network request failed') ||
    m.includes('offline')
  );
}

async function authApi(action, payload = {}) {
  const bodyStr = JSON.stringify({
    token: getAuthToken(),
    deviceHash: getOrCreateDeviceHash(),
    ...payload,
  });
  let r = null;
  let lastErr = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      r = await fetch(`${API_BASE}/auth/${action}`, {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: bodyStr,
      });
      lastErr = null;
      break;
    } catch (e) {
      lastErr = e;
      if (!isSafariNetworkError(e) || attempt >= 2) break;
      await new Promise((res) => setTimeout(res, 400 * (attempt + 1)));
    }
  }
  if (lastErr || !r) {
    throw new Error('Mất kết nối mạng (Safari iOS ngắt kết nối cũ). Hãy bấm tải lại trang (🔄) hoặc tắt VPN/đổi Wi-Fi↔4G rồi thử lại!');
  }
  const data = await r.json().catch(() => ({ ok: false, error: `HTTP ${r.status}` }));
  if (!r.ok && data.ok !== false) data.ok = false;
  return data;
}

function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmtVnd(n) {
  return `${Number(n || 0).toLocaleString('vi-VN')}đ`;
}

function isValidActiveOrder(order) {
  if (!order || !order.orderCode) return false;
  if (order.status !== 'pending' && order.status !== 'reported') return false;
  if (order.expiresAt) {
    const expMs = new Date(order.expiresAt).getTime();
    if (Number.isFinite(expMs) && expMs <= Date.now()) return false;
  }
  return true;
}

function saveStoredVipOrder(userId, order) {
  try {
    if (!userId || !isValidActiveOrder(order)) {
      localStorage.removeItem(STORAGE_KEYS.vipOrder);
      return;
    }
    localStorage.setItem(STORAGE_KEYS.vipOrder, JSON.stringify({ userId, order }));
  } catch {}
}

function loadStoredVipOrder(userId) {
  if (!userId) return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.vipOrder);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.userId === userId && isValidActiveOrder(parsed.order)) {
      return parsed.order;
    }
    localStorage.removeItem(STORAGE_KEYS.vipOrder);
  } catch {}
  return null;
}

function clearUserSessionState() {
  stopWebOrderPolling();
  state.activeVipOrder = null;
  state.vipReceiptDataUrl = '';
  state.ownerData = null;
  state.ownerReceiptOrderCode = '';
  try { localStorage.removeItem(STORAGE_KEYS.vipOrder); } catch {}
  resetWebReceiptPicker();
  if ($('webOrderStatusBar')) $('webOrderStatusBar').style.display = 'none';
  if ($('ownerOrdersList')) $('ownerOrdersList').innerHTML = '';
  if ($('ownerUsersList')) $('ownerUsersList').innerHTML = '';
  if ($('ownerCodesList')) $('ownerCodesList').innerHTML = '';
}

function ensureWebVipOrderAndPoll() {
  const u = state.auth.user;
  if (!state.auth.loggedIn || !u || u.role === 'owner') return;
  if (!isValidActiveOrder(state.activeVipOrder)) {
    state.activeVipOrder = loadStoredVipOrder(u.id);
  }
  if (isValidActiveOrder(state.activeVipOrder)) {
    updatePaymentQrUi();
    startWebOrderPolling();
  } else {
    createOrRefreshWebOrder(state.selectedVipPkg.days);
  }
}

function stopWebOrderPolling() {
  if (state.vipOrderTimer) { clearInterval(state.vipOrderTimer); state.vipOrderTimer = null; }
}

function startWebOrderPolling() {
  stopWebOrderPolling();
  if (!isValidActiveOrder(state.activeVipOrder)) return;
  state.vipOrderTimer = setInterval(async () => {
    const modal = $('authModal');
    if (!modal || !modal.classList.contains('open') || !state.activeVipOrder) { stopWebOrderPolling(); return; }
    try {
      const r = await authApi('check-order', { orderCode: state.activeVipOrder.orderCode, markReported: false });
      if (r.order) {
        state.activeVipOrder = r.order;
        saveStoredVipOrder(state.auth.user?.id, r.order);
        updatePaymentQrUi();
      }
      if (r.paid) {
        const paidDays = state.activeVipOrder?.days || 30;
        stopWebOrderPolling();
        saveStoredVipOrder(state.auth.user?.id, null);
        await refreshAuthStatus();
        showToast(`🎉 Thanh toán thành công! Đã kích hoạt +${paidDays} ngày VIP!`, 'ok');
      } else if (r.order && !isValidActiveOrder(r.order)) {
        stopWebOrderPolling();
        saveStoredVipOrder(state.auth.user?.id, null);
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
    const isHeic = /heic|heif/i.test(file?.type || '') || /\.(heic|heif)$/i.test(file?.name || '');
    const objUrl = URL.createObjectURL(file);
    const img = new Image();
    const revoke = () => { try { URL.revokeObjectURL(objUrl); } catch {} };

    img.onerror = () => {
      revoke();
      reject(new Error(
        isHeic
          ? 'Trình duyệt không giải mã được ảnh HEIC này. Hãy chụp ảnh màn hình biên lai (PNG/JPG) rồi chọn lại!'
          : 'File không phải ảnh hợp lệ (hãy chọn ảnh chụp màn hình JPG/PNG/WebP).'
      ));
    };
    img.onload = () => {
      try {
        const maxDim = 760;
        let w = img.naturalWidth || img.width || 720;
        let h = img.naturalHeight || img.height || 1280;
        if (Math.max(w, h) > maxDim) {
          const r = maxDim / Math.max(w, h);
          w = Math.max(120, Math.round(w * r));
          h = Math.max(120, Math.round(h * r));
        }
        const cv = document.createElement('canvas');
        const ctx = cv.getContext('2d');
        const renderWithDim = (rw, rh, startQ) => {
          cv.width = rw;
          cv.height = rh;
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, rw, rh);
          ctx.drawImage(img, 0, 0, rw, rh);
          let q = startQ;
          let dataUrl = cv.toDataURL('image/jpeg', q);
          while (dataUrl.length > 240000 && q > 0.35) {
            q = Math.max(0.35, Number((q - 0.1).toFixed(2)));
            dataUrl = cv.toDataURL('image/jpeg', q);
          }
          return dataUrl;
        };

        let out = renderWithDim(w, h, 0.72);
        // Dimension-shrinking fallback loop for high-detail screenshots that stay > 240k chars
        while (out.length > 240000 && Math.max(w, h) > 260) {
          w = Math.max(160, Math.round(w * 0.78));
          h = Math.max(160, Math.round(h * 0.78));
          out = renderWithDim(w, h, 0.62);
        }
        if (out.length > 255000) {
          throw new Error('Ảnh biên lai vẫn quá nặng sau khi nén. Hãy cắt gọn phần biên lai rồi chọn lại!');
        }
        resolve(out);
      } catch (err) {
        reject(err);
      } finally {
        revoke();
      }
    };
    img.src = objUrl;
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
      saveStoredVipOrder(state.auth.user?.id, r.order);
      if (r.paymentInfo) state.auth.paymentInfo = r.paymentInfo;
      updatePaymentQrUi();
      startWebOrderPolling();
      return;
    }
    if (r.error) showToast(r.error, 'err');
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

    const vipExpLabel = u.vipFrozen
      ? '❄️ Đang đóng băng bảo lưu'
      : (u.vipExpiresAt ? `đến ${fmtOwnerDate(u.vipExpiresAt)}` : 'đang kích hoạt');
    const remToday = u.remainingToday ?? 2;
    const vipText = isOwner
      ? '👑 Chủ sở hữu (Toàn quyền · Không giới hạn)'
      : (isVip
        ? `💎 VIP ${vipExpLabel}`
        : `🆓 Tài khoản Free — còn ${remToday} lượt hôm nay (≤60s/video)`);

    $('accountInfoCard').innerHTML =
      `<div style="font-weight:800; font-size:15px; margin-bottom:4px;">${isOwner ? '👑' : '👤'} ${escapeHtml(u.username)}</div>` +
      `<div style="font-size:12.5px; color:var(--muted);">${escapeHtml(vipText)}</div>`;

    if (!isOwner) {
      if (!isValidActiveOrder(state.activeVipOrder)) {
        state.activeVipOrder = loadStoredVipOrder(u.id);
      }
      updatePaymentQrUi();
      if ($('webReferralBox')) {
        const rc = String(u.referralCode || '').trim();
        if ($('inpWebMyRef')) $('inpWebMyRef').value = rc || 'Đang tạo...';
        const rHours = (typeof u.referralBonusHours === 'number') ? u.referralBonusHours : (Number(u.referralBonusDays || 0) * 24);
        if ($('lblWebRefStats')) $('lblWebRefStats').textContent = `Đã mời: ${Number(u.referralCount || 0)} · +${rHours} giờ VIP`;
        if ($('webApplyRefRow')) $('webApplyRefRow').style.display = !u.hasReferredBy ? 'block' : 'none';
      }
    }

    if (!isVip) {
      banner.style.display = 'block';
      bText.innerHTML = `<strong>🆓 Free:</strong> còn <strong>${escapeHtml(remToday)}</strong> lượt/ngày (≤60s). Nhập Key VIP để mở không giới hạn!`;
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
  const prevUid = state.auth.user?.id || '';
  try {
    const res = await authApi('status');
    state.auth = {
      configured: res.configured !== false,
      loggedIn: Boolean(res.loggedIn),
      user: res.user || null,
      paymentInfo: res.paymentInfo || state.auth.paymentInfo || null,
    };
    if (!state.auth.loggedIn && getAuthToken()) saveAuthToken('');
    if (!state.auth.loggedIn || (prevUid && state.auth.user?.id && prevUid !== state.auth.user.id)) {
      clearUserSessionState();
    }
  } catch {
    state.auth = { configured: false, loggedIn: false, user: null, paymentInfo: null };
  }
  updateAuthUi();
  emitStudioEvent('vl:auth-changed', { loggedIn: state.auth.loggedIn, user: state.auth.user });
}

// ===== OWNER ADMIN PANEL (WEB) =====
function fmtOwnerDate(iso) {
  if (!iso) return '—';
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    const vn = new Date(d.getTime() + 7 * 3600 * 1000);
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(vn.getUTCHours())}:${pad(vn.getUTCMinutes())} · ${pad(vn.getUTCDate())}/${pad(vn.getUTCMonth() + 1)}/${vn.getUTCFullYear()}`;
  } catch { return String(iso); }
}
function fmtOwnerDateOnly(dateStr) {
  if (!dateStr) return '';
  const m = String(dateStr).match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : String(dateStr);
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
    const isFrozen = Boolean(u.vip_frozen_at && Number(u.vip_frozen_remaining_sec) > 0);
    const badge = isOwner
      ? '👑 Owner'
      : (isFrozen ? '❄️ VIP Bảo lưu' : (u.role === 'vip' ? (u.vip_source === 'event' ? '🎁 VIP Event' : '💎 VIP Mua') : '🆓 Free'));
    const totalVids = Number(u.total_videos ?? u.used_today ?? 0);
    const todayVids = Number(u.used_today || 0);
    const lastExp = u.last_export_date ? ` · Gần nhất: ${fmtOwnerDateOnly(u.last_export_date)}` : '';
    const subEmail = isOwner ? 'Chủ sở hữu' : (u.email || '');
    const actions = isOwner ? '' : `
      <div class="row" style="gap:5px; margin-top:6px;">
        <button type="button" class="btn btn-sm btn-accent" data-uact="grant_vip" data-uid="${u.id}">+30d VIP</button>
        <button type="button" class="btn btn-sm" data-uact="reset_device" data-uid="${u.id}">🔓 Đổi máy</button>
        <button type="button" class="btn btn-sm" data-uact="reset_password" data-uid="${u.id}" data-uname="${escapeHtml(u.username)}">🔑 Đặt lại MK</button>
        ${u.role === 'vip' ? `<button type="button" class="btn btn-sm btn-danger" data-uact="revoke_vip" data-uid="${u.id}">Gỡ VIP</button>` : ''}
        <button type="button" class="btn btn-sm ${u.is_banned ? 'btn-success' : 'btn-danger'}" data-uact="${u.is_banned ? 'unban' : 'ban'}" data-uid="${u.id}">${u.is_banned ? 'Mở khóa' : 'Khóa'}</button>
      </div>
    `;
    const refCnt = Number(u.referral_count || 0);
    const refTag = u.referral_code ? ` · 🎁 ${escapeHtml(u.referral_code)}${refCnt > 0 ? ` (${refCnt})` : ''}` : '';
    return `
      <div class="soft-group" style="padding:9px 10px; margin-bottom:7px;">
        <div class="row" style="justify-content:space-between; flex-wrap:nowrap;">
          <strong style="font-size:13px;">${escapeHtml(u.username)} ${u.is_banned ? '🚫' : ''}</strong>
          <span class="sum-pill" style="font-size:11px;">${badge}</span>
        </div>
        ${subEmail ? `<div style="font-size:11px; color:var(--muted); margin-top:2px;">${escapeHtml(subEmail)}</div>` : ''}
        <div style="font-size:11.5px; margin-top:2px;">🎬 Đã tạo: <strong style="color:var(--success);">${totalVids} video</strong> <span style="color:var(--muted);">(Hôm nay: ${todayVids}${escapeHtml(lastExp)})</span></div>
        <div style="font-size:10.5px; color:var(--muted); margin-top:1px;">🕒 Tạo TK: <strong>${escapeHtml(fmtOwnerDate(u.created_at))}</strong>${refTag}</div>
        ${actions}
      </div>
    `;
  }).join('');

  listEl.querySelectorAll('[data-uact]').forEach((btn) => {
    btn.onclick = async () => {
      const uid = btn.dataset.uid;
      const act = btn.dataset.uact;
      if (act === 'reset_password') {
        const uname = btn.dataset.uname || 'khách';
        if (!confirm(`Đặt lại mật khẩu mới cho "${uname}"?`)) return;
        btn.disabled = true;
        try {
          const r = await authApi('owner-reset-password', { userId: uid, newPassword: '' });
          if (!r.ok) throw new Error(r.error || 'Không đặt lại được mật khẩu');
          const msg = `Tài khoản: ${r.username || uname}\nMật khẩu tạm: ${r.tempPassword}\n(Hãy đổi lại sau khi đăng nhập)`;
          copyTextSafe(msg, `🔑 Đã cấp MK mới cho ${uname}: ${r.tempPassword}`);
          alert(`✅ Đã đặt lại mật khẩu & copy sẵn!\n\n${msg}`);
        } catch (e) { showToast(e.message, 'err'); }
        finally { btn.disabled = false; }
        return;
      }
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
    const isRedeemed = Boolean(c.redeemed_at || c.redeemed_by_username);
    const used = Boolean(isRedeemed || c.is_revoked);
    const tag = c.is_revoked
      ? '🚫 Đã hủy'
      : (c.is_public
        ? `📢 Chung (${c.redeem_count || 0} lượt)`
        : (isRedeemed
          ? (c.redeemed_by_username ? `✅ ${c.redeemed_by_username}` : '✅ Đã dùng')
          : (c.key_type === 'event' ? '🎁 Event' : '💳 Chưa dùng')));
    return `
      <div class="soft-group" style="padding:8px 10px; margin-bottom:6px;">
        <div class="row" style="justify-content:space-between; flex-wrap:nowrap;">
          <code style="font-weight:800; font-size:13px;">${escapeHtml(c.code)}</code>
          <span class="sum-pill" style="font-size:10.5px;">${escapeHtml(tag)} · ${Number(c.days || 0)}d</span>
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
          <span class="sum-pill" style="font-size:10.5px;">${escapeHtml(tag)}${o.has_receipt ? ' · 📸' : ''}</span>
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
        <div class="soft-group" style="text-align:center; padding:8px; margin:0;"><div style="font-size:16px; font-weight:800; color:var(--success);">${st.exportsTotal ?? st.exportsToday ?? 0}<small style="font-size:10.5px; color:var(--muted);"> (+${st.exportsToday ?? 0})</small></div><div style="font-size:11px; color:var(--muted);">Tổng VD (H.nay)</div></div>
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

function isGroqActiveCfg() {
  return Boolean(state.cfg.groqEnabled) && parseApiKeys(state.cfg.groqApiKey, 'groq').length > 0;
}

function updateKeyPill() {
  const hasGem = parseApiKeys(state.cfg.geminiApiKey, 'gemini').length > 0;
  const qOn = isGroqActiveCfg();
  const qPrio = qOn && state.cfg.groqMode === 'priority';
  const pill = $('btnOpenKey');
  if (hasGem && qOn) {
    pill.className = 'key-pill ok';
    pill.textContent = qPrio ? '⚡+✨ Siêu tốc' : '✨+🛡️ Key OK';
  } else if (hasGem) {
    pill.className = 'key-pill ok';
    pill.textContent = '✨ Gemini OK';
  } else if (qOn) {
    pill.className = 'key-pill ok';
    pill.textContent = '⚡ Groq phụ';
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

function applySyncedTimingsToCues(cues, timingMap) {
  if (!Array.isArray(cues) || !timingMap || !timingMap.size) return cues || [];
  return cues.map((c, idx) => {
    const t = timingMap.get(idx);
    if (!t || !Number.isFinite(t.start) || !Number.isFinite(t.end) || t.end <= t.start + 0.05) return c;
    return { ...c, start: t.start, end: t.end };
  });
}

function buildDrawOpts(previewSample = false, overrideCues = null) {
  const baseCues = Array.isArray(overrideCues) ? overrideCues : state.lastCues;
  const cues = baseCues.length
    ? (state.cfg.autoCompact ? compactCues(baseCues, state.cfg.subMaxLines, state.videoHeight >= state.videoWidth) : baseCues)
    : (previewSample ? [{ start: 0, end: 99999, text: 'Phụ đề {{tiếng Việt}} sẽ hiển thị cực nét ở đây!' }] : []);
  return {
    mirror: state.cfg.mirror,
    zoom: state.cfg.zoom || 1.0,
    antiReupLevel: state.cfg.antiReupLevel || 'off',
    colorFx: state.cfg.colorFx || 'off',
    canvas916: Boolean(state.cfg.canvas916),
    canvas916Bg: state.cfg.canvas916Bg || 'blur',
    hookEnabled: Boolean(state.cfg.hookEnabled),
    hookText: String(state.cfg.hookText || '').trim(),
    hookStyle: state.cfg.hookStyle || 'yellow',
    hookPos: state.cfg.hookPos || 'top',
    hookSizePct: Number(state.cfg.hookSizePct || 100),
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
    karaokeEnabled: Boolean(state.cfg.karaokeEnabled),
    karaokeColor: state.cfg.karaokeColor || '#FFE600',
    viralTemplate: state.cfg.viralTemplate || 'classic',
    viralHighlight: state.cfg.viralHighlight !== false,
    viralAutoEmoji: Boolean(state.cfg.viralAutoEmoji),
    bilingualEnabled: Boolean(state.cfg.bilingualEnabled),
    bilingualPos: state.cfg.bilingualPos || 'top',
    bilingualColor: state.cfg.bilingualColor || '#E2E8F0',
    autoSplitEnabled: Boolean(state.cfg.autoSplitEnabled),
    splitPartSec: Number(state.cfg.splitPartSec || 60),
    splitPrefix: state.cfg.splitPrefix || 'Phần ',
    outroEnabled: Boolean(state.cfg.outroEnabled),
    outroSec: Number(state.cfg.outroSec || 3.5),
    outroText: String(state.cfg.outroText || '').trim(),
    outroSubText: String(state.cfg.outroSubText || '').trim(),
    outroImg: state.outroImg,
    srcDurationSec: Number(state.videoDuration || 0),
    wmEnabled: state.cfg.wmEnabled,
    wmText: state.cfg.wmText.trim(),
    wmSize: state.cfg.wmSize,
    wmOpacity: state.cfg.wmOpacity,
    logo: { ...DEFAULT_CFG.logo, ...(state.cfg.logo || {}) },
    frame: { ...DEFAULT_CFG.frame, ...(state.cfg.frame || {}) },
    logoImg: state.logoImg,
    cues,
  };
}

function renderPreviewCanvas() {
  const video = $('sourceVideo');
  const canvas = $('previewCanvas');
  if (!state.videoWidth || !video.readyState) return;

  const maxPreview = isPcStudioMode() ? 960 : 640;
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
  state.wavChunks16k = [];
  state.geminiChunks16k = [];
  state.speechIntervals = [];
  state.lastCues = [];
  state.lastSrt = '';
  state.lastTtsRawClips = [];
  clearExportedParts();
  if ($('srtCheckpointBanner')) $('srtCheckpointBanner').style.display = 'none';
  if (state.lastResultUrl && state.lastResultUrl !== state.uncutResultUrl) URL.revokeObjectURL(state.lastResultUrl);
  if (state.uncutResultUrl) URL.revokeObjectURL(state.uncutResultUrl);
  state.lastResultBlob = null;
  state.lastResultUrl = '';
  state.uncutResultBlob = null;
  state.uncutResultUrl = '';
  state.hasBeenCut = false;
  state.lastMasterAudioBuffer = null;
  state.lastExportOutDur = 0;
  if ($('btnResetCuts')) $('btnResetCuts').style.display = 'none';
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

  // Duration & RAM guidance banner (adapted for PC vs iPhone Safari)
  const notice = $('videoDurationNotice');
  const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
  const durStr = `${Math.floor(state.videoDuration / 60)}p${String(Math.round(state.videoDuration % 60)).padStart(2, '0')}s`;
  const isDesktopPc = document.body.classList.contains('is-desktop-pc');
  const targetPartSec = Math.max(120, Number(state.cfg.iosSafeSplitSec || 210));
  if (!isDesktopPc && state.videoDuration > 255) {
    notice.style.display = 'block';
    if (state.cfg.iosSafeSplit) {
      const estParts = Math.max(2, Math.round(state.videoDuration / targetPartSec));
      notice.style.borderColor = 'rgba(56,189,248,0.5)';
      notice.style.background = 'rgba(56,189,248,0.12)';
      notice.innerHTML =
        `🛡️ Video dài <strong>${durStr}</strong> (${sizeMb} MB). Đang bật <strong>Chế độ iPhone An Toàn</strong>: Dịch &amp; tạo giọng 1 lèo liền mạch (không đá câu), rồi tự tách xuất <strong>${estParts} phần</strong> (~${(state.videoDuration / estParts / 60).toFixed(1)}p/phần) chống văng RAM!`;
    } else {
      notice.style.borderColor = '';
      notice.style.background = '';
      notice.innerHTML =
        `⚠️ Video dài <strong>${durStr}</strong> (${sizeMb} MB). Trên iPhone 3–4GB RAM nên bật <strong>"Xuất tách phần an toàn"</strong> ở tab Nhạc &amp; Xuất để tránh Safari đóng tab giữa chừng!`;
    }
  } else if (isDesktopPc && state.videoDuration > 600) {
    notice.style.display = 'block';
    notice.style.borderColor = '';
    notice.style.background = '';
    notice.innerHTML =
      `💡 Video dài <strong>${durStr}</strong> (${sizeMb} MB). Trên PC đã tự kích hoạt Groq chia khúc 4p — xuất liền 1 file MP4 mượt mà (nên chọn <strong>720p</strong> và giữ mở tab)!`;
  } else {
    notice.style.display = 'block';
    notice.style.borderColor = 'rgba(16,185,129,0.45)';
    notice.style.background = 'rgba(16,185,129,0.1)';
    notice.innerHTML =
      `✅ Đã nạp <strong>${escapeHtml(label || file.name || 'Video')}</strong> · ${state.videoWidth}×${state.videoHeight} · <strong>${durStr}</strong> (${sizeMb} MB) — Chuẩn mượt!`;
  }

  checkAndShowSrtCheckpoint(file, state.videoDuration);
  renderQuickSummary();
  emitStudioEvent('vl:video-loaded', {
    file,
    name: label || file.name || 'Video',
    duration: state.videoDuration,
    width: state.videoWidth,
    height: state.videoHeight,
  });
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
  if (state.auth.configured && !state.auth.loggedIn) {
    showToast('Vui lòng đăng nhập tài khoản trước để nghe thử giọng đọc!', 'err');
    openModal('authModal');
    return;
  }
  if (voiceId.startsWith('gemini:') && !parseApiKeys(state.cfg.geminiApiKey, 'gemini').length) {
    showToast('Nhập Gemini API Key miễn phí ở nút 🔑 Key để nghe giọng Gemini AI!', 'err');
    openModal('keyModal');
    return;
  }
  // Unlock Web Audio synchronously inside tap gesture for iOS Safari autoplay policy
  const audio = $('previewTtsAudio');
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) {
      if (!sharedExportAudioCtx || sharedExportAudioCtx.state === 'closed') sharedExportAudioCtx = new AC();
      if (sharedExportAudioCtx.state === 'suspended') sharedExportAudioCtx.resume().catch(() => {});
    }
  } catch {}

  const origTxt = btnEl?.textContent || '';
  if (btnEl) { btnEl.disabled = true; btnEl.textContent = '⏳'; }
  try {
    const { blob, provider } = await synthesizeSingleTts({
      text: v.sample,
      voice: voiceId,
      rate: state.cfg.dubSpeed,
      geminiKey: state.cfg.geminiApiKey,
    });
    if (audio.dataset.url) URL.revokeObjectURL(audio.dataset.url);
    const url = URL.createObjectURL(blob);
    audio.dataset.url = url;
    audio.src = url;
    audio.load();
    try {
      await audio.play();
    } catch {
      // Fallback to unlocked Web Audio API if iOS Safari blocks <audio>.play() after network await
      if (sharedExportAudioCtx && sharedExportAudioCtx.state !== 'closed') {
        const ab = await blob.arrayBuffer();
        const buf = await sharedExportAudioCtx.decodeAudioData(ab);
        const src = sharedExportAudioCtx.createBufferSource();
        src.buffer = buf;
        src.connect(sharedExportAudioCtx.destination);
        src.start(0);
      } else {
        throw new Error('Safari chặn phát âm thanh tự động — bấm lại nút Nghe 1 lần nữa nhé!');
      }
    }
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
  const resolved = resolvePublicAssetUrl(path);
  if (state.bgmBufferCache.has(resolved)) return state.bgmBufferCache.get(resolved);
  const r = await fetch(resolved);
  if (!r.ok) return null;
  const blob = await r.blob();
  const decoded = await decodeMediaAudio(blob);
  if (decoded) state.bgmBufferCache.set(resolved, decoded);
  return decoded;
}

// ===== MAIN PIPELINE (TRANSLATE -> TTS -> MIX -> EXPORT MP4) =====
function setProgress(pct, msg) {
  $('progressCard').style.display = 'block';
  $('progressFill').style.width = `${Math.max(2, Math.min(100, pct))}%`;
  $('progressMsg').textContent = msg;
  emitStudioEvent('vl:progress', { pct, msg });
}

function showError(msg) {
  let cleanMsg = String(msg || 'Đã xảy ra lỗi không xác định.');
  const low = cleanMsg.toLowerCase().trim();
  if (low === 'load failed' || low === 'failed to fetch' || low === 'typeerror: load failed' || low === 'typeerror: failed to fetch') {
    cleanMsg = 'Mất kết nối mạng (trình duyệt ngắt phiên cũ). Hãy bấm tải lại trang (🔄) hoặc kiểm tra mạng rồi bấm xuất lại!';
  }
  $('errorCard').style.display = 'block';
  $('errorText').textContent = cleanMsg;
  emitStudioEvent('vl:export-error', { message: cleanMsg });
}

// ===== v7.5.9 SRT CHECKPOINT + SMART SAFE-SPLIT HELPERS (iPhone 10+ Min RAM Protection) =====
function fmtClockShort(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

function getVideoCheckpointSig(file, dur) {
  if (!file) return '';
  return `${file.name || 'video'}|${file.size || 0}|${Math.round(Number(dur) || 0)}`;
}

function saveSrtCheckpoint(cues, srt) {
  try {
    if (!state.videoFile || !cues?.length || !srt) return;
    const payload = JSON.stringify({
      sig: getVideoCheckpointSig(state.videoFile, state.videoDuration),
      name: state.videoFile.name || 'Video',
      cues: cues.map((c) => ({ start: c.start, end: c.end, text: c.text, orig: c.orig || '' })),
      srt,
      savedAt: Date.now(),
    });
    if (payload.length < 350_000) {
      localStorage.setItem(STORAGE_KEYS.srtCheckpoint, payload);
    }
  } catch {}
}

function checkAndShowSrtCheckpoint(file, dur) {
  const banner = $('srtCheckpointBanner');
  if (!banner) return;
  banner.style.display = 'none';
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.srtCheckpoint);
    if (!raw) return;
    const ck = JSON.parse(raw);
    if (!ck || !ck.sig || ck.sig !== getVideoCheckpointSig(file, dur) || !Array.isArray(ck.cues) || !ck.cues.length) return;
    const ageMin = Math.max(1, Math.round((Date.now() - (ck.savedAt || Date.now())) / 60000));
    $('srtCheckpointMsg').textContent = `♻️ Tìm thấy bản dịch SRT đã lưu (${ck.cues.length} câu · ${ageMin} phút trước) cho video này — bấm để dùng lại không cần đợi AI dịch lại!`;
    banner.style.display = 'block';
  } catch {}
}

function clearExportedParts() {
  for (const p of (state.exportedParts || [])) {
    if (p?.url && p.url !== state.lastResultUrl && p.url !== state.uncutResultUrl) {
      try { URL.revokeObjectURL(p.url); } catch {}
    }
  }
  state.exportedParts = [];
  state.activePartIdx = -1;
  if ($('multiPartsBox')) $('multiPartsBox').style.display = 'none';
  if ($('multiPartsList')) $('multiPartsList').innerHTML = '';
}

/**
 * Split long video cleanly at silent gaps between spoken cues (NEVER cuts mid-word or mid-sentence!).
 * Only the final part appends outroSec.
 */
function computeSmartSplitParts(videoDur, cues, targetPartSec = 210, outroSec = 0) {
  const dur = Math.max(1, Number(videoDur) || 1);
  const segTarget = Math.max(120, Number(targetPartSec) || 210);
  const numParts = Math.max(2, Math.round(dur / segTarget));
  const sorted = (cues || []).slice().sort((a, b) => a.start - b.start);

  const cuts = [0];
  for (let i = 1; i < numParts; i++) {
    const ideal = (dur * i) / numParts;
    let bestT = ideal;
    let bestScore = -1e9;
    const searchWin = 20;
    for (let k = 0; k < sorted.length - 1; k++) {
      const gapStart = Number(sorted[k].end) || 0;
      const gapEnd = Number(sorted[k + 1].start) || 0;
      const mid = (gapStart + gapEnd) * 0.5;
      if (mid < ideal - searchWin || mid > ideal + searchWin) continue;
      if (mid <= cuts[cuts.length - 1] + 45 || mid >= dur - 30) continue;
      const gapWidth = Math.max(0, gapEnd - gapStart);
      const distPenalty = Math.abs(mid - ideal) * 0.06;
      const score = Math.min(2.5, gapWidth) * 2.0 - distPenalty;
      if (score > bestScore) {
        bestScore = score;
        bestT = gapWidth >= 0.04 ? mid : gapStart;
      }
    }
    cuts.push(Number(bestT.toFixed(2)));
  }
  cuts.push(dur);

  const parts = [];
  for (let i = 0; i < cuts.length - 1; i++) {
    const isLast = i === cuts.length - 2;
    const startSec = cuts[i];
    const endSec = isLast ? (dur + Math.max(0, outroSec)) : cuts[i + 1];
    parts.push({
      idx: i,
      total: cuts.length - 1,
      startSec,
      endSec,
      hasOutro: isLast && outroSec > 0,
      blob: null,
      url: '',
      sizeMb: '',
      engineUsed: '',
      status: 'pending',
      errMsg: '',
    });
  }
  return parts;
}

async function savePartBlob(part, preferShare = true) {
  if (!part?.blob) return;
  const baseName = (state.videoFile?.name || 'VanLinh_Auto').replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_\u00C0-\u024F\u1E00-\u1EFF-]+/g, '_').slice(0, 32);
  const filename = `${baseName}_Phan${part.idx + 1}_${part.total}.mp4`;
  if (preferShare && isIosDevice()) {
    const file = new File([part.blob], filename, { type: part.blob.type || 'video/mp4' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: `Van Linh AuTo — Phần ${part.idx + 1}/${part.total}` });
        showToast(`✅ Đã mở bảng Chia sẻ Phần ${part.idx + 1}/${part.total} — chọn "Lưu video"!`, 'ok');
        return;
      } catch (e) {
        if (e?.name === 'AbortError') return;
      }
    }
  }
  const a = document.createElement('a');
  a.href = part.url || URL.createObjectURL(part.blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  showToast(`⬇️ Đang tải Phần ${part.idx + 1}/${part.total} (${part.sizeMb} MB)!`, 'ok');
}

function previewExportedPart(partIdx) {
  const part = state.exportedParts?.[partIdx];
  if (!part?.url) return;
  state.activePartIdx = partIdx;
  state.lastResultBlob = part.blob;
  state.lastResultUrl = part.url;
  state.lastResultExt = 'mp4';
  const rv = $('resultVideo');
  rv.muted = false;
  rv.volume = 1.0;
  rv.src = part.url;
  rv.load();
  $('resultMeta').textContent = `Phần ${part.idx + 1}/${part.total} (${fmtClockShort(part.startSec)}–${fmtClockShort(part.endSec)}) · ${part.sizeMb} MB · ${part.engineUsed}`;
  renderMultiPartsShelf();
}

function renderMultiPartsShelf() {
  const box = $('multiPartsBox');
  const list = $('multiPartsList');
  if (!box || !list) return;
  const parts = state.exportedParts || [];
  if (parts.length <= 1) {
    box.style.display = 'none';
    return;
  }
  box.style.display = 'block';
  const doneCount = parts.filter((p) => p.status === 'done').length;
  if ($('multiPartsSummary')) {
    $('multiPartsSummary').textContent = `Xong ${doneCount}/${parts.length} phần`;
  }
  list.innerHTML = '';
  const ios = isIosDevice();
  parts.forEach((p, idx) => {
    const row = document.createElement('div');
    const isActive = idx === state.activePartIdx;
    row.style.cssText = `padding:8px 9px; border-radius:11px; border:1px solid ${isActive ? 'var(--success)' : 'var(--border)'}; background:${isActive ? 'rgba(16,185,129,0.14)' : 'rgba(15,23,42,0.45)'};`;
    const rangeTxt = `${fmtClockShort(p.startSec)} – ${fmtClockShort(p.endSec)}`;
    let statusBadge = '<span style="color:var(--muted);">⏸️ Chờ xuất...</span>';
    if (p.status === 'running') statusBadge = '<span style="color:var(--accent); font-weight:700;">⏳ Đang xuất MP4...</span>';
    else if (p.status === 'done') statusBadge = `<span style="color:var(--success); font-weight:700;">✅ ${p.sizeMb} MB</span>`;
    else if (p.status === 'error') statusBadge = `<span style="color:#f87171; font-weight:700;">⚠️ ${escapeHtml((p.errMsg || 'Lỗi').slice(0, 48))}</span>`;

    row.innerHTML = `
      <div class="row" style="justify-content:space-between; margin-bottom:${p.status === 'done' || p.status === 'error' ? '6px' : '0'};">
        <span style="font-size:12.5px; font-weight:800;">🎬 Phần ${idx + 1}/${p.total} <span style="font-weight:500; color:var(--muted);">(${rangeTxt})</span></span>
        <span style="font-size:11.5px;">${statusBadge}</span>
      </div>
    `;
    if (p.status === 'done' || p.status === 'error') {
      const actions = document.createElement('div');
      actions.className = 'row';
      actions.style.gap = '6px';
      if (p.status === 'done') {
        const btnPrev = document.createElement('button');
        btnPrev.type = 'button';
        btnPrev.className = 'btn btn-sm';
        btnPrev.textContent = isActive ? '👁️ Đang xem' : '▶️ Xem';
        btnPrev.onclick = () => previewExportedPart(idx);
        actions.appendChild(btnPrev);

        if (ios) {
          const btnSave = document.createElement('button');
          btnSave.type = 'button';
          btnSave.className = 'btn btn-sm btn-success grow';
          btnSave.textContent = `📤 Lưu Ảnh P${idx + 1}`;
          btnSave.onclick = () => savePartBlob(p, true);
          actions.appendChild(btnSave);
        }
        const btnDl = document.createElement('button');
        btnDl.type = 'button';
        btnDl.className = ios ? 'btn btn-sm btn-primary' : 'btn btn-sm btn-primary grow';
        btnDl.textContent = ios ? '⬇️ MP4' : `⬇️ Tải Phần ${idx + 1}`;
        btnDl.onclick = () => savePartBlob(p, false);
        actions.appendChild(btnDl);
      }
      const btnRe = document.createElement('button');
      btnRe.type = 'button';
      btnRe.className = 'btn btn-sm btn-accent';
      btnRe.textContent = p.status === 'error' ? `🔁 Thử lại Phần ${idx + 1}` : '🔁';
      btnRe.title = `Xuất lại riêng Phần ${idx + 1}`;
      btnRe.onclick = () => reExportSinglePart(idx);
      actions.appendChild(btnRe);
      row.appendChild(actions);
    }
    list.appendChild(row);
  });
}

async function reExportSinglePart(partIdx) {
  if (state.busy) {
    showToast('Đang xuất video, vui lòng đợi xong hoặc bấm Dừng trước!', 'err');
    return;
  }
  const part = state.exportedParts?.[partIdx];
  if (!part || !state.videoFile) return;
  state.busy = true;
  state.abortCtrl = new AbortController();
  const signal = state.abortCtrl.signal;
  $('btnGo').disabled = true;
  $('btnQuickRedo').disabled = true;
  $('btnReRenderSrt').disabled = true;
  part.status = 'running';
  part.errMsg = '';
  renderMultiPartsShelf();
  startIosAudioKeepAlive();
  try {
    const bgmBuffer = await loadSelectedBgmBuffer();
    if (state.cfg.origVol > 0 && !state.origAudioBuffer) {
      setProgress(15, '🎧 Đang nạp lại âm thanh gốc...');
      state.origAudioBuffer = await decodeMediaAudio(state.videoFile);
    }
    if (state.cfg.dubEnabled && (!state.lastTtsRawClips || !state.lastTtsRawClips.length) && state.lastCues.length) {
      const segEntries = [];
      state.lastCues.forEach((c, origIdx) => {
        if (c.start >= part.startSec - 0.15 && c.start < part.endSec - 0.05) {
          segEntries.push({ cue: c, origIdx });
        }
      });
      if (segEntries.length) {
        setProgress(25, `🎙️ Đang tạo giọng riêng cho Phần ${partIdx + 1}/${part.total}...`);
        const rawPart = await synthesizeAllCuesRaw({
          cues: segEntries.map((e) => e.cue),
          voice: state.cfg.dubVoice,
          speed: state.cfg.dubSpeed,
          geminiKey: state.cfg.geminiApiKey,
          multiSpeaker: Boolean(state.cfg.multiSpeaker),
          maleVoice: state.cfg.maleVoice || 'studio_nam',
          femaleVoice: state.cfg.femaleVoice || 'vi-VN-HoaiMyNeural',
          onProgress: (pct, msg) => setProgress(20 + Math.round(((pct - 52) / 18) * 30), msg),
          signal,
        });
        rawPart.forEach((clip) => {
          const mapped = segEntries[clip.cueIdx];
          if (mapped) clip.cueIdx = mapped.origIdx;
        });
        state.lastTtsRawClips = rawPart;
      }
    }
    const targetSr = isIosDevice() ? 32000 : 48000;
    const partSfxEvents = planSfxEventsFromCues(state.lastCues, { enabled: Boolean(state.cfg.autoSfx) });
    const partSfxBuffers = partSfxEvents.length ? await loadSfxBuffersForEvents(partSfxEvents, sharedExportAudioCtx) : null;
    setProgress(55, `🎚️ Đang trộn âm thanh Phần ${partIdx + 1}/${part.total}...`);
    let partTimingMap = null;
    let segAudio = await mixSegmentAudio({
      origBuffer: state.cfg.origVol > 0 ? state.origAudioBuffer : null,
      ttsRawClips: state.lastTtsRawClips,
      bgmBuffer,
      sfxEvents: partSfxEvents,
      sfxBuffers: partSfxBuffers,
      sfxVol: (Number(state.cfg.sfxVol ?? 65)) / 100,
      segStartSec: part.startSec,
      segEndSec: part.endSec,
      origVol: state.cfg.origVol / 100,
      bgmVol: state.cfg.bgmPath !== 'none' ? state.cfg.bgmVol / 100 : 0,
      dubEnabled: state.cfg.dubEnabled,
      dubSpeed: state.cfg.dubSpeed,
      sampleRate: targetSr,
      audioCtx: sharedExportAudioCtx,
      onCueTimings: (m) => { partTimingMap = m; },
      signal,
    });
    const partDur = Math.max(0.5, part.endSec - part.startSec);
    const partSyncedCues = applySyncedTimingsToCues(state.lastCues, partTimingMap);
    const partDrawOpts = { ...buildDrawOpts(false, partSyncedCues), outroEnabled: Boolean(part.hasOutro) };
    const res = await exportVideoMp4({
      videoEl: $('sourceVideo'),
      sourceFile: state.videoFile,
      masterAudioBuffer: segAudio,
      durationSec: partDur,
      quality: state.cfg.quality,
      enginePreference: state.cfg.exportEngine,
      drawOpts: partDrawOpts,
      keptIntervals: [{ srcStart: part.startSec, srcEnd: part.endSec, outStart: 0 }],
      audioCtx: sharedExportAudioCtx,
      progressBase: 60,
      progressSpan: 38,
      onProgress: (pct, msg) => setProgress(pct, `[Phần ${partIdx + 1}/${part.total}] ${msg}`),
      signal,
    });
    segAudio = null;
    if (part.url) { try { URL.revokeObjectURL(part.url); } catch {} }
    part.blob = res.blob;
    part.url = URL.createObjectURL(res.blob);
    part.sizeMb = (res.blob.size / (1024 * 1024)).toFixed(2);
    part.engineUsed = res.engineUsed;
    part.status = 'done';
    previewExportedPart(partIdx);
    setProgress(100, `✅ Đã xuất xong Phần ${partIdx + 1}/${part.total} (${part.sizeMb} MB)!`);
    showToast(`✅ Xong Phần ${partIdx + 1}/${part.total} (${part.sizeMb} MB)!`, 'ok');
  } catch (e) {
    part.status = 'error';
    part.errMsg = e?.message || String(e);
    renderMultiPartsShelf();
    if (!String(part.errMsg).includes('Đã hủy')) showError(part.errMsg);
  } finally {
    stopIosAudioKeepAlive();
    state.busy = false;
    state.abortCtrl = null;
    $('btnGo').disabled = false;
    $('btnQuickRedo').disabled = false;
    $('btnReRenderSrt').disabled = false;
  }
}

async function runPipeline({ reuseSrt = false } = {}) {
  if (state.busy) return;
  if (!state.videoFile) {
    showToast('Vui lòng chọn video trước!', 'err');
    return;
  }

  // Unlock reusable iOS Safari Web Audio (with continuous silent keep-alive!) & media playback synchronously inside the user tap gesture!
  startIosAudioKeepAlive();
  try {
    const sv = $('sourceVideo');
    if (sv && sv.readyState >= 1) {
      sv.muted = true;
      sv.play().then(() => sv.pause()).catch(() => {});
    }
  } catch {}

  const useGroq = isGroqActiveCfg();
  const geminiKeys = parseApiKeys(state.cfg.geminiApiKey, 'gemini');
  const hasGemini = geminiKeys.length > 0;
  if (!reuseSrt && !useGroq && !hasGemini) {
    const rawGem = String(state.cfg.geminiApiKey || '').trim();
    const hasInactiveGroq = parseApiKeys(state.cfg.groqApiKey, 'groq').length > 0 && !state.cfg.groqEnabled;
    showToast(
      rawGem
        ? 'Gemini API Key bạn dán không hợp lệ (phải bắt đầu bằng "AIza..." hoặc "AQ....")! Hãy dán lại Key chuẩn.'
        : (hasInactiveGroq
          ? 'Bạn chưa nhập Gemini Key và đang tắt Groq phụ! Hãy dán Gemini Key hoặc bật Groq phụ.'
          : 'Hãy nhập Gemini API Key miễn phí trước (hoặc bật Groq phụ)!'),
      'err'
    );
    openModal('keyModal');
    return;
  }
  const needsGeminiVoice = Boolean(
    state.cfg.dubEnabled && (
      state.cfg.multiSpeaker
        ? (String(state.cfg.maleVoice || '').startsWith('gemini:') || String(state.cfg.femaleVoice || '').startsWith('gemini:'))
        : String(state.cfg.dubVoice || '').startsWith('gemini:')
    )
  );
  if (needsGeminiVoice && !hasGemini) {
    showToast('Bạn đang chọn giọng Gemini AI nhưng chưa nhập Gemini API Key hợp lệ (AIza... hoặc AQ....)!', 'err');
    openModal('keyModal');
    return;
  }
  if (state.auth.configured && !state.auth.loggedIn) {
    showToast('Vui lòng đăng nhập tài khoản (miễn phí 2 video/ngày) để xuất!', 'err');
    openModal('authModal');
    return;
  }

  // Lock UI & busy flag BEFORE any await so double-taps cannot double-burn daily quota!
  state.busy = true;
  state.abortCtrl = new AbortController();
  const signal = state.abortCtrl.signal;

  $('btnGo').disabled = true;
  $('btnQuickRedo').disabled = true;
  $('btnReRenderSrt').disabled = true;
  $('errorCard').style.display = 'none';
  setProgress(5, '🔒 Đang kiểm tra API Key & xác thực lượt...');

  try {
    // Pre-verify Gemini key BEFORE consuming daily quota so invalid keys never burn free turns!
    const willNeedGeminiOnly = (!reuseSrt && hasGemini && !useGroq) || needsGeminiVoice;
    if (willNeedGeminiOnly) {
      const keyCheck = await validateGeminiKeys(geminiKeys, signal);
      if (!keyCheck.ok && keyCheck.invalid) {
        showError(keyCheck.error);
        openModal('keyModal');
        return;
      }
    }

    // Quota check with shared Supabase backend (when configured)
    if (state.auth.configured) {
      const qAction = reuseSrt ? 'redo' : 'consume';
      const qRes = await authApi(qAction, { durationSec: state.videoDuration });
      if (!qRes.ok) {
        showError(qRes.error || 'Tài khoản đã hết lượt miễn phí hôm nay hoặc cần nâng cấp VIP.');
        if (qRes.code === 'AUTH_REQUIRED') openModal('authModal');
        return;
      }
      refreshAuthStatus();
    }

    // 1. Extract 16kHz audio chunks ONLY when AI translation is needed (skip on reuseSrt to save 5-15s & 200MB RAM!)
    const needOrigAudio = state.cfg.origVol > 0;
    const needAiTranslate = !reuseSrt || !state.lastCues.length;
    if (needAiTranslate && !state.wavBlob16k && !(state.wavChunks16k && state.wavChunks16k.length)) {
      const { wavBlob, wavChunks, geminiChunks, speechIntervals, origBuffer } = await extractAudio16kWav(state.videoFile, setProgress, {
        keepOrigBuffer: needOrigAudio,
        chunkSec: 240,
      });
      state.wavBlob16k = wavBlob;
      state.wavChunks16k = wavChunks || [];
      state.geminiChunks16k = geminiChunks || [];
      state.speechIntervals = speechIntervals || [];
      state.origAudioBuffer = origBuffer;
    } else if (needOrigAudio && !state.origAudioBuffer) {
      setProgress(10, '🎧 Đang nạp lại âm thanh gốc của video...');
      state.origAudioBuffer = await decodeMediaAudio(state.videoFile);
    }

    // 2. Continuous 1-Pass AI Translation across ENTIRE video (so pronouns & names NEVER contradict!)
    let cues = state.lastCues;
    if (!reuseSrt || !cues.length) {
      const canVisionOnly = Boolean(state.cfg.preferVision && hasGemini);
      if (!state.wavBlob16k && !(state.wavChunks16k && state.wavChunks16k.length) && !canVisionOnly) {
        throw new Error('Video không có âm thanh để AI nghe chép. Hãy chọn video có tiếng, hoặc bật "Đọc thêm chữ trên hình (Gemini Vision)" + nhập Gemini Key!');
      }
      const groqFirst = Boolean(useGroq && state.cfg.groqMode === 'priority' && !canVisionOnly && (state.wavBlob16k || state.wavChunks16k?.length));
      const v8AiOpts = {
        autoSfx: Boolean(state.cfg.autoSfx),
        viralHighlight: Boolean(state.cfg.viralHighlight !== false && (state.cfg.viralTemplate || 'classic') !== 'classic'),
        viralAutoEmoji: Boolean(state.cfg.viralAutoEmoji),
        seriesMemory: state.activeSeriesMemory || null,
      };
      let aiRes;
      if (groqFirst) {
        try {
          aiRes = await translateWithGroq({
            wavBlob: state.wavBlob16k,
            wavChunks: state.wavChunks16k,
            videoEl: $('sourceVideo'),
            durationSec: state.videoDuration,
            groqApiKey: state.cfg.groqApiKey,
            geminiApiKey: state.cfg.geminiApiKey,
            styles: state.cfg.styles,
            glossary: state.cfg.glossary || '',
            sourceLang: state.cfg.sourceLang || 'auto',
            multiSpeaker: Boolean(state.cfg.multiSpeaker),
            ...v8AiOpts,
            onProgress: setProgress,
            signal,
          });
        } catch (groqErr) {
          if (signal?.aborted || !hasGemini) throw groqErr;
          setProgress(22, 'Groq tạm bận, tự chuyển sang Gemini...');
          aiRes = await translateWithGemini({
            wavBlob: state.wavBlob16k,
            wavChunks: state.wavChunks16k,
            geminiChunks: state.geminiChunks16k,
            speechIntervals: state.speechIntervals,
            videoEl: $('sourceVideo'),
            durationSec: state.videoDuration,
            geminiApiKey: state.cfg.geminiApiKey,
            styles: state.cfg.styles,
            glossary: state.cfg.glossary || '',
            sourceLang: state.cfg.sourceLang || 'auto',
            preferVision: state.cfg.preferVision,
            multiSpeaker: Boolean(state.cfg.multiSpeaker),
            bilingual: Boolean(state.cfg.bilingualEnabled),
            ...v8AiOpts,
            onProgress: setProgress,
            signal,
          });
        }
      } else if (hasGemini) {
        try {
          aiRes = await translateWithGemini({
            wavBlob: state.wavBlob16k,
            wavChunks: state.wavChunks16k,
            geminiChunks: state.geminiChunks16k,
            speechIntervals: state.speechIntervals,
            videoEl: $('sourceVideo'),
            durationSec: state.videoDuration,
            geminiApiKey: state.cfg.geminiApiKey,
            styles: state.cfg.styles,
            glossary: state.cfg.glossary || '',
            sourceLang: state.cfg.sourceLang || 'auto',
            preferVision: state.cfg.preferVision,
            multiSpeaker: Boolean(state.cfg.multiSpeaker),
            bilingual: Boolean(state.cfg.bilingualEnabled),
            ...v8AiOpts,
            onProgress: setProgress,
            signal,
          });
        } catch (gemErr) {
          if (signal?.aborted || !useGroq || (!state.wavBlob16k && !state.wavChunks16k?.length)) throw gemErr;
          setProgress(22, 'Gemini tạm quá tải, tự chuyển sang Groq dự phòng...');
          aiRes = await translateWithGroq({
            wavBlob: state.wavBlob16k,
            wavChunks: state.wavChunks16k,
            videoEl: $('sourceVideo'),
            durationSec: state.videoDuration,
            groqApiKey: state.cfg.groqApiKey,
            geminiApiKey: '',
            styles: state.cfg.styles,
            glossary: state.cfg.glossary || '',
            sourceLang: state.cfg.sourceLang || 'auto',
            multiSpeaker: Boolean(state.cfg.multiSpeaker),
            ...v8AiOpts,
            onProgress: setProgress,
            signal,
          });
        }
      } else {
        aiRes = await translateWithGroq({
          wavBlob: state.wavBlob16k,
          wavChunks: state.wavChunks16k,
          durationSec: state.videoDuration,
          groqApiKey: state.cfg.groqApiKey,
          geminiApiKey: '',
          styles: state.cfg.styles,
          glossary: state.cfg.glossary || '',
          sourceLang: state.cfg.sourceLang || 'auto',
          multiSpeaker: Boolean(state.cfg.multiSpeaker),
          ...v8AiOpts,
          onProgress: setProgress,
          signal,
        });
      }

      // Keep complete 1-to-1 sentences for natural TTS prosody (compactCues splits ONLY visual subtitles AFTER audio sync!)
      cues = aiRes.cues;
      state.lastCues = cues;
      state.lastSrt = formatSrt(cues);
      $('txtTranslatedSrt').value = state.lastSrt;
      saveSrtCheckpoint(cues, state.lastSrt);
      emitStudioEvent('vl:cues-updated', { cues: state.lastCues, srt: state.lastSrt });
      if ($('srtCheckpointBanner')) $('srtCheckpointBanner').style.display = 'none';
      state.wavChunks16k = [];
      state.geminiChunks16k = [];
      state.speechIntervals = [];
      state.wavBlob16k = null;

      // v8.0.0 Series Memory Auto-Learning (runs asynchronously in background so it adds 0s wait!)
      if (state.activeSeriesMemory?.seriesName && cues.length >= 2) {
        const snapSeries = { ...state.activeSeriesMemory };
        extractSeriesMemoryUpdate({
          cues,
          existingMemory: snapSeries,
          geminiApiKey: state.cfg.geminiApiKey,
          groqApiKey: isGroqActiveCfg() ? state.cfg.groqApiKey : '',
          callAiJsonText,
        }).then(async (updatedMem) => {
          if (!updatedMem) return;
          const saved = await saveSeriesMemoryItem(updatedMem);
          if (saved?.item) {
            state.activeSeriesMemory = saved.item;
            emitStudioEvent('vl:series-updated', { item: saved.item, series: saved.series || [] });
          }
        }).catch(() => {});
      }
    }

    // 3. Continuous 1-Pass Vietnamese TTS -> Ultra-Light Compressed Blobs (~4MB for 10 min, zero PCM bloat!)
    let ttsRawClips = [];
    if (state.cfg.dubEnabled && cues.length) {
      setProgress(52, `🎙️ Đang tạo giọng lồng tiếng trọn bộ ${cues.length} câu...`);
      ttsRawClips = await synthesizeAllCuesRaw({
        cues,
        voice: state.cfg.dubVoice,
        speed: state.cfg.dubSpeed,
        geminiKey: state.cfg.geminiApiKey,
        multiSpeaker: Boolean(state.cfg.multiSpeaker),
        maleVoice: state.cfg.maleVoice || 'studio_nam',
        femaleVoice: state.cfg.femaleVoice || 'vi-VN-HoaiMyNeural',
        onProgress: setProgress,
        signal,
      });
    }
    state.lastTtsRawClips = ttsRawClips;
    const ttsCount = ttsRawClips.length;

    // 4. Load BGM + v8.0.0 Auto-SFX & decide: iPhone Safe-Split Export (> ~4.5m on mobile) vs Single-File Export
    const outroSec = state.cfg.outroEnabled ? Math.max(1.5, Math.min(6, Number(state.cfg.outroSec || 3.5))) : 0;
    const totalExportDur = state.videoDuration + outroSec;
    const bgmBuffer = await loadSelectedBgmBuffer();
    const sfxEvents = planSfxEventsFromCues(cues, { enabled: Boolean(state.cfg.autoSfx) });
    const sfxBuffers = sfxEvents.length ? await loadSfxBuffersForEvents(sfxEvents, sharedExportAudioCtx) : null;
    const sfxVol = (Number(state.cfg.sfxVol ?? 65)) / 100;
    const sfxBadge = sfxEvents.length ? ` · 🔊 ${sfxEvents.length} SFX` : '';
    const isDesktopPc = document.body.classList.contains('is-desktop-pc');
    const safePartSec = Math.max(120, Number(state.cfg.iosSafeSplitSec || 210));
    const useSafeSplit = Boolean(
      !isDesktopPc &&
      state.cfg.iosSafeSplit &&
      state.videoDuration >= Math.max(255, safePartSec + 45)
    );

    if (useSafeSplit) {
      // === iPHONE SAFE-SPLIT EXPORT: Translate & TTS 1-Pass -> Export Light Parts One-by-One ===
      clearExportedParts();
      const parts = computeSmartSplitParts(state.videoDuration, cues, safePartSec, outroSec);
      state.exportedParts = parts;
      const targetSr = isIosDevice() ? 32000 : 44100;
      $('resultCard').style.display = 'block';
      renderMultiPartsShelf();

      let totalBytes = 0;
      let firstPreviewed = false;
      const spanPerPart = 27 / parts.length;
      for (let pi = 0; pi < parts.length; pi++) {
        if (signal?.aborted) throw new Error('Đã hủy tác vụ.');
        const part = parts[pi];
        part.status = 'running';
        renderMultiPartsShelf();

        const basePct = 71 + Math.round(pi * spanPerPart);
        setProgress(basePct, `🎚️ [Phần ${pi + 1}/${parts.length}] Đang trộn âm thanh (${fmtClockShort(part.startSec)}–${fmtClockShort(part.endSec)})...`);
        let segTimingMap = null;
        let segAudio = await mixSegmentAudio({
          origBuffer: needOrigAudio ? state.origAudioBuffer : null,
          ttsRawClips,
          bgmBuffer,
          sfxEvents,
          sfxBuffers,
          sfxVol,
          segStartSec: part.startSec,
          segEndSec: part.endSec,
          origVol: state.cfg.origVol / 100,
          bgmVol: state.cfg.bgmPath !== 'none' ? state.cfg.bgmVol / 100 : 0,
          dubEnabled: state.cfg.dubEnabled,
          dubSpeed: state.cfg.dubSpeed,
          sampleRate: targetSr,
          audioCtx: sharedExportAudioCtx,
          onCueTimings: (m) => { segTimingMap = m; },
          signal,
        });

        const partDur = Math.max(0.5, part.endSec - part.startSec);
        const partSyncedCues = applySyncedTimingsToCues(cues, segTimingMap);
        const partDrawOpts = { ...buildDrawOpts(false, partSyncedCues), outroEnabled: Boolean(part.hasOutro) };
        try {
          const exportRes = await exportVideoMp4({
            videoEl: $('sourceVideo'),
            sourceFile: state.videoFile,
            masterAudioBuffer: segAudio,
            durationSec: partDur,
            quality: state.cfg.quality,
            enginePreference: state.cfg.exportEngine,
            drawOpts: partDrawOpts,
            keptIntervals: [{ srcStart: part.startSec, srcEnd: part.endSec, outStart: 0 }],
            audioCtx: sharedExportAudioCtx,
            progressBase: basePct + 1,
            progressSpan: Math.max(4, Math.floor(spanPerPart) - 1),
            onProgress: (pct, msg) => setProgress(pct, `[Phần ${pi + 1}/${parts.length}] ${msg}`),
            signal,
          });
          segAudio = null;
          part.blob = exportRes.blob;
          part.url = URL.createObjectURL(exportRes.blob);
          part.sizeMb = (exportRes.blob.size / (1024 * 1024)).toFixed(2);
          part.engineUsed = exportRes.engineUsed;
          part.status = 'done';
          totalBytes += exportRes.blob.size;
          if (!firstPreviewed) {
            previewExportedPart(pi);
            firstPreviewed = true;
            $('resultCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
          } else {
            renderMultiPartsShelf();
          }
          await new Promise((r) => setTimeout(r, 140));
        } catch (partErr) {
          segAudio = null;
          if (signal?.aborted || String(partErr?.message || '').includes('Đã hủy')) throw partErr;
          part.status = 'error';
          part.errMsg = partErr?.message || String(partErr);
          renderMultiPartsShelf();
        }
      }

      const doneParts = parts.filter((p) => p.status === 'done');
      if (!doneParts.length) {
        throw new Error(parts[0]?.errMsg || 'Không xuất được phần nào. Hãy thử hạ độ phân giải xuống 540p!');
      }
      state.lastMasterAudioBuffer = null;
      state.hasBeenCut = false;
      if ($('btnResetCuts')) $('btnResetCuts').style.display = 'none';
      const totalMb = (totalBytes / (1024 * 1024)).toFixed(1);
      setProgress(100, `✅ Đã xuất xong ${doneParts.length}/${parts.length} phần an toàn (Tổng ${totalMb} MB)!`);
      showToast(`🎉 Xong ${doneParts.length}/${parts.length} phần! Bấm "Lưu Ảnh P1, P2..." để lưu từng phần nhé!`, 'ok');
      return;
    }

    // === SINGLE-FILE EXPORT (100% Default on PC Windows/Mac & Short iPhone Videos) ===
    clearExportedParts();
    setProgress(70, '🎚️ Đang trộn giọng Việt + nhạc nền tự hạ tiếng...');
    const targetSampleRate = (isIosDevice() && totalExportDur > 240)
      ? 32000
      : ((sharedExportAudioCtx && sharedExportAudioCtx.sampleRate >= 44100 && sharedExportAudioCtx.sampleRate <= 48000)
        ? sharedExportAudioCtx.sampleRate
        : 48000);
    let syncedTimingMap = null;
    const masterAudioBuffer = await mixSegmentAudio({
      origBuffer: needOrigAudio ? state.origAudioBuffer : null,
      ttsRawClips,
      bgmBuffer,
      sfxEvents,
      sfxBuffers,
      sfxVol,
      segStartSec: 0,
      segEndSec: totalExportDur,
      origVol: state.cfg.origVol / 100,
      bgmVol: state.cfg.bgmPath !== 'none' ? state.cfg.bgmVol / 100 : 0,
      dubEnabled: state.cfg.dubEnabled,
      dubSpeed: state.cfg.dubSpeed,
      sampleRate: targetSampleRate,
      audioCtx: sharedExportAudioCtx,
      onCueTimings: (m) => { syncedTimingMap = m; },
      signal,
    });
    // Lock on-screen subtitle timings 1:1 to exact spoken Vietnamese voice intervals!
    if (syncedTimingMap && syncedTimingMap.size > 0) {
      cues = applySyncedTimingsToCues(cues, syncedTimingMap);
      state.lastCues = cues;
      state.lastSrt = formatSrt(cues);
      $('txtTranslatedSrt').value = state.lastSrt;
      emitStudioEvent('vl:cues-updated', { cues: state.lastCues, srt: state.lastSrt });
    }

    // 4.5 Auto Jump-Cut + v8.0.0 Smart Anti-Reup Silent-Gap 0.1s Micro-Cuts (never cuts mid-speech!)
    let exportIntervals = null;
    let effectiveExportDur = totalExportDur;
    let finalAudioBuffer = masterAudioBuffer;
    let jumpCutInfo = '';
    const combinedCuts = [];
    let totalJumpCutSec = 0;
    if (state.cfg.autoJumpCut && cues.length > 0) {
      const minGap = Math.max(0.5, Math.min(3.0, Number(state.cfg.jumpCutSec || 1.0)));
      const margin = 0.22;
      const sorted = [...cues].sort((a, b) => a.start - b.start);
      const videoEnd = state.videoDuration;
      if (sorted[0].start - margin >= minGap) {
        const cEnd = Math.max(0.1, sorted[0].start - margin);
        combinedCuts.push({ startSec: 0, endSec: cEnd });
        totalJumpCutSec += cEnd;
      }
      for (let gi = 0; gi < sorted.length - 1; gi++) {
        const g0 = sorted[gi].end + margin;
        const g1 = sorted[gi + 1].start - margin;
        if (g1 - g0 >= minGap) {
          combinedCuts.push({ startSec: g0, endSec: g1 });
          totalJumpCutSec += (g1 - g0);
        }
      }
      const lastEnd = sorted[sorted.length - 1].end + margin;
      if (videoEnd - lastEnd >= minGap) {
        combinedCuts.push({ startSec: lastEnd, endSec: videoEnd });
        totalJumpCutSec += (videoEnd - lastEnd);
      }
    }
    const shieldLevel = state.cfg.antiReupLevel || 'off';
    const shieldMicroCuts = computeSmartSilentMicroCuts(state.videoDuration, cues, shieldLevel);
    if (shieldMicroCuts.length) combinedCuts.push(...shieldMicroCuts);
    const totalCombinedCutSec = combinedCuts.reduce((acc, c) => acc + Math.max(0, c.endSec - c.startSec), 0);
    if (combinedCuts.length > 0 && totalCombinedCutSec >= 0.08 && (totalExportDur - totalCombinedCutSec) >= 2.0) {
      const { keeps, outDurationSec } = computeKeptIntervals(totalExportDur, combinedCuts);
      if (keeps.length && outDurationSec >= 1.5) {
        exportIntervals = keeps;
        effectiveExportDur = outDurationSec;
        finalAudioBuffer = sliceAudioBufferByIntervals(masterAudioBuffer, keeps, outDurationSec);
        if (totalJumpCutSec >= 0.4) jumpCutInfo += ` · ✂️ Jump-Cut -${totalJumpCutSec.toFixed(1)}s`;
        if (shieldMicroCuts.length) jumpCutInfo += ` · 🛡️ Khiên ${shieldMicroCuts.length} nhịp`;
        setProgress(72, `⚡ Đã xử lý ${combinedCuts.length} điểm cắt thông minh...`);
      }
    }
    if (sfxBadge) jumpCutInfo += sfxBadge;

    // 5. Export MP4 via WebCodecs -> Safari Hardware MP4 Fallback
    setProgress(73, '🎬 Đang xuất video MP4 trực tiếp trên máy...');
    const exportRes = await exportVideoMp4({
      videoEl: $('sourceVideo'),
      sourceFile: state.videoFile,
      masterAudioBuffer: finalAudioBuffer,
      durationSec: effectiveExportDur,
      quality: state.cfg.quality,
      enginePreference: state.cfg.exportEngine,
      drawOpts: buildDrawOpts(false),
      keptIntervals: exportIntervals,
      audioCtx: sharedExportAudioCtx,
      onProgress: setProgress,
      signal,
    });

    if (state.lastResultUrl && state.lastResultUrl !== state.uncutResultUrl) URL.revokeObjectURL(state.lastResultUrl);
    if (state.uncutResultUrl) URL.revokeObjectURL(state.uncutResultUrl);
    state.lastResultBlob = exportRes.blob;
    state.lastResultUrl = URL.createObjectURL(exportRes.blob);
    state.lastResultExt = exportRes.mimeType.includes('webm') ? 'webm' : 'mp4';
    state.uncutResultBlob = exportRes.blob;
    state.uncutResultUrl = state.lastResultUrl;
    state.hasBeenCut = Boolean(exportIntervals && exportIntervals.length > 1);
    state.lastExportOutDur = effectiveExportDur;
    state.lastMasterAudioBuffer = (effectiveExportDur <= 185 && !exportIntervals) ? finalAudioBuffer : null;
    if ($('btnResetCuts')) $('btnResetCuts').style.display = 'none';

    const rv = $('resultVideo');
    rv.muted = false;
    rv.volume = 1.0;
    rv.src = state.lastResultUrl;
    rv.load();

    const mb = (exportRes.blob.size / (1024 * 1024)).toFixed(2);
    const voiceBadge = state.cfg.dubEnabled ? `🔊 ${ttsCount} câu` : '🔇 Tắt giọng';
    $('resultMeta').textContent = `${mb} MB · ${voiceBadge}${jumpCutInfo} · ${exportRes.engineUsed}`;
    $('resultCard').style.display = 'block';
    if (typeof window._pushWebHistory === 'function') {
      window._pushWebHistory({
        name: (state.videoFile?.name || 'Video').replace(/\.[^.]+$/, '') + `.${state.lastResultExt}`,
        sizeMb: mb,
        duration: Math.round(effectiveExportDur),
        cueCount: cues.length,
        srt: state.lastSrt,
        blob: exportRes.blob,
        createdAt: Date.now(),
      });
    }
    setProgress(100, `✅ Hoàn tất! (${mb} MB — ${exportRes.engineUsed})`);
    emitStudioEvent('vl:export-done', {
      blob: exportRes.blob,
      url: state.lastResultUrl,
      ext: state.lastResultExt,
      sizeMb: mb,
      durationSec: effectiveExportDur,
      engineUsed: exportRes.engineUsed,
      sourceName: state.videoFile?.name || 'VanLinh_Auto',
    });
    const isDesktopNow = document.body.classList.contains('is-desktop-pc');
    showToast(isDesktopNow ? '🎉 Đã xuất video MP4 xong! Bấm "Lưu Video MP4" hoặc Ctrl+S để lưu!' : '🎉 Đã xuất video MP4 xong! Bấm "Lưu vào Ảnh iPhone" nhé!', 'ok');
    if (!isPcStudioMode()) $('resultCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (err) {
    const msg = err?.message || String(err);
    if (msg.includes('Đã hủy')) {
      showToast('⏹️ Đã dừng tác vụ.', '');
      emitStudioEvent('vl:export-cancelled', {});
    } else {
      showError(msg);
    }
  } finally {
    stopIosAudioKeepAlive();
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

async function downloadMp4File() {
  if (!state.lastResultUrl || !state.lastResultBlob) return;
  const baseName = (state.videoFile?.name || 'VanLinh_Auto')
    .replace(/\.[^.]+$/, '')
    .replace(/[^a-zA-Z0-9_\u00C0-\u024F\u1E00-\u1EFF-]+/g, '_')
    .slice(0, 48);
  const filename = `${baseName}_VanLinh.${state.lastResultExt}`;
  if (typeof window.VLStudio?._pcSaveBlobHook === 'function') {
    const handled = await window.VLStudio._pcSaveBlobHook(state.lastResultBlob, filename);
    if (handled) return;
  }
  const a = document.createElement('a');
  a.href = state.lastResultUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  showToast(document.body.classList.contains('is-desktop-pc') ? `⬇️ Đang tải ${filename} về Máy tính!` : '⬇️ Đang tải file MP4 về Tệp (Files)!', 'ok');
}

// ===== QUICK SUMMARY BAR =====
function renderQuickSummary() {
  const bar = $('quickSummaryBar');
  const pills = [];
  pills.push(`💬 ${state.cfg.styles.join(' + ')}`);
  pills.push(
    state.cfg.dubEnabled
      ? (state.cfg.multiSpeaker
        ? `🎭 Đa giọng Nam/Nữ ${state.cfg.dubSpeed.toFixed(2)}x`
        : `🔊 ${getVoiceMeta(state.cfg.dubVoice).label.split('(')[0].trim()} ${state.cfg.dubSpeed.toFixed(2)}x`)
      : '🔇 Không lồng tiếng'
  );
  pills.push(state.cfg.subEnabled ? `📝 Sub ${state.cfg.subSize}px` : '📝 Tắt sub');
  if (state.cfg.bgmPath !== 'none') pills.push(`🎵 BGM ${state.cfg.bgmVol}%`);
  if (state.cfg.blurEnabled) pills.push('🟨 Auto-Blur');
  if (state.cfg.colorFx && state.cfg.colorFx !== 'off') pills.push(`🎨 ${state.cfg.colorFx}`);
  if (state.cfg.autoJumpCut) pills.push(`⚡ Jump-Cut ${state.cfg.jumpCutSec}s`);
  if (state.cfg.canvas916) pills.push(state.cfg.canvas916Bg === 'black' ? '📱 9:16 Đen' : '📱 9:16 Blur');
  if (state.cfg.logo?.enabled) {
    const ch = String(state.cfg.logo.channelName || '').trim();
    pills.push(ch ? `🏅 ${ch}` : '🏅 Avatar Kênh');
  }
  if (state.cfg.frame?.enabled) pills.push(`🖼️ Khung ${state.cfg.frame.style || 'neon'}`);
  if (state.cfg.wmEnabled && state.cfg.wmText.trim()) pills.push(`🏷️ ${state.cfg.wmText.trim()}`);
  pills.push(`📱 ${state.cfg.quality === 'auto' ? '720p' : state.cfg.quality}`);
  bar.innerHTML = pills.map((p) => `<span class="sum-pill">${escapeHtml(p)}</span>`).join('');
}

// ===== BIND ALL CONTROLS =====
function syncUiFromConfig() {
  const c = state.cfg;
  $('inpGroqKey').value = c.groqApiKey;
  $('inpGeminiKey').value = c.geminiApiKey;
  if ($('chkGroqEnabled')) $('chkGroqEnabled').checked = Boolean(c.groqEnabled);
  if ($('selGroqMode')) $('selGroqMode').value = c.groqMode === 'priority' ? 'priority' : 'fallback';
  if ($('groqOptBox')) $('groqOptBox').style.display = c.groqEnabled ? 'block' : 'none';
  updateKeyPill();

  const curLang = c.sourceLang || 'auto';
  document.querySelectorAll('#sourceLangGroup .chip-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.lang === curLang);
  });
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

  // v7.4.0 9:16 bg, Hook size, Channel Avatar Badge & Video Frame
  if ($('txtGlossary')) $('txtGlossary').value = c.glossary || '';
  if ($('chkCanvas916')) $('chkCanvas916').checked = Boolean(c.canvas916);
  if ($('canvas916BgOpts')) $('canvas916BgOpts').style.display = c.canvas916 ? 'block' : 'none';
  if ($('selCanvas916Bg')) $('selCanvas916Bg').value = c.canvas916Bg || 'blur';
  if ($('rngZoom')) {
    $('rngZoom').value = c.zoom || 1.0;
    if ($('lblZoom')) $('lblZoom').textContent = `${Number(c.zoom || 1.0).toFixed(2)}x`;
  }
  if ($('chkHookTitle')) {
    $('chkHookTitle').checked = Boolean(c.hookEnabled);
    if ($('hookOpts')) $('hookOpts').style.display = c.hookEnabled ? 'block' : 'none';
  }
  if ($('inpHookText')) $('inpHookText').value = c.hookText || '';
  if ($('selHookStyle')) $('selHookStyle').value = c.hookStyle || 'yellow';
  if ($('selHookPos')) $('selHookPos').value = c.hookPos || 'top';
  if ($('rngHookSize')) {
    const hs = Number(c.hookSizePct || 100);
    $('rngHookSize').value = hs;
    if ($('lblHookSize')) $('lblHookSize').textContent = `${hs}%`;
  }

  const lg = { ...DEFAULT_CFG.logo, ...(c.logo || {}) };
  if ($('chkLogo')) $('chkLogo').checked = Boolean(lg.enabled);
  if ($('logoOpts')) $('logoOpts').style.display = lg.enabled ? 'block' : 'none';
  if ($('inpLogoChannelName')) $('inpLogoChannelName').value = lg.channelName || '';
  if ($('selLogoShape')) $('selLogoShape').value = lg.shape || 'circle';
  if ($('selLogoLayout')) $('selLogoLayout').value = lg.layout || 'badge';
  if ($('selLogoRing')) $('selLogoRing').value = lg.ring || 'pink';
  if ($('selLogoCorner')) $('selLogoCorner').value = lg.corner || 'tl';
  if ($('rngLogoSize')) {
    $('rngLogoSize').value = lg.sizePct;
    if ($('lblLogoSize')) $('lblLogoSize').textContent = `${lg.sizePct}%`;
  }
  if ($('rngLogoOpacity')) {
    $('rngLogoOpacity').value = lg.opacity;
    if ($('lblLogoOpacity')) $('lblLogoOpacity').textContent = `${lg.opacity}%`;
  }
  if ($('chkLogoAnchorVideo')) $('chkLogoAnchorVideo').checked = lg.anchorToVideo !== false;
  updateLogoUiStatus();

  const fr = { ...DEFAULT_CFG.frame, ...(c.frame || {}) };
  if ($('chkVideoFrame')) $('chkVideoFrame').checked = Boolean(fr.enabled);
  if ($('videoFrameOpts')) $('videoFrameOpts').style.display = fr.enabled ? 'block' : 'none';
  if ($('selFrameStyle')) $('selFrameStyle').value = fr.style || 'neon';
  if ($('rngFrameThick')) {
    $('rngFrameThick').value = fr.thickness;
    if ($('lblFrameThick')) $('lblFrameThick').textContent = `${fr.thickness}px`;
  }
  if ($('rngFrameRadius')) {
    $('rngFrameRadius').value = fr.radius;
    if ($('lblFrameRadius')) $('lblFrameRadius').textContent = `${fr.radius}px`;
  }
  if ($('chkFrameHeader')) $('chkFrameHeader').checked = fr.showHeader !== false;
  if ($('selFrameHeaderPos')) $('selFrameHeaderPos').value = fr.headerPos || 'top';
  if ($('inpFrameChannelName')) $('inpFrameChannelName').value = fr.channelName || '';
  if ($('inpFrameSubText')) $('inpFrameSubText').value = fr.subText || '';

  if ($('chkAutoJumpCut')) $('chkAutoJumpCut').checked = Boolean(c.autoJumpCut);
  if ($('jumpCutOpts')) $('jumpCutOpts').style.display = c.autoJumpCut ? 'block' : 'none';
  if ($('selJumpCutSec')) $('selJumpCutSec').value = String(c.jumpCutSec || 1.0);
  if ($('colorFxGroup')) {
    $('colorFxGroup').querySelectorAll('.chip-btn').forEach((b) => {
      b.classList.toggle('active', (b.dataset.fx || 'off') === (c.colorFx || 'off'));
    });
  }
  updateOutroImgUiStatus();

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
    bg.addEventListener('click', (e) => { if (e.target === bg) closeModal(bg.id); });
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
    const src = state.cfg.bgmPath === 'custom' ? state.customBgmUrl : (state.cfg.bgmPath !== 'none' ? resolvePublicAssetUrl(state.cfg.bgmPath) : '');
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
  if ($('chkGroqEnabled')) {
    $('chkGroqEnabled').onchange = () => {
      if ($('groqOptBox')) $('groqOptBox').style.display = $('chkGroqEnabled').checked ? 'block' : 'none';
    };
  }
  $('btnSaveKeys').onclick = async () => {
    const rawG = $('inpGeminiKey').value.trim();
    const qEn = Boolean($('chkGroqEnabled')?.checked);
    const qMode = $('selGroqMode')?.value === 'priority' ? 'priority' : 'fallback';
    const rawQ = $('inpGroqKey').value.trim();

    const gKeys = parseApiKeys(rawG, 'gemini');
    const qKeys = parseApiKeys(rawQ, 'groq');
    const hasG = gKeys.length > 0;
    const hasQ = qKeys.length > 0;

    if (rawG && !hasG) {
      const isGroqInGem = /gsk_[0-9A-Za-z_-]{15,}/.test(rawG);
      showToast(
        isGroqInGem
          ? 'Bạn đang dán nhầm Groq Key (gsk_...) vào ô Gemini! Key Gemini bắt đầu bằng "AIza..." hoặc "AQ....".'
          : 'Gemini API Key không đúng định dạng! Key chuẩn bắt đầu bằng "AIza..." hoặc "AQ...." lấy tại aistudio.google.com/apikey.',
        'err'
      );
      return;
    }
    if (rawQ && !hasQ) {
      const isGemInGroq = /(?:AIza[0-9A-Za-z_-]{25,}|AQ\.[0-9A-Za-z._-]{25,})/.test(rawQ);
      showToast(
        isGemInGroq
          ? 'Bạn đang dán nhầm Gemini Key vào ô Groq! Key Groq phải bắt đầu bằng "gsk_...".'
          : 'Groq API Key không đúng định dạng! Key Groq chuẩn phải bắt đầu bằng "gsk_...".',
        'err'
      );
      return;
    }
    if (qEn && !hasQ) {
      showToast('Bạn đang bật Groq phụ — hãy dán ít nhất 1 Groq Key "gsk_..." (hoặc tắt công tắc Groq)!', 'err');
      return;
    }
    if (!hasG && !(qEn && hasQ)) {
      showToast('Hãy dán Gemini API Key miễn phí ("AIza..." hoặc "AQ....") trước (hoặc bật Groq phụ + dán Groq Key)!', 'err');
      return;
    }

    const btn = $('btnSaveKeys');
    const oldTxt = btn.textContent;
    if (hasG) {
      btn.disabled = true;
      btn.textContent = '⏳ Đang kiểm tra Gemini Key...';
      try {
        const chk = await validateGeminiKeys(gKeys);
        if (!chk.ok && chk.invalid) {
          showToast(chk.error, 'err');
          return;
        }
      } catch {}
      finally {
        btn.disabled = false;
        btn.textContent = oldTxt;
      }
    }

    const cleanGStr = gKeys.join('\n');
    const cleanQStr = qKeys.join('\n');
    if ($('inpGeminiKey')) $('inpGeminiKey').value = cleanGStr;
    if ($('inpGroqKey')) $('inpGroqKey').value = cleanQStr;

    state.cfg.geminiApiKey = cleanGStr;
    state.cfg.groqApiKey = cleanQStr;
    state.cfg.groqEnabled = qEn;
    state.cfg.groqMode = qMode;
    saveConfig();
    updateKeyPill();
    closeModal('keyModal');
    const msg = (hasG && qEn && hasQ)
      ? (qMode === 'priority' ? '✅ Key hợp lệ! Chạy ⚡ Ưu tiên Groq + Gemini.' : '✅ Key hợp lệ! Chạy ✨ Gemini chính + 🛡️ Groq dự phòng 429.')
      : (hasG ? `✅ Đã xác thực & lưu ${gKeys.length} Gemini API Key hợp lệ!` : '✅ Đã bật ⚡ Groq phụ trên máy!');
    showToast(msg, 'ok');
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
      clearUserSessionState();
      saveAuthToken(res.token || '');
      await refreshAuthStatus();
      closeModal('authModal');
      if (res.deviceSwitched) {
        showToast('✅ Đã tự động chuyển sang thiết bị này (đăng xuất máy cũ)!', 'ok');
      } else {
        showToast('✅ Đăng nhập thành công!', 'ok');
      }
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

  // v6.0.0 + v7.4.0 Web iPhone sync: Zoom, 9:16 Bg, Hook Title/Size, Channel Avatar Badge, Video Frame, Glossary, Presets & AI Viral Meta
  const syncWebV6Inputs = () => syncUiFromConfig();
  syncWebV6Inputs();

  if ($('txtGlossary')) $('txtGlossary').oninput = (e) => { state.cfg.glossary = e.target.value; saveConfig(); };
  if ($('chkCanvas916')) $('chkCanvas916').onchange = (e) => {
    state.cfg.canvas916 = e.target.checked;
    if ($('canvas916BgOpts')) $('canvas916BgOpts').style.display = e.target.checked ? 'block' : 'none';
    saveConfig(); renderPreviewCanvas();
  };
  if ($('selCanvas916Bg')) $('selCanvas916Bg').onchange = (e) => {
    state.cfg.canvas916Bg = e.target.value === 'black' ? 'black' : 'blur';
    saveConfig(); renderPreviewCanvas();
  };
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
  if ($('rngHookSize')) $('rngHookSize').oninput = (e) => {
    state.cfg.hookSizePct = Number(e.target.value) || 100;
    if ($('lblHookSize')) $('lblHookSize').textContent = `${state.cfg.hookSizePct}%`;
    saveConfig(); renderPreviewCanvas();
  };

  // Circular Channel Avatar Badge bindings (v7.4.0)
  if ($('chkLogo')) $('chkLogo').onchange = (e) => {
    state.cfg.logo.enabled = e.target.checked;
    if ($('logoOpts')) $('logoOpts').style.display = e.target.checked ? 'block' : 'none';
    saveConfig(); renderPreviewCanvas();
  };
  if ($('inpLogoFile')) $('inpLogoFile').onchange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if ($('lblLogoStatus')) $('lblLogoStatus').textContent = '⏳ Đang nén ảnh Avatar...';
    try {
      const dataUrl = await compressChannelLogoFile(file);
      setChannelLogoDataUrl(dataUrl, true);
      showToast('✅ Đã lưu Avatar kênh (tự bo tròn sắc nét)!', 'ok');
    } catch (err) {
      updateLogoUiStatus();
      showToast(err.message || 'Không đọc được ảnh Avatar', 'err');
    } finally {
      e.target.value = '';
    }
  };
  if ($('btnClearLogo')) $('btnClearLogo').onclick = () => {
    setChannelLogoDataUrl('', true);
    showToast('🗑️ Đã xóa ảnh Avatar kênh.', '');
  };
  if ($('inpLogoChannelName')) $('inpLogoChannelName').oninput = (e) => { state.cfg.logo.channelName = e.target.value; saveConfig(); renderPreviewCanvas(); };
  if ($('selLogoShape')) $('selLogoShape').onchange = (e) => { state.cfg.logo.shape = e.target.value; saveConfig(); renderPreviewCanvas(); };
  if ($('selLogoLayout')) $('selLogoLayout').onchange = (e) => { state.cfg.logo.layout = e.target.value; saveConfig(); renderPreviewCanvas(); };
  if ($('selLogoRing')) $('selLogoRing').onchange = (e) => { state.cfg.logo.ring = e.target.value; saveConfig(); renderPreviewCanvas(); };
  if ($('selLogoCorner')) $('selLogoCorner').onchange = (e) => { state.cfg.logo.corner = e.target.value; saveConfig(); renderPreviewCanvas(); };
  if ($('rngLogoSize')) $('rngLogoSize').oninput = (e) => {
    state.cfg.logo.sizePct = Number(e.target.value) || 14;
    if ($('lblLogoSize')) $('lblLogoSize').textContent = `${state.cfg.logo.sizePct}%`;
    saveConfig(); renderPreviewCanvas();
  };
  if ($('rngLogoOpacity')) $('rngLogoOpacity').oninput = (e) => {
    state.cfg.logo.opacity = Number(e.target.value) || 85;
    if ($('lblLogoOpacity')) $('lblLogoOpacity').textContent = `${state.cfg.logo.opacity}%`;
    saveConfig(); renderPreviewCanvas();
  };
  if ($('chkLogoAnchorVideo')) $('chkLogoAnchorVideo').onchange = (e) => {
    state.cfg.logo.anchorToVideo = e.target.checked;
    saveConfig(); renderPreviewCanvas();
  };

  // Video Frame / Border bindings (v7.4.0)
  if ($('chkVideoFrame')) $('chkVideoFrame').onchange = (e) => {
    state.cfg.frame.enabled = e.target.checked;
    if ($('videoFrameOpts')) $('videoFrameOpts').style.display = e.target.checked ? 'block' : 'none';
    saveConfig(); renderPreviewCanvas();
  };
  if ($('selFrameStyle')) $('selFrameStyle').onchange = (e) => { state.cfg.frame.style = e.target.value; saveConfig(); renderPreviewCanvas(); };
  if ($('rngFrameThick')) $('rngFrameThick').oninput = (e) => {
    state.cfg.frame.thickness = Number(e.target.value) || 5;
    if ($('lblFrameThick')) $('lblFrameThick').textContent = `${state.cfg.frame.thickness}px`;
    saveConfig(); renderPreviewCanvas();
  };
  if ($('rngFrameRadius')) $('rngFrameRadius').oninput = (e) => {
    state.cfg.frame.radius = Number(e.target.value) || 0;
    if ($('lblFrameRadius')) $('lblFrameRadius').textContent = `${state.cfg.frame.radius}px`;
    saveConfig(); renderPreviewCanvas();
  };
  if ($('chkFrameHeader')) $('chkFrameHeader').onchange = (e) => { state.cfg.frame.showHeader = e.target.checked; saveConfig(); renderPreviewCanvas(); };
  if ($('selFrameHeaderPos')) $('selFrameHeaderPos').onchange = (e) => { state.cfg.frame.headerPos = e.target.value; saveConfig(); renderPreviewCanvas(); };
  if ($('inpFrameChannelName')) $('inpFrameChannelName').oninput = (e) => { state.cfg.frame.channelName = e.target.value; saveConfig(); renderPreviewCanvas(); };
  if ($('inpFrameSubText')) $('inpFrameSubText').oninput = (e) => { state.cfg.frame.subText = e.target.value; saveConfig(); renderPreviewCanvas(); };

  // Channel Presets (localStorage + v8.0.0 Supabase Cloud Sync Android <-> iPhone <-> PC)
  const PRESET_KEY = 'vl_ios_channel_presets_v1';
  const loadPresets = () => { try { return JSON.parse(localStorage.getItem(PRESET_KEY) || '{}') || {}; } catch { return {}; } };
  const savePresets = (obj) => { try { localStorage.setItem(PRESET_KEY, JSON.stringify(obj)); } catch {} };
  let cloudPresetNames = new Set();
  const renderPresets = () => {
    const sel = $('selChannelPreset');
    if (!sel) return;
    const all = loadPresets();
    const cur = sel.value;
    sel.innerHTML = '<option value="">-- Preset Kênh (☁️ Cloud) --</option>' +
      Object.keys(all).sort().map((n) => `<option value="${escapeHtml(n)}">${cloudPresetNames.has(n) ? '☁️' : '📌'} ${escapeHtml(n)}</option>`).join('');
    if (cur && all[cur]) sel.value = cur;
    if ($('btnDelPreset')) $('btnDelPreset').style.display = sel.value ? 'inline-flex' : 'none';
  };
  const syncCloudPresets = async (silent = true) => {
    if (!state.auth?.loggedIn) return;
    const res = await fetchCloudPresets();
    if (res?.ok && Array.isArray(res.presets)) {
      const merged = loadPresets();
      cloudPresetNames = new Set();
      for (const p of res.presets) {
        if (p?.name && p?.config && typeof p.config === 'object') {
          merged[p.name] = p.config;
          cloudPresetNames.add(p.name);
        }
      }
      savePresets(merged);
      renderPresets();
      if (!silent) showToast(`☁️ Đã đồng bộ ${res.presets.length} Preset đám mây!`, 'ok');
    } else if (!silent && res?.error) {
      showToast(res.error, 'err');
    }
  };
  window.addEventListener('vl:auth-changed', (e) => {
    if (e.detail?.loggedIn) syncCloudPresets(true);
  });
  renderPresets();
  if ($('selChannelPreset')) {
    $('selChannelPreset').onchange = () => {
      const n = $('selChannelPreset').value;
      const all = loadPresets();
      if ($('btnDelPreset')) $('btnDelPreset').style.display = n ? 'inline-flex' : 'none';
      if (n && all[n]) {
        const keepKeys = {
          groqApiKey: state.cfg.groqApiKey,
          geminiApiKey: state.cfg.geminiApiKey,
          groqEnabled: state.cfg.groqEnabled,
          groqMode: state.cfg.groqMode,
        };
        state.cfg = cloneCfg({ ...all[n], ...keepKeys });
        saveConfig();
        syncUiFromConfig();
        emitStudioEvent('vl:config-synced', { cfg: state.cfg });
        renderPreviewCanvas();
        showToast(`📌 Đã nạp Preset "${n}"!`, 'ok');
      }
    };
  }
  if ($('btnSavePreset')) {
    $('btnSavePreset').onclick = async () => {
      const name = prompt('Đặt tên Preset Kênh (tự đồng bộ Cloud Android ↔ iPhone ↔ PC):', $('selChannelPreset')?.value || 'Kênh 1');
      if (!name || !name.trim()) return;
      const key = name.trim().slice(0, 48);
      const all = loadPresets();
      const copy = cloneCfg(state.cfg);
      delete copy.groqApiKey;
      delete copy.geminiApiKey;
      delete copy.groqEnabled;
      delete copy.groqMode;
      all[key] = copy;
      savePresets(all);
      renderPresets();
      if ($('selChannelPreset')) $('selChannelPreset').value = key;
      if ($('btnDelPreset')) $('btnDelPreset').style.display = 'inline-flex';
      if (state.auth?.loggedIn) {
        const cRes = await saveCloudPreset(key, copy);
        if (cRes?.ok) {
          cloudPresetNames.add(key);
          renderPresets();
          if ($('selChannelPreset')) $('selChannelPreset').value = key;
          showToast(`☁️ Đã lưu & đồng bộ Preset "${key}" lên đám mây!`, 'ok');
          return;
        }
      }
      showToast(`✅ Đã lưu Preset "${key}" trên máy!`, 'ok');
    };
  }
  if ($('btnDelPreset')) {
    $('btnDelPreset').onclick = async () => {
      const key = $('selChannelPreset')?.value;
      if (!key) return;
      const all = loadPresets();
      delete all[key];
      savePresets(all);
      cloudPresetNames.delete(key);
      if (state.auth?.loggedIn) {
        await deleteCloudPreset(key).catch(() => {});
      }
      renderPresets();
      showToast(`Đã xóa Preset "${key}".`, '');
    };
  }
  window.__vlSyncCloudPresets = syncCloudPresets;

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
          groqApiKey: isGroqActiveCfg() ? state.cfg.groqApiKey : '',
        });
        const tags = (meta.hashtags || []).join(' ');
        box.innerHTML =
          '<div style="font-weight:800; color:#c084fc; margin-bottom:6px;">🔥 Gợi ý Tiêu đề Móc Câu:</div>' +
          (meta.titles || []).map((t, i) => `<div style="display:flex; gap:6px; margin-bottom:5px; align-items:center;"><span class="grow"><strong>${i + 1}.</strong> ${escapeHtml(t)}</span><button type="button" class="btn btn-sm btn-accent btn-web-hook" data-t="${escapeHtml(t)}">🔥 Hook</button><button type="button" class="btn btn-sm btn-web-cp" data-t="${escapeHtml(t)}">📋</button></div>`).join('') +
          (meta.description ? `<div style="margin-top:6px;"><strong>📝 Mô tả:</strong> ${escapeHtml(meta.description)} <button type="button" class="btn btn-sm btn-web-cp" data-t="${escapeHtml(meta.description)}">📋</button></div>` : '') +
          (tags ? `<div style="margin-top:6px; color:#38bdf8;">${escapeHtml(tags)} <button type="button" class="btn btn-sm btn-web-cp" data-t="${escapeHtml(tags)}">📋</button></div>` : '');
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
    const referralCode = ($('inpRegReferral')?.value || '').trim().toUpperCase();
    if (!username || !email || password.length < 6) { showToast('Nhập đủ tên, email & mật khẩu ≥ 6 ký tự!', 'err'); return; }
    $('btnDoReg').disabled = true;
    try {
      const res = await authApi('register', { username, email, password, referralCode });
      if (!res.ok) throw new Error(res.error || 'Đăng ký thất bại');
      clearUserSessionState();
      saveAuthToken(res.token || '');
      await refreshAuthStatus();
      closeModal('authModal');
      showToast(res.referralApplied && res.referralMessage ? res.referralMessage : '🎉 Tạo tài khoản thành công!', 'ok');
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
    clearUserSessionState();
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
        e.target.value = '';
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
        if (!r.ok) {
          const errMsg = r.error || 'Không gửi được xác nhận';
          if (/hết hạn|bị hủy|expired|cancelled/i.test(errMsg)) {
            stopWebOrderPolling();
            state.activeVipOrder = null;
            saveStoredVipOrder(state.auth.user?.id, null);
            updatePaymentQrUi();
          }
          showToast(errMsg, 'err');
          return;
        }
        if (r.order) {
          state.activeVipOrder = r.order;
          saveStoredVipOrder(state.auth.user?.id, r.paid ? null : r.order);
        }
        updatePaymentQrUi();
        if (r.paid) {
          const paidDays = state.activeVipOrder?.days || 30;
          stopWebOrderPolling();
          saveStoredVipOrder(state.auth.user?.id, null);
          await refreshAuthStatus();
          showToast(`🎉 Thanh toán thành công! +${paidDays} ngày VIP!`, 'ok');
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

  // Download video from Link (v8.0.0: Supports 1 link OR Multi-Link Batch paste up to 15 links!)
  $('btnStartDownload').onclick = async () => {
    const rawInput = $('inpDlUrl').value.trim();
    const links = parseMultiVideoLinks(rawInput, 15);
    if (!links.length) { showToast('Hãy dán ít nhất 1 link video hợp lệ!', 'err'); return; }
    const btn = $('btnStartDownload');
    const directBox = $('dlDirectBox');
    if (directBox) directBox.style.display = 'none';
    btn.disabled = true;
    btn.textContent = links.length > 1
      ? `⏳ Đang tải hàng loạt ${links.length} link (1/${links.length})...`
      : '⏳ Đang bóc link & tải video...';
    const showDirectFallback = (meta, sizeMb) => {
      if (!directBox || !meta?.playUrl) return false;
      const lbl = $('dlDirectMsg');
      const lnk = $('lnkDlDirectMp4');
      if (lbl) {
        lbl.textContent = sizeMb
          ? `📦 Đã bóc xong link MP4 không logo (${sizeMb} MB — vượt giới hạn tải tự động 85 MB của Web Free). Bấm nút dưới để tải thẳng về máy rồi kéo thả vào Van Linh AuTo!`
          : '📦 Đã bóc xong link MP4 không logo (file lớn > 85 MB). Bấm nút dưới để tải thẳng về máy rồi chọn vào app!';
      }
      if (lnk) lnk.href = meta.playUrl;
      directBox.style.display = 'block';
      showToast('Đã bóc xong link MP4 không logo! Bấm nút tải thẳng bên dưới.', 'ok');
      return true;
    };
    try {
      const authHdrs = { 'X-VL-Token': getAuthToken(), 'X-VL-Device': getOrCreateDeviceHash() };
      const fetchOnceOrRetry = async (u, opts) => {
        let lastE = null;
        for (let i = 0; i < 3; i++) {
          try {
            return await fetch(u, { cache: 'no-store', ...opts });
          } catch (err) {
            lastE = err;
            if (!isSafariNetworkError(err) || i >= 2) break;
            await new Promise((res) => setTimeout(res, 400 * (i + 1)));
          }
        }
        throw new Error('Mất kết nối mạng khi tải video. Hãy kiểm tra Wi-Fi/4G hoặc tải lại trang rồi thử lại!');
      };

      const downloadOneLink = async (linkUrl, idxLabel = '') => {
        const r = await fetchOnceOrRetry(`${API_BASE}/proxy-download`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...authHdrs },
          body: JSON.stringify({ url: linkUrl }),
        });
        const meta = await r.json();
        if (!r.ok || !meta.ok) throw new Error(meta.error || 'Không tải được link này');
        if (meta.overLimit && meta.playUrl) {
          return { overLimit: true, meta };
        }
        const vr = await fetchOnceOrRetry(meta.proxyUrl, { headers: authHdrs });
        if (vr.status === 413 && meta.playUrl) {
          return { overLimit: true, meta };
        }
        if (!vr.ok) throw new Error(`Lỗi tải luồng video (${vr.status})`);
        const blob = await vr.blob();
        const safeName = `${idxLabel}${(meta.title || 'video').replace(/[^\w.-]+/g, '_').slice(0, 42)}.mp4`;
        const file = new File([blob], safeName, { type: 'video/mp4' });
        return { file, title: meta.title || safeName };
      };

      if (links.length === 1) {
        const res = await downloadOneLink(links[0]);
        if (res.overLimit) {
          const sizeMb = res.meta.sizeBytes ? (res.meta.sizeBytes / (1024 * 1024)).toFixed(1) : '';
          showDirectFallback(res.meta, sizeMb);
          return;
        }
        closeModal('dlModal');
        await loadVideoFile(res.file, res.title || 'Video từ Link');
      } else {
        // Multi-link Batch download!
        const downloadedFiles = [];
        let failCount = 0;
        for (let i = 0; i < links.length; i++) {
          btn.textContent = `⏳ Đang tải link ${i + 1}/${links.length}...`;
          try {
            const res = await downloadOneLink(links[i], `${String(i + 1).padStart(2, '0')}_`);
            if (res.file) downloadedFiles.push(res.file);
            else failCount++;
          } catch {
            failCount++;
          }
        }
        if (!downloadedFiles.length) {
          throw new Error('Không tải được link nào trong danh sách! Hãy kiểm tra lại link công khai.');
        }
        closeModal('dlModal');
        if (typeof window.VLStudio?._pcEnqueueFilesHook === 'function') {
          await window.VLStudio._pcEnqueueFilesHook(downloadedFiles);
          showToast(`📦 Đã nạp ${downloadedFiles.length}/${links.length} video từ link vào Hàng đợi Batch PC!${failCount ? ` (${failCount} link lỗi)` : ''}`, 'ok');
        } else if (typeof window.VLStudio?._mobileBatchEnqueueHook === 'function') {
          await window.VLStudio._mobileBatchEnqueueHook(downloadedFiles);
          showToast(`📦 Đã nạp ${downloadedFiles.length}/${links.length} video vào Hàng đợi Multi-Link!`, 'ok');
        } else {
          await loadVideoFile(downloadedFiles[0], downloadedFiles[0].name);
        }
      }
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
    // Preserve bilingual original lines when user edits translated SRT
    const prev = state.lastCues || [];
    const merged = edited.map((c, idx) => {
      const prevMatch = prev[idx] && Math.abs((prev[idx].start || 0) - c.start) < 2.5
        ? prev[idx]
        : prev.find((p) => Math.abs((p.start || 0) - c.start) < 0.8);
      return { ...c, orig: c.orig || prevMatch?.orig || '' };
    });
    state.lastCues = merged;
    state.lastSrt = formatSrt(merged);
    emitStudioEvent('vl:cues-updated', { cues: state.lastCues, srt: state.lastSrt });
    runPipeline({ reuseSrt: true });
  };
}

// ===== BOOTSTRAP =====
loadSavedConfig();
loadSavedLogo();
loadSavedOutroImg();
applyTheme(localStorage.getItem(isPcStudioMode() ? 'vl_pc_theme' : STORAGE_KEYS.theme) || (isPcStudioMode() ? 'dark' : 'liquid'));
setupPwa();
syncUiFromConfig();
setupBlurDrag();
bindEvents();
setupDesktopDragDropAndShortcuts();
refreshAuthStatus();

window.VLStudio = {
  state,
  loadVideoFile,
  runPipeline,
  renderPreviewCanvas,
  syncUiFromConfig,
  saveConfig,
  parseSrt,
  formatSrt,
  showToast,
  showError,
  openModal,
  closeModal,
  synthesizeSingleTts,
  downloadMp4File,
  resolvePublicAssetUrl,
  emitStudioEvent,
  getVoiceMeta,
  syncCloudPresets: (silent) => window.__vlSyncCloudPresets?.(silent),
  _pcSaveBlobHook: null,
  _pcEnqueueFilesHook: null,
  _mobileBatchEnqueueHook: null,
};
emitStudioEvent('vl:studio-ready', { mode: isPcStudioMode() ? 'pc' : 'mobile' });
import('./v8-ui.js?v=805').then((m) => m.initV8StudioUi?.(window.VLStudio)).catch((e) => console.warn('[v8-ui]', e));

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

// ===== v7.5.0 WEB IPHONE PARITY SUITE (KARAOKE, MULTI-SPEAKER, BILINGUAL, OUTRO, AUTO-SPLIT, REFERRAL, FORGOT PASS, HISTORY, SUB CARD EDITOR) =====
(function initWebV750Suite() {
  const c = state.cfg;
  const syncV750 = () => {
    if ($('chkMultiSpeaker')) $('chkMultiSpeaker').checked = Boolean(c.multiSpeaker);
    if ($('multiSpeakerBox')) $('multiSpeakerBox').style.display = c.multiSpeaker ? 'grid' : 'none';
    if ($('selMaleVoice')) $('selMaleVoice').value = c.maleVoice || 'studio_nam';
    if ($('selFemaleVoice')) $('selFemaleVoice').value = c.femaleVoice || 'vi-VN-HoaiMyNeural';
    if ($('chkSubKaraoke')) $('chkSubKaraoke').checked = Boolean(c.karaokeEnabled);
    if ($('karaokeOpts')) $('karaokeOpts').style.display = c.karaokeEnabled ? 'block' : 'none';
    if ($('karaokeColorGroup')) {
      $('karaokeColorGroup').querySelectorAll('.chip-btn').forEach((b) => {
        b.classList.toggle('active', (b.dataset.kcolor || '').toLowerCase() === String(c.karaokeColor || '#FFE600').toLowerCase());
      });
    }
    if ($('chkBilingual')) $('chkBilingual').checked = Boolean(c.bilingualEnabled);
    if ($('bilingualOpts')) $('bilingualOpts').style.display = c.bilingualEnabled ? 'grid' : 'none';
    if ($('selBilingualPos')) $('selBilingualPos').value = c.bilingualPos || 'top';
    if ($('selBilingualColor')) $('selBilingualColor').value = c.bilingualColor || '#E2E8F0';
    if ($('chkAutoSplit')) $('chkAutoSplit').checked = Boolean(c.autoSplitEnabled);
    if ($('autoSplitOpts')) $('autoSplitOpts').style.display = c.autoSplitEnabled ? 'grid' : 'none';
    if ($('selSplitPartSec')) $('selSplitPartSec').value = String(c.splitPartSec || 60);
    if ($('selSplitPrefix')) $('selSplitPrefix').value = c.splitPrefix || 'Phần ';
    if ($('chkAutoJumpCut')) $('chkAutoJumpCut').checked = Boolean(c.autoJumpCut);
    if ($('jumpCutOpts')) $('jumpCutOpts').style.display = c.autoJumpCut ? 'block' : 'none';
    if ($('selJumpCutSec')) $('selJumpCutSec').value = String(c.jumpCutSec || 1.0);
    if ($('colorFxGroup')) {
      $('colorFxGroup').querySelectorAll('.chip-btn').forEach((b) => {
        b.classList.toggle('active', (b.dataset.fx || 'off') === (c.colorFx || 'off'));
      });
    }
    if ($('chkOutroEnabled')) $('chkOutroEnabled').checked = Boolean(c.outroEnabled);
    if ($('outroOpts')) $('outroOpts').style.display = c.outroEnabled ? 'block' : 'none';
    if ($('selOutroSec')) $('selOutroSec').value = String(c.outroSec || 3.5);
    if ($('inpOutroText')) $('inpOutroText').value = c.outroText || '';
    if ($('inpOutroSubText')) $('inpOutroSubText').value = c.outroSubText || '';
    if ($('chkIosSafeSplit')) $('chkIosSafeSplit').checked = Boolean(c.iosSafeSplit);
    if ($('iosSafeSplitOpts')) $('iosSafeSplitOpts').style.display = c.iosSafeSplit ? 'block' : 'none';
    if ($('selIosSafeSplitSec')) $('selIosSafeSplitSec').value = String(c.iosSafeSplitSec || 210);
  };
  syncV750();

  if ($('chkIosSafeSplit')) {
    $('chkIosSafeSplit').onchange = (e) => {
      c.iosSafeSplit = e.target.checked;
      saveConfig();
      syncV750();
    };
  }
  if ($('selIosSafeSplitSec')) {
    $('selIosSafeSplitSec').onchange = (e) => {
      c.iosSafeSplitSec = Number(e.target.value) || 210;
      saveConfig();
    };
  }
  if ($('btnRestoreSrtCkpt')) {
    $('btnRestoreSrtCkpt').onclick = () => {
      try {
        const raw = localStorage.getItem(STORAGE_KEYS.srtCheckpoint);
        if (!raw) return;
        const ck = JSON.parse(raw);
        if (Array.isArray(ck.cues) && ck.cues.length) {
          state.lastCues = ck.cues;
          state.lastSrt = ck.srt || formatSrt(ck.cues);
          if ($('txtTranslatedSrt')) $('txtTranslatedSrt').value = state.lastSrt;
          if ($('srtCheckpointBanner')) $('srtCheckpointBanner').style.display = 'none';
          emitStudioEvent('vl:cues-updated', { cues: state.lastCues, srt: state.lastSrt });
          showToast(`♻️ Đã khôi phục ${ck.cues.length} câu dịch! Đang chạy xuất MP4 luôn...`, 'ok');
          runPipeline({ reuseSrt: true });
        }
      } catch {}
    };
  }
  if ($('btnDismissSrtCkpt')) {
    $('btnDismissSrtCkpt').onclick = () => {
      if ($('srtCheckpointBanner')) $('srtCheckpointBanner').style.display = 'none';
      try { localStorage.removeItem(STORAGE_KEYS.srtCheckpoint); } catch {}
    };
  }

  // Auto-capture ?ref=CODE from URL (from /tai/?ref=CODE link!)
  try {
    const sp = new URLSearchParams(window.location.search);
    const urlRef = (sp.get('ref') || '').trim().toUpperCase();
    if (urlRef && /^[A-Z0-9]{4,16}$/.test(urlRef)) {
      localStorage.setItem('vl_pending_ref_code', urlRef);
    }
    const pendingRef = localStorage.getItem('vl_pending_ref_code') || '';
    if (pendingRef && $('inpRegReferral') && !$('inpRegReferral').value) {
      $('inpRegReferral').value = pendingRef;
    }
    if (pendingRef && $('inpWebApplyRef') && !$('inpWebApplyRef').value) {
      $('inpWebApplyRef').value = pendingRef;
    }
  } catch {}

  if ($('chkMultiSpeaker')) $('chkMultiSpeaker').onchange = (e) => { c.multiSpeaker = e.target.checked; saveConfig(); syncV750(); };
  if ($('selMaleVoice')) $('selMaleVoice').onchange = (e) => { c.maleVoice = e.target.value; saveConfig(); };
  if ($('selFemaleVoice')) $('selFemaleVoice').onchange = (e) => { c.femaleVoice = e.target.value; saveConfig(); };
  if ($('chkSubKaraoke')) $('chkSubKaraoke').onchange = (e) => { c.karaokeEnabled = e.target.checked; saveConfig(); syncV750(); renderPreviewCanvas(); };
  if ($('karaokeColorGroup')) {
    $('karaokeColorGroup').addEventListener('click', (e) => {
      const b = e.target.closest?.('button[data-kcolor]');
      if (!b) return;
      c.karaokeColor = b.dataset.kcolor || '#FFE600';
      saveConfig(); syncV750(); renderPreviewCanvas();
    });
  }
  if ($('chkBilingual')) $('chkBilingual').onchange = (e) => { c.bilingualEnabled = e.target.checked; saveConfig(); syncV750(); renderPreviewCanvas(); };
  if ($('selBilingualPos')) $('selBilingualPos').onchange = (e) => { c.bilingualPos = e.target.value; saveConfig(); renderPreviewCanvas(); };
  if ($('selBilingualColor')) $('selBilingualColor').onchange = (e) => { c.bilingualColor = e.target.value; saveConfig(); renderPreviewCanvas(); };
  if ($('chkAutoSplit')) $('chkAutoSplit').onchange = (e) => { c.autoSplitEnabled = e.target.checked; saveConfig(); syncV750(); renderPreviewCanvas(); };
  if ($('selSplitPartSec')) $('selSplitPartSec').onchange = (e) => { c.splitPartSec = Number(e.target.value) || 60; saveConfig(); renderPreviewCanvas(); };
  if ($('selSplitPrefix')) $('selSplitPrefix').onchange = (e) => { c.splitPrefix = e.target.value; saveConfig(); renderPreviewCanvas(); };
  if ($('chkAutoJumpCut')) $('chkAutoJumpCut').onchange = (e) => { c.autoJumpCut = e.target.checked; saveConfig(); syncV750(); };
  if ($('selJumpCutSec')) $('selJumpCutSec').onchange = (e) => { c.jumpCutSec = Number(e.target.value) || 1.0; saveConfig(); };
  if ($('colorFxGroup')) {
    $('colorFxGroup').addEventListener('click', (e) => {
      const b = e.target.closest?.('button[data-fx]');
      if (!b) return;
      c.colorFx = b.dataset.fx || 'off';
      saveConfig();
      syncV750();
      renderPreviewCanvas();
    });
  }
  if ($('inpOutroImg')) {
    $('inpOutroImg').onchange = async (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      try {
        const dataUrl = await compressOutroImgFile(f);
        setOutroImgDataUrl(dataUrl, true);
        showToast('🖼️ Đã lưu ảnh Outro tùy chọn!', 'ok');
      } catch (err) {
        showToast(err.message || 'Không đọc được ảnh Outro', 'err');
      } finally {
        e.target.value = '';
      }
    };
  }
  if ($('btnClearOutroImg')) {
    $('btnClearOutroImg').onclick = () => {
      setOutroImgDataUrl('', true);
      showToast('✨ Đã gỡ ảnh Outro — quay về Thẻ Kênh tự động!', 'ok');
    };
  }
  if ($('chkOutroEnabled')) $('chkOutroEnabled').onchange = (e) => { c.outroEnabled = e.target.checked; saveConfig(); syncV750(); };
  if ($('selOutroSec')) $('selOutroSec').onchange = (e) => { c.outroSec = Number(e.target.value) || 3.5; saveConfig(); };
  if ($('inpOutroText')) $('inpOutroText').oninput = (e) => { c.outroText = e.target.value; saveConfig(); };
  if ($('inpOutroSubText')) $('inpOutroSubText').oninput = (e) => { c.outroSubText = e.target.value; saveConfig(); };

  // Glossary sample chips
  const G_SAMPLES = {
    xianxia: '萧炎 = Tiêu Viêm\n林动 = Lâm Động\n魂环 = Hồn Hoàn\n斗气 = Đấu Khí',
    romance: '霸总 = Tổng tài bá đạo\n白月光 = Bạch nguyệt quang\n绿茶 = Trà xanh',
    review: '点赞 = thả tim\n关注 = theo dõi kênh\n评论区 = phần bình luận',
  };
  if ($('glossaryPresetChips')) {
    $('glossaryPresetChips').addEventListener('click', (e) => {
      const b = e.target.closest?.('button[data-gpreset]');
      if (!b || !$('txtGlossary')) return;
      const sample = G_SAMPLES[b.dataset.gpreset] || '';
      if (!sample) return;
      const cur = $('txtGlossary').value.trim();
      $('txtGlossary').value = cur ? `${cur}\n${sample}` : sample;
      c.glossary = $('txtGlossary').value;
      saveConfig();
      showToast('📖 Đã thêm mẫu từ điển kênh!', 'ok');
    });
  }

  // Referral Copy & Apply
  if ($('btnCopyWebRef')) {
    $('btnCopyWebRef').onclick = () => {
      const code = ($('inpWebMyRef')?.value || '').trim();
      if (!code || code.includes('Đang')) return;
      copyTextSafe(code, `📋 Đã copy mã mời: ${code}`);
    };
  }
  if ($('btnCopyWebRefLink')) {
    $('btnCopyWebRefLink').onclick = () => {
      const code = ($('inpWebMyRef')?.value || '').trim();
      if (!code || code.includes('Đang')) return;
      const link = `https://phamlimh239.github.io/vanlinh-auto-web/tai/?ref=${encodeURIComponent(code)}`;
      copyTextSafe(link, `🔗 Đã copy link mời bạn bè (${code})!`);
    };
  }
  if ($('btnWebApplyRef')) {
    $('btnWebApplyRef').onclick = async () => {
      const code = ($('inpWebApplyRef')?.value || '').trim().toUpperCase();
      if (!code) return showToast('Nhập mã mời từ bạn bè trước!', 'err');
      const b = $('btnWebApplyRef');
      b.disabled = true;
      try {
        const r = await authApi('apply-referral', { code });
        if (!r.ok) throw new Error(r.error || 'Không áp dụng được mã');
        await refreshAuthStatus();
        showToast(r.message || '🎁 Đã nhận quà VIP giới thiệu!', 'ok');
      } catch (e) { showToast(e.message, 'err'); }
      finally { b.disabled = false; }
    };
  }

  // Self-service 6-digit Gmail OTP Forgot Password (v7.5.7)
  let webForgotTimer = null;
  function setWebForgotStatus(msg, isErr = false) {
    const el = $('forgotStatusBox');
    if (!el) return;
    if (!msg) { el.style.display = 'none'; el.textContent = ''; return; }
    el.style.display = 'block';
    el.style.background = isErr ? 'rgba(239,68,68,0.14)' : 'rgba(16,185,129,0.14)';
    el.style.border = isErr ? '1px solid rgba(239,68,68,0.45)' : '1px solid rgba(16,185,129,0.45)';
    el.style.color = isErr ? '#f87171' : '#10b981';
    el.textContent = msg;
  }
  function startWebForgotCooldown(sec = 60) {
    const btn = $('btnForgotSendOtp');
    if (!btn) return;
    if (webForgotTimer) clearInterval(webForgotTimer);
    let left = sec;
    btn.disabled = true;
    btn.textContent = `⏳ Gửi lại mã sau ${left}s`;
    webForgotTimer = setInterval(() => {
      left--;
      if (left <= 0) {
        clearInterval(webForgotTimer);
        webForgotTimer = null;
        btn.disabled = false;
        btn.textContent = '📧 Gửi lại mã OTP 6 số về Gmail';
      } else {
        btn.textContent = `⏳ Gửi lại mã sau ${left}s`;
      }
    }, 1000);
  }

  if ($('btnToggleForgotPass')) {
    $('btnToggleForgotPass').onclick = () => {
      const bx = $('forgotPassBox');
      if (!bx) return;
      const opening = bx.style.display === 'none';
      bx.style.display = opening ? 'block' : 'none';
      if (opening && $('inpForgotId') && !$('inpForgotId').value.trim()) {
        const cur = ($('inpLoginId')?.value || '').trim();
        if (cur) $('inpForgotId').value = cur;
      }
    };
  }
  if ($('btnForgotSendOtp')) {
    $('btnForgotSendOtp').onclick = async () => {
      const identifier = ($('inpForgotId')?.value || $('inpLoginId')?.value || '').trim();
      if (!identifier) {
        setWebForgotStatus('⚠️ Vui lòng nhập Tên tài khoản hoặc Gmail đã đăng ký!', true);
        return;
      }
      if ($('inpForgotId')) $('inpForgotId').value = identifier;
      const btn = $('btnForgotSendOtp');
      btn.disabled = true;
      btn.textContent = '⏳ Đang gửi mã OTP về Gmail...';
      setWebForgotStatus('');
      try {
        const r = await authApi('forgot-request', { identifier });
        if (!r.ok) throw new Error(r.error || 'Không gửi được mã OTP về Gmail.');
        if ($('forgotStep2Box')) $('forgotStep2Box').style.display = 'block';
        if ($('lblForgotMaskedMail')) {
          $('lblForgotMaskedMail').textContent = `✅ Đã gửi mã OTP về ${r.maskedEmail || 'Gmail của bạn'} (hiệu lực 10 phút)`;
        }
        setWebForgotStatus(r.message || '✅ Đã gửi mã OTP 6 số về Gmail! Kiểm tra Hộp thư đến hoặc Thư rác (Spam).', false);
        showToast('📧 Đã gửi mã OTP 6 số về Gmail!', 'ok');
        startWebForgotCooldown(60);
        if ($('inpForgotOtp')) $('inpForgotOtp').focus();
      } catch (e) {
        setWebForgotStatus(e.message || 'Không gửi được mã OTP.', true);
        btn.disabled = false;
        btn.textContent = '📧 Gửi mã OTP 6 số về Gmail';
      }
    };
  }
  if ($('btnForgotConfirm')) {
    $('btnForgotConfirm').onclick = async () => {
      const identifier = ($('inpForgotId')?.value || $('inpLoginId')?.value || '').trim();
      const otp = ($('inpForgotOtp')?.value || '').replace(/\D+/g, '').trim();
      const newPassword = $('inpForgotNewPass')?.value || '';
      const newPassword2 = $('inpForgotNewPass2')?.value || '';
      if (!identifier) return setWebForgotStatus('⚠️ Thiếu tên tài khoản hoặc Gmail!', true);
      if (otp.length !== 6) return setWebForgotStatus('⚠️ Mã OTP phải gồm đúng 6 chữ số!', true);
      if (newPassword.length < 6) return setWebForgotStatus('⚠️ Mật khẩu mới phải từ 6 ký tự trở lên!', true);
      if (newPassword !== newPassword2) return setWebForgotStatus('⚠️ Hai ô mật khẩu mới chưa khớp nhau!', true);

      const btn = $('btnForgotConfirm');
      btn.disabled = true;
      btn.textContent = '⏳ Đang xác nhận & đổi mật khẩu...';
      setWebForgotStatus('');
      try {
        const r = await authApi('forgot-verify', { identifier, otp, newPassword });
        if (!r.ok) throw new Error(r.error || 'Mã OTP chưa đúng hoặc đã hết hạn.');
        showToast(r.message || '✅ Đặt lại mật khẩu thành công! Đăng nhập ngay nhé.', 'ok');
        if ($('inpLoginId')) $('inpLoginId').value = r.username || identifier;
        if ($('inpLoginPass')) $('inpLoginPass').value = '';
        if ($('inpForgotOtp')) $('inpForgotOtp').value = '';
        if ($('inpForgotNewPass')) $('inpForgotNewPass').value = '';
        if ($('inpForgotNewPass2')) $('inpForgotNewPass2').value = '';
        if ($('forgotStep2Box')) $('forgotStep2Box').style.display = 'none';
        if ($('forgotPassBox')) $('forgotPassBox').style.display = 'none';
        setWebForgotStatus('');
        if ($('inpLoginPass')) $('inpLoginPass').focus();
      } catch (e) {
        setWebForgotStatus(e.message || 'Mã OTP chưa đúng hoặc đã hết hạn.', true);
      } finally {
        btn.disabled = false;
        btn.textContent = '🔐 Xác nhận đặt lại mật khẩu';
      }
    };
  }
  if ($('btnSendForgotZalo')) {
    $('btnSendForgotZalo').onclick = () => {
      const idVal = ($('inpForgotId')?.value || $('inpLoginId')?.value || '').trim() || '(chưa nhập)';
      const msg = `Chào Admin Van Linh AuTo, mình quên mật khẩu tài khoản "${idVal}" (Web iOS). Nhờ Admin cấp lại mật khẩu tạm giúp mình nhé!`;
      copyTextSafe(msg, '📋 Đã copy tin nhắn khôi phục — dán gửi Admin Zalo nhé!');
      const zaloHref = $('btnZaloAdmin')?.getAttribute('href') || 'https://zalo.me/0366926840';
      window.open(zaloHref, '_blank', 'noopener');
    };
  }

  // Recent Export History (session Blob URLs + localStorage metadata)
  const HIST_KEY = 'vl_ios_recent_history_v1';
  const sessionBlobs = new Map();
  function loadWebHist() {
    try { return JSON.parse(localStorage.getItem(HIST_KEY) || '[]') || []; } catch { return []; }
  }
  function saveWebHist(items) {
    try { localStorage.setItem(HIST_KEY, JSON.stringify(items.slice(0, 10))); } catch {}
  }
  function renderWebHistory() {
    const card = $('recentHistoryCard');
    const list = $('recentHistoryList');
    if (!card || !list) return;
    const items = loadWebHist();
    if (!items.length) { card.style.display = 'none'; return; }
    card.style.display = 'block';
    list.innerHTML = items.map((it, idx) => {
      const dt = new Date(it.createdAt || Date.now());
      const ts = `${dt.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })} ${dt.getDate()}/${dt.getMonth() + 1}`;
      const hasBlob = sessionBlobs.has(it.id);
      return `<div class="soft-group" style="padding:8px 10px; margin:0;">
        <div class="row" style="justify-content:space-between; align-items:center; gap:6px; flex-wrap:nowrap;">
          <div style="min-width:0; flex:1;">
            <div style="font-weight:700; font-size:12.5px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escapeHtml(it.name || 'Video.mp4')}</div>
            <div style="font-size:11px; color:var(--muted);">${ts} · ${it.cueCount || 0} câu · ${it.duration || 0}s · ${it.sizeMb || '0'} MB</div>
          </div>
          <div class="row" style="gap:4px; flex-shrink:0;">
            ${hasBlob ? `<button type="button" class="btn btn-sm btn-primary" data-whact="play" data-whidx="${idx}">▶️</button>` : ''}
            ${it.srt ? `<button type="button" class="btn btn-sm btn-accent" data-whact="srt" data-whidx="${idx}">📝 SRT</button>` : ''}
            <button type="button" class="btn btn-sm btn-danger" data-whact="del" data-whidx="${idx}">✕</button>
          </div>
        </div>
      </div>`;
    }).join('');

    list.querySelectorAll('button[data-whact]').forEach((b) => {
      b.onclick = () => {
        const itemsNow = loadWebHist();
        const idx = Number(b.dataset.whidx);
        const it = itemsNow[idx];
        if (!it) return;
        const act = b.dataset.whact;
        if (act === 'play') {
          const blob = sessionBlobs.get(it.id);
          if (!blob) return showToast('Video phiên cũ đã đóng bộ nhớ trình duyệt.', 'err');
          if (state.lastResultUrl && state.lastResultUrl !== state.uncutResultUrl) URL.revokeObjectURL(state.lastResultUrl);
          state.lastResultBlob = blob;
          state.lastResultUrl = URL.createObjectURL(blob);
          state.hasBeenCut = true; // History playback operates directly on rendered clip
          $('resultVideo').src = state.lastResultUrl;
          $('resultVideo').load();
          $('resultCard').style.display = 'block';
          $('resultCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
        } else if (act === 'srt') {
          $('txtTranslatedSrt').value = it.srt;
          state.lastSrt = it.srt;
          state.lastCues = parseSrt(it.srt);
          showToast('📝 Đã nạp lại phụ đề SRT từ lịch sử!', 'ok');
        } else if (act === 'del') {
          sessionBlobs.delete(it.id);
          itemsNow.splice(idx, 1);
          saveWebHist(itemsNow);
          renderWebHistory();
        }
      };
    });
  }
  window._pushWebHistory = (entry) => {
    const id = 'wh_' + Date.now();
    if (entry.blob) sessionBlobs.set(id, entry.blob);
    const items = loadWebHist();
    items.unshift({
      id,
      name: entry.name,
      sizeMb: entry.sizeMb,
      duration: entry.duration,
      cueCount: entry.cueCount,
      srt: String(entry.srt || '').slice(0, 12000),
      createdAt: entry.createdAt || Date.now(),
    });
    saveWebHist(items);
    renderWebHistory();
  };
  if ($('btnClearWebHistory')) {
    $('btnClearWebHistory').onclick = () => {
      sessionBlobs.clear();
      saveWebHist([]);
      renderWebHistory();
      showToast('🗑️ Đã xóa lịch sử gần đây!', 'ok');
    };
  }
  renderWebHistory();

  // Visual Card Subtitle Editor + Single-Line TTS Preview
  let webEditCues = [];
  function renderWebSubCards() {
    const list = $('subEditorList');
    if (!list) return;
    if ($('subEditorCount')) $('subEditorCount').textContent = `${webEditCues.length} câu thoại`;
    if (!webEditCues.length) {
      list.innerHTML = '<div style="text-align:center;color:var(--muted);padding:16px;">Chưa có phụ đề để sửa.</div>';
      return;
    }
    list.innerHTML = webEditCues.map((cue, idx) => {
      const m = String(cue.text || '').match(/^\[(M|F)\]\s*/);
      const spk = m ? m[1] : '';
      const clean = m ? cue.text.slice(m[0].length) : cue.text;
      return `<div class="soft-group" style="padding:9px; margin:0;">
        <div class="row" style="justify-content:space-between; align-items:center; gap:5px; margin-bottom:5px;">
          <span style="font-size:11px; color:var(--muted); font-family:monospace;">#${idx + 1} · ${cue.start.toFixed(1)}s → ${cue.end.toFixed(1)}s</span>
          <div class="row" style="gap:4px;">
            <button type="button" class="btn btn-sm" data-wsact="spk" data-wsidx="${idx}">${spk === 'M' ? '👨 Nam' : (spk === 'F' ? '👩 Nữ' : '🎙️')}</button>
            <button type="button" class="btn btn-sm btn-accent" data-wsact="play" data-wsidx="${idx}">🔊</button>
            <button type="button" class="btn btn-sm btn-danger" data-wsact="del" data-wsidx="${idx}">✕</button>
          </div>
        </div>
        ${cue.orig ? `<div style="font-size:11px; color:var(--muted); margin-bottom:4px;">🌐 ${escapeHtml(cue.orig)}</div>` : ''}
        <textarea rows="2" data-wstxt="${idx}" style="font-size:13px;">${escapeHtml(clean)}</textarea>
      </div>`;
    }).join('');

    list.querySelectorAll('textarea[data-wstxt]').forEach((ta) => {
      ta.oninput = () => {
        const cue = webEditCues[Number(ta.dataset.wstxt)];
        if (!cue) return;
        const m = String(cue.text || '').match(/^\[(M|F)\]\s*/);
        cue.text = (m ? m[0] : '') + ta.value;
      };
    });
    list.querySelectorAll('button[data-wsact]').forEach((btn) => {
      btn.onclick = async () => {
        const i = Number(btn.dataset.wsidx);
        const act = btn.dataset.wsact;
        const cue = webEditCues[i];
        if (!cue) return;
        if (act === 'del') { webEditCues.splice(i, 1); renderWebSubCards(); return; }
        if (act === 'spk') {
          const m = String(cue.text || '').match(/^\[(M|F)\]\s*/);
          const clean = m ? cue.text.slice(m[0].length) : cue.text;
          cue.text = (!m ? '[M] ' : (m[1] === 'M' ? '[F] ' : '')) + clean;
          renderWebSubCards();
          return;
        }
        if (act === 'play') {
          const m = String(cue.text || '').match(/^\[(M|F)\]\s*/);
          const clean = (m ? cue.text.slice(m[0].length) : cue.text).trim();
          if (!clean) return;
          let voice = state.cfg.dubVoice;
          if (m && m[1] === 'M') voice = state.cfg.maleVoice || 'vi-VN-NamMinhNeural';
          if (m && m[1] === 'F') voice = state.cfg.femaleVoice || 'vi-VN-HoaiMyNeural';
          btn.disabled = true; btn.textContent = '⏳';
          try {
            const { blob } = await synthesizeSingleTts({ text: clean, voice, rate: state.cfg.dubSpeed, geminiKey: state.cfg.geminiApiKey });
            const aud = $('subEditorPreviewAudio');
            if (aud.dataset.url) URL.revokeObjectURL(aud.dataset.url);
            const url = URL.createObjectURL(blob);
            aud.dataset.url = url;
            aud.src = url;
            aud.load();
            await aud.play();
          } catch (e) { showToast(e.message, 'err'); }
          finally { btn.disabled = false; btn.textContent = '🔊'; }
        }
      };
    });
  }

  if ($('btnOpenSubCardEditor')) {
    $('btnOpenSubCardEditor').onclick = () => {
      const cues = state.lastCues?.length ? state.lastCues.map((x) => ({ ...x })) : parseSrt($('txtTranslatedSrt')?.value || '');
      if (!cues.length) return showToast('Chưa có phụ đề để sửa!', 'err');
      webEditCues = cues;
      renderWebSubCards();
      openModal('subEditorModal');
    };
  }
  if ($('btnSubEditorSaveRender')) {
    $('btnSubEditorSaveRender').onclick = () => {
      const cleaned = webEditCues.filter((x) => String(x.text || '').trim());
      if (!cleaned.length) return showToast('Phụ đề đang trống!', 'err');
      state.lastCues = cleaned;
      state.lastSrt = formatSrt(cleaned);
      if ($('txtTranslatedSrt')) $('txtTranslatedSrt').value = state.lastSrt;
      emitStudioEvent('vl:cues-updated', { cues: state.lastCues, srt: state.lastSrt });
      closeModal('subEditorModal');
      runPipeline({ reuseSrt: true });
    };
  }

  // ==================== CAPCUT-STYLE FULL-SCREEN POST-PRODUCTION VIDEO EDITOR (iOS PARITY WITH ANDROID) ====================
  function fmtClock(sec) {
    const s = Math.max(0, Number(sec) || 0);
    const m = Math.floor(s / 60);
    const rem = (s - m * 60).toFixed(1).padStart(4, '0');
    return String(m).padStart(2, '0') + ':' + rem;
  }

  function syncResetCutsBtn() {
    if ($('btnResetCuts')) {
      const canReset = Boolean(state.lastResultUrl && state.uncutResultUrl && state.lastResultUrl !== state.uncutResultUrl);
      $('btnResetCuts').style.display = canReset ? 'inline-flex' : 'none';
    }
  }

  const cc = {
    open: false,
    mode: 'cut', // 'cut' | 'visual'
    usingSourcePreview: false,
    duration: 0,
    pxPerSec: 50,
    segments: [], // [{ start, end, deleted }]
    selectedIdx: 0,
    undoStack: [],
    programmaticScroll: false,
    rafId: null,
    skipBadgeTimer: null,
    loadedThumbUrl: '',
    thumbGenId: 0,
    mirrorH: false,
    cropTopPct: 0,
    cropBottomPct: 0,
    subMarginV: 16,
    subSize: 32,
    subTouched: false,
    syncBlur: true,
    blur: { x: 0.08, y: 0.74, w: 0.84, h: 0.13 },
    cues: [],
    exportAbort: null,
  };

  function ccHasVisualChanges() {
    return Boolean(cc.mirrorH || cc.cropTopPct > 0 || cc.cropBottomPct > 0 || cc.subTouched);
  }

  function ccFitVideoBox() {
    const stage = $('ccStage');
    const box = $('ccVideoBox');
    const v = $('ccVideo');
    if (!stage || !box || !v) return;
    const vw = v.videoWidth || state.videoWidth || 720;
    const vh = v.videoHeight || state.videoHeight || 1280;
    const sw = Math.max(80, stage.clientWidth - 8);
    const sh = Math.max(80, stage.clientHeight - 8);
    const scale = Math.min(sw / vw, sh / vh);
    box.style.width = `${Math.max(60, Math.round(vw * scale))}px`;
    box.style.height = `${Math.max(60, Math.round(vh * scale))}px`;
    ccUpdateVisualPreview();
  }

  function ccGetLiveSubTextAt(sec) {
    const t = Number(sec) || 0;
    const found = cc.cues.find((b) => t >= b.start && t <= b.end);
    const clean = (txt) => finalSanitizeSubtitle(extractSpeakerTag(txt).text);
    if (found) {
      const s = clean(found.text);
      return s.length > 58 ? (s.slice(0, 56).trim() + '…') : s;
    }
    if (cc.cues.length) {
      const first = clean(cc.cues[0].text);
      return first.length > 58 ? (first.slice(0, 56).trim() + '…') : first;
    }
    return 'Kéo phụ đề lên/xuống để che chữ gốc\nTất cả câu sau sẽ đồng bộ theo!';
  }

  function ccSyncBlurBehindSub() {
    if (!cc.syncBlur) return;
    const inner = $('ccCropInner');
    const w = (inner && inner.clientWidth) || 200;
    const h = (inner && inner.clientHeight) || 320;
    const refDim = Math.min(w, h) || 200;
    const px = Math.max(10, (cc.subSize / 720) * refDim);
    const maxLines = Math.min(2, Number(state.cfg.subMaxLines) || 2);
    const bgOn = Boolean(state.cfg.subBg);
    const estSubH = px * 1.18 * maxLines + (bgOn ? px * 0.48 : 0);
    const subCenterFromTopFrac = 1 - (cc.subMarginV / 100) - (estSubH * 0.5 / Math.max(40, h));
    cc.blur.y = Math.max(0, Math.min(1 - cc.blur.h, subCenterFromTopFrac - cc.blur.h * 0.5));
  }

  function ccUpdateVisualPreview() {
    const v = $('ccVideo');
    const topMask = $('ccCropTopMask');
    const botMask = $('ccCropBotMask');
    const inner = $('ccCropInner');
    const liveBlur = $('ccLiveBlur');
    const liveSub = $('ccLiveSub');
    const pill = $('ccLiveSubPill');

    const effectivePreviewMirror = cc.usingSourcePreview
      ? (Boolean(state.cfg.mirror) !== Boolean(cc.mirrorH))
      : Boolean(cc.mirrorH);
    if (v) v.style.transform = effectivePreviewMirror ? 'scaleX(-1)' : 'none';
    if ($('btnCcMirror')) {
      $('btnCcMirror').classList.toggle('active', cc.mirrorH);
      $('btnCcMirror').innerHTML = `🔄 Đảo ngược ngang (Né BQ): <strong>${cc.mirrorH ? 'BẬT' : 'TẮT'}</strong>`;
    }
    if ($('lblCcCropTop')) $('lblCcCropTop').textContent = `${cc.cropTopPct}%`;
    if ($('lblCcCropBot')) $('lblCcCropBot').textContent = `${cc.cropBottomPct}%`;
    if ($('rngCcCropTop')) $('rngCcCropTop').value = cc.cropTopPct;
    if ($('rngCcCropBot')) $('rngCcCropBot').value = cc.cropBottomPct;
    if ($('lblCcSubMargin')) $('lblCcSubMargin').textContent = `${Math.round(cc.subMarginV)}%`;
    if ($('rngCcSubMargin')) $('rngCcSubMargin').value = Math.round(cc.subMarginV);
    if ($('lblCcSubSize')) $('lblCcSubSize').textContent = `${cc.subSize}`;
    if ($('rngCcSubSize')) $('rngCcSubSize').value = cc.subSize;

    if (topMask) {
      topMask.style.display = cc.cropTopPct > 0 ? 'flex' : 'none';
      topMask.style.height = `${cc.cropTopPct}%`;
      if ($('lblCcCropTopMask')) $('lblCcCropTopMask').textContent = `✂️ Cắt trên ${cc.cropTopPct}%`;
    }
    if (botMask) {
      botMask.style.display = cc.cropBottomPct > 0 ? 'flex' : 'none';
      botMask.style.height = `${cc.cropBottomPct}%`;
      if ($('lblCcCropBotMask')) $('lblCcCropBotMask').textContent = `✂️ Cắt dưới ${cc.cropBottomPct}%`;
    }
    if (inner) {
      inner.style.top = `${cc.cropTopPct}%`;
      inner.style.bottom = `${cc.cropBottomPct}%`;
    }

    const showOverlay = cc.usingSourcePreview && (cc.mode === 'visual' || cc.subTouched || cc.mirrorH || cc.cropTopPct > 0 || cc.cropBottomPct > 0);
    const subOn = Boolean(state.cfg.subEnabled);
    const blurOn = Boolean(state.cfg.blurEnabled);

    if (liveBlur) {
      if (showOverlay && blurOn) {
        liveBlur.style.display = 'block';
        liveBlur.style.left = `${cc.blur.x * 100}%`;
        liveBlur.style.top = `${cc.blur.y * 100}%`;
        liveBlur.style.width = `${cc.blur.w * 100}%`;
        liveBlur.style.height = `${cc.blur.h * 100}%`;
        const bMode = state.cfg.blurMode || 'blur';
        const bStr = Number(state.cfg.blurStrength) || 16;
        const bPx = Math.max(3, Math.round(bStr * 0.6));
        if (bMode === 'solid') {
          liveBlur.style.background = 'rgba(8, 10, 16, 0.86)';
          liveBlur.style.backdropFilter = 'blur(5px)';
          liveBlur.style.webkitBackdropFilter = 'blur(5px)';
        } else if (bMode === 'blur_dark') {
          liveBlur.style.background = 'rgba(10, 12, 18, 0.42)';
          liveBlur.style.backdropFilter = `blur(${bPx}px)`;
          liveBlur.style.webkitBackdropFilter = `blur(${bPx}px)`;
        } else {
          liveBlur.style.background = 'rgba(255, 255, 255, 0.06)';
          liveBlur.style.backdropFilter = `blur(${bPx}px)`;
          liveBlur.style.webkitBackdropFilter = `blur(${bPx}px)`;
        }
      } else {
        liveBlur.style.display = 'none';
      }
    }

    if (liveSub && pill) {
      if (showOverlay && subOn) {
        liveSub.style.display = 'flex';
        liveSub.style.bottom = `${cc.subMarginV}%`;
        const iw = (inner && inner.clientWidth) || 200;
        const ih = (inner && inner.clientHeight) || 300;
        const refDim = Math.min(iw, ih) || 180;
        const px = Math.max(10, Math.round((cc.subSize / 720) * refDim));
        const bgOn = Boolean(state.cfg.subBg);
        const font = state.cfg.subFont || 'Be Vietnam Pro ExtraBold';
        pill.textContent = ccGetLiveSubTextAt(v ? v.currentTime : 0);
        pill.style.fontFamily = `'${font}', "Be Vietnam Pro", sans-serif`;
        pill.style.fontSize = `${px}px`;
        pill.style.color = state.cfg.subColor || '#ffffff';
        pill.style.background = bgOn ? 'rgba(10, 12, 18, 0.56)' : 'transparent';
        pill.style.boxShadow = bgOn ? '0 0 10px rgba(6, 8, 14, 0.45)' : 'none';
        pill.style.padding = bgOn ? `${Math.max(2, Math.round(px * 0.24))}px ${Math.max(6, Math.round(px * 0.42))}px` : '0 2px';
        pill.style.borderRadius = bgOn ? `${Math.max(5, Math.round(px * 0.36))}px` : '0';
        pill.style.webkitTextStroke = bgOn ? '0.4px rgba(0,0,0,0.55)' : `${Math.max(0.9, px * 0.075).toFixed(1)}px #000`;
        pill.style.textShadow = bgOn ? '0 1px 3px rgba(0,0,0,0.75)' : '0 2px 5px rgba(0,0,0,0.9), 0 0 2px #000';
        const hint = liveSub.querySelector('.cc-sub-drag-hint');
        if (hint) hint.style.display = cc.mode === 'visual' ? 'block' : 'none';
      } else {
        liveSub.style.display = 'none';
      }
    }
    ccUpdateHeaderAndButtons();
  }

  function ccCanRecomposeFromSource() {
    if (!state.videoObjectUrl || !state.videoFile) return false;
    if (state.hasBeenCut) return false;
    if (state.uncutResultUrl && state.lastResultUrl !== state.uncutResultUrl) return false;
    return true;
  }

  function ccSwitchToSourcePreviewIfPossible() {
    if (cc.usingSourcePreview) return true;
    if (!ccCanRecomposeFromSource()) return false;
    const v = $('ccVideo');
    const aud = $('ccDubAudio');
    if (!v) return false;
    const curT = v.currentTime || 0;
    const wasPlaying = !v.paused;
    v.pause();
    cc.usingSourcePreview = true;
    v.muted = true;
    v.src = state.videoObjectUrl;
    v.load();
    if (aud) {
      aud.muted = false;
      aud.src = state.lastResultUrl;
      aud.load();
    }
    v.onloadedmetadata = () => {
      v.currentTime = Math.min(Math.max(0, curT), v.duration || curT);
      if (aud) { try { aud.currentTime = v.currentTime; } catch {} }
      ccFitVideoBox();
      if (wasPlaying) v.play().catch(() => {});
    };
    return true;
  }

  function ccSetMode(nextMode) {
    cc.mode = nextMode === 'visual' ? 'visual' : 'cut';
    const isVis = cc.mode === 'visual';
    if ($('btnCcTabCut')) $('btnCcTabCut').classList.toggle('active', !isVis);
    if ($('btnCcTabVisual')) $('btnCcTabVisual').classList.toggle('active', isVis);
    if ($('ccCutSection')) $('ccCutSection').style.display = isVis ? 'none' : 'block';
    if ($('ccMicroBar')) $('ccMicroBar').style.display = isVis ? 'none' : 'flex';
    if ($('ccZoomWrap')) $('ccZoomWrap').style.display = isVis ? 'none' : 'flex';
    if ($('ccVisualSection')) $('ccVisualSection').style.display = isVis ? 'block' : 'none';
    if (isVis) {
      const canSource = ccSwitchToSourcePreviewIfPossible();
      if ($('ccSubAdjustBox')) $('ccSubAdjustBox').style.display = canSource ? 'block' : 'none';
      if (!canSource && state.videoObjectUrl) {
        showToast('💡 Đang chỉnh trên bản đã cắt — Lật ngang & Cắt góc vẫn hoạt động bình thường! (Muốn kéo phụ đề gốc, bấm ↩️ Bản gốc trước)', '');
      }
    }
    requestAnimationFrame(ccFitVideoBox);
  }

  function ccSaveUndo() {
    cc.undoStack.push({
      segments: cc.segments.map((s) => ({ ...s })),
      selectedIdx: cc.selectedIdx,
    });
    if (cc.undoStack.length > 35) cc.undoStack.shift();
  }

  function ccGetDeletedCuts() {
    const raw = cc.segments
      .filter((s) => s.deleted && s.end >= s.start + 0.04)
      .map((s) => ({ startSec: Number(s.start.toFixed(3)), endSec: Number(s.end.toFixed(3)) }))
      .sort((a, b) => a.startSec - b.startSec);
    const merged = [];
    for (const c of raw) {
      if (merged.length && c.startSec <= merged[merged.length - 1].endSec + 0.04) {
        merged[merged.length - 1].endSec = Math.max(merged[merged.length - 1].endSec, c.endSec);
      } else {
        merged.push({ ...c });
      }
    }
    return merged;
  }

  function ccUpdateHeaderAndButtons() {
    const cuts = ccGetDeletedCuts();
    const cutSec = cuts.reduce((acc, c) => acc + (c.endSec - c.startSec), 0);
    const remain = Math.max(0, cc.duration - cutSec);
    const visTags = [];
    if (cc.mirrorH) visTags.push('Lật');
    if (cc.cropTopPct > 0 || cc.cropBottomPct > 0) visTags.push(`Cắt ${cc.cropTopPct}/${cc.cropBottomPct}%`);
    if (cc.subTouched) visTags.push(`Sub ${Math.round(cc.subMarginV)}%`);
    if ($('ccRemainLbl')) {
      const baseTxt = cuts.length
        ? `Còn ${fmtClock(remain)} (−${cuts.length} đoạn)`
        : `Thời lượng: ${fmtClock(cc.duration)}`;
      $('ccRemainLbl').textContent = visTags.length ? `${baseTxt} · ${visTags.join(' · ')}` : baseTxt;
    }

    const hasAnyEdit = cuts.length > 0 || ccHasVisualChanges();
    if ($('btnCcExport')) {
      $('btnCcExport').disabled = !hasAnyEdit || remain < 0.35;
    }

    const sel = cc.segments[cc.selectedIdx];
    const delBtn = $('btnCcToggleDel');
    if (sel && delBtn) {
      if (sel.deleted) {
        delBtn.classList.remove('danger');
        delBtn.classList.add('restore');
        delBtn.querySelector('.ico').textContent = '♻️';
        $('lblCcToggleDel').textContent = 'Giữ lại';
      } else {
        delBtn.classList.remove('restore');
        delBtn.classList.add('danger');
        delBtn.querySelector('.ico').textContent = '🗑️';
        $('lblCcToggleDel').textContent = 'Xóa đoạn';
      }
    }

    const edgeBar = $('ccEdgeBar');
    if (edgeBar) {
      if (sel && cc.segments.length > 1) {
        edgeBar.style.display = 'flex';
        $('ccEdgeStartLbl').textContent = `Đầu đoạn #${cc.selectedIdx + 1}: ${fmtClock(sel.start)}`;
        $('ccEdgeEndLbl').textContent = `Cuối đoạn #${cc.selectedIdx + 1}: ${fmtClock(sel.end)}`;
      } else {
        edgeBar.style.display = 'none';
      }
    }
  }

  function ccRenderTimeline() {
    const dur = Math.max(0.5, cc.duration);
    const totalW = Math.max(120, Math.round(dur * cc.pxPerSec));
    const inner = $('ccInner');
    const ruler = $('ccRuler');
    const track = $('ccTrack');
    const segLayer = $('ccSegsLayer');
    if (!inner || !ruler || !track || !segLayer) return;

    inner.style.width = `${totalW}px`;
    ruler.style.width = `${totalW}px`;
    track.style.width = `${totalW}px`;

    let stepSec = 10;
    if (cc.pxPerSec >= 110) stepSec = 1;
    else if (cc.pxPerSec >= 65) stepSec = 2;
    else if (cc.pxPerSec >= 35) stepSec = 5;
    else if (dur > 300) stepSec = 15;

    let rulerHtml = '';
    for (let t = 0; t <= dur + 0.01; t += stepSec) {
      const x = Math.round(t * cc.pxPerSec);
      rulerHtml += `<div class="cc-tick" style="left:${x}px;">${fmtClock(t).replace(/\.0$/, '')}</div>`;
    }
    ruler.innerHTML = rulerHtml;

    let segHtml = '';
    cc.segments.forEach((seg, idx) => {
      const left = Math.round(seg.start * cc.pxPerSec);
      const w = Math.max(6, Math.round((seg.end - seg.start) * cc.pxPerSec));
      const cls = `cc-seg${idx === cc.selectedIdx ? ' selected' : ''}${seg.deleted ? ' deleted' : ''}`;
      const segDur = (seg.end - seg.start).toFixed(1) + 's';
      const tag = seg.deleted ? `✂️ BỎ (${segDur})` : `#${idx + 1} · ${segDur}`;
      segHtml += `<div class="${cls}" data-segidx="${idx}" style="left:${left}px;width:${w}px;"><span class="cc-seg-lbl">${tag}</span></div>`;
    });
    segLayer.innerHTML = segHtml;

    segLayer.querySelectorAll('.cc-seg').forEach((el) => {
      el.onclick = (e) => {
        e.stopPropagation();
        const idx = Number(el.dataset.segidx);
        if (!Number.isNaN(idx) && cc.segments[idx]) {
          cc.selectedIdx = idx;
          ccRenderTimeline();
        }
      };
    });

    ccUpdateHeaderAndButtons();
  }

  function ccScrollToTime(sec) {
    const sc = $('ccScroll');
    if (!sc) return;
    const clamped = Math.max(0, Math.min(cc.duration || 0, sec));
    cc.programmaticScroll = true;
    sc.scrollLeft = clamped * cc.pxPerSec;
    if ($('ccClock')) {
      $('ccClock').textContent = `${fmtClock(clamped)} / ${fmtClock(cc.duration)}`;
    }
    requestAnimationFrame(() => { cc.programmaticScroll = false; });
  }

  function ccSeekTo(sec) {
    const v = $('ccVideo');
    if (!v || !cc.duration) return;
    const clamped = Math.max(0, Math.min(cc.duration, sec));
    v.currentTime = clamped;
    const foundIdx = cc.segments.findIndex((s) => clamped >= s.start - 0.01 && clamped <= s.end + 0.01);
    if (foundIdx >= 0 && foundIdx !== cc.selectedIdx) {
      cc.selectedIdx = foundIdx;
      ccRenderTimeline();
    }
    ccScrollToTime(clamped);
  }

  // Client-side filmstrip thumbnails (100% on-device iPhone Safari, zero server calls!)
  async function ccLoadFilmstripThumbs(videoUrl, dur) {
    const box = $('ccThumbs');
    if (!box || !videoUrl || !dur) return;
    if (cc.loadedThumbUrl === videoUrl && box.children.length > 0) return;
    cc.loadedThumbUrl = videoUrl;
    const myGenId = ++cc.thumbGenId;
    box.innerHTML = '';

    const tv = document.createElement('video');
    tv.muted = true;
    tv.playsInline = true;
    tv.setAttribute('webkit-playsinline', '');
    tv.preload = 'auto';
    tv.src = videoUrl;

    try {
      await new Promise((resolve, reject) => {
        const ok = () => { tv.removeEventListener('error', err); resolve(); };
        const err = () => { tv.removeEventListener('loadedmetadata', ok); reject(new Error('thumb-err')); };
        tv.addEventListener('loadedmetadata', ok, { once: true });
        tv.addEventListener('error', err, { once: true });
        tv.load();
      });
      if (!cc.open || myGenId !== cc.thumbGenId) return;

      const count = Math.max(6, Math.min(12, Math.ceil(dur / 8)));
      const cv = document.createElement('canvas');
      cv.width = 72;
      cv.height = 104;
      const ctx = cv.getContext('2d', { alpha: false });
      const vw = tv.videoWidth || 720;
      const vh = tv.videoHeight || 1280;

      for (let i = 0; i < count; i++) {
        if (!cc.open || myGenId !== cc.thumbGenId) break;
        const t = Math.min(Math.max(0.05, dur - 0.05), ((i + 0.5) / count) * dur);
        await new Promise((resolve) => {
          let done = false;
          const finish = () => { if (!done) { done = true; resolve(); } };
          const timer = setTimeout(finish, 750);
          tv.addEventListener('seeked', () => { clearTimeout(timer); finish(); }, { once: true });
          try { tv.currentTime = t; } catch { clearTimeout(timer); finish(); }
        });
        if (!cc.open || myGenId !== cc.thumbGenId) break;

        // Cover-crop frame into thumbnail canvas
        const srcRatio = vw / Math.max(1, vh);
        const dstRatio = cv.width / cv.height;
        let sx = 0, sy = 0, sw = vw, sh = vh;
        if (srcRatio > dstRatio) {
          sw = vh * dstRatio;
          sx = (vw - sw) * 0.5;
        } else {
          sh = vw / dstRatio;
          sy = (vh - sh) * 0.5;
        }
        ctx.drawImage(tv, sx, sy, sw, sh, 0, 0, cv.width, cv.height);
        const img = document.createElement('img');
        img.src = cv.toDataURL('image/jpeg', 0.55);
        img.alt = '';
        box.appendChild(img);
      }
    } catch {} finally {
      try { tv.pause(); tv.removeAttribute('src'); tv.load(); } catch {}
    }
  }

  function ccShowSkipPill() {
    const p = $('ccSkipPill');
    if (!p) return;
    p.style.display = 'block';
    if (cc.skipBadgeTimer) clearTimeout(cc.skipBadgeTimer);
    cc.skipBadgeTimer = setTimeout(() => { p.style.display = 'none'; }, 1000);
  }

  function ccStartPlaybackLoop() {
    if (cc.rafId) cancelAnimationFrame(cc.rafId);
    const v = $('ccVideo');
    const tick = () => {
      if (!cc.open || !v || v.paused) {
        cc.rafId = null;
        return;
      }
      let cur = v.currentTime || 0;
      const curSeg = cc.segments.find((s) => cur >= s.start && cur < s.end - 0.03);
      if (curSeg && curSeg.deleted) {
        const nextKept = cc.segments.find((s) => !s.deleted && s.start >= curSeg.end - 0.02);
        if (nextKept) {
          v.currentTime = nextKept.start;
          cur = nextKept.start;
          ccShowSkipPill();
        } else {
          v.pause();
          cc.rafId = null;
          return;
        }
      }
      const idx = cc.segments.findIndex((s) => cur >= s.start && cur <= s.end);
      if (idx >= 0 && idx !== cc.selectedIdx) {
        cc.selectedIdx = idx;
        ccRenderTimeline();
      }
      ccScrollToTime(cur);
      if (cc.usingSourcePreview && $('ccLiveSubPill')) {
        $('ccLiveSubPill').textContent = ccGetLiveSubTextAt(cur);
      }
      cc.rafId = requestAnimationFrame(tick);
    };
    cc.rafId = requestAnimationFrame(tick);
  }

  function openCapcutEditor() {
    if (!state.lastResultUrl || !state.lastResultBlob) {
      return showToast('Chưa có video thành phẩm để chỉnh sửa hậu kỳ!', 'err');
    }
    if (state.busy) return showToast('Đang có tác vụ khác đang chạy!', 'err');
    $('resultVideo')?.pause();
    const modal = $('capcutModal');
    const v = $('ccVideo');
    const aud = $('ccDubAudio');
    if (!modal || !v) return;

    cc.open = true;
    cc.mode = 'cut';
    cc.usingSourcePreview = false;
    cc.mirrorH = false;
    cc.cropTopPct = 0;
    cc.cropBottomPct = 0;
    cc.subMarginV = Number(state.cfg.subMarginV) || 16;
    cc.subSize = Number(state.cfg.subSize) || 32;
    cc.subTouched = false;
    cc.syncBlur = !$('chkCcSyncBlur') || $('chkCcSyncBlur').checked;
    cc.blur = { ...state.cfg.blurRect };
    cc.cues = state.lastCues?.length ? state.lastCues : parseSrt($('txtTranslatedSrt')?.value || state.lastSrt || '');
    cc.undoStack = [];
    cc.pxPerSec = 50;
    if ($('rngCcZoom')) $('rngCcZoom').value = 50;
    if ($('ccExportOverlay')) $('ccExportOverlay').classList.remove('open');
    if (aud) { aud.pause(); aud.removeAttribute('src'); aud.load(); }
    v.muted = false;
    v.style.transform = 'none';
    ccSetMode('cut');
    modal.classList.add('open');

    v.src = state.lastResultUrl;
    v.load();
    v.onloadedmetadata = () => {
      cc.duration = Math.max(0.5, Number(v.duration) || state.lastExportOutDur || 1);
      cc.segments = [{ start: 0, end: cc.duration, deleted: false }];
      cc.selectedIdx = 0;
      cc.pxPerSec = cc.duration > 180 ? 30 : (cc.duration < 25 ? 80 : 50);
      if ($('rngCcZoom')) $('rngCcZoom').value = cc.pxPerSec;
      ccRenderTimeline();
      ccScrollToTime(0);
      ccFitVideoBox();
      ccLoadFilmstripThumbs(state.lastResultUrl, cc.duration);
    };
  }

  function closeCapcutEditor() {
    cc.open = false;
    cc.thumbGenId++;
    if (cc.rafId) { cancelAnimationFrame(cc.rafId); cc.rafId = null; }
    const v = $('ccVideo');
    const aud = $('ccDubAudio');
    if (v) { v.pause(); v.muted = false; }
    if (aud) { aud.pause(); }
    if ($('capcutModal')) $('capcutModal').classList.remove('open');
  }

  if ($('btnOpenCapcut')) $('btnOpenCapcut').onclick = openCapcutEditor;
  if ($('btnVideoOverlayEdit')) $('btnVideoOverlayEdit').onclick = openCapcutEditor;
  if ($('btnCcClose')) $('btnCcClose').onclick = closeCapcutEditor;
  if ($('btnCcTabCut')) $('btnCcTabCut').onclick = () => ccSetMode('cut');
  if ($('btnCcTabVisual')) $('btnCcTabVisual').onclick = () => ccSetMode('visual');
  window.addEventListener('resize', () => { if (cc.open) ccFitVideoBox(); });

  // Visual Edit Controls: Mirror H, Top/Bottom Crop, Synced Subtitle Height + Direct Finger Drag!
  if ($('btnCcMirror')) {
    $('btnCcMirror').onclick = () => {
      ccSwitchToSourcePreviewIfPossible();
      cc.mirrorH = !cc.mirrorH;
      ccUpdateVisualPreview();
      showToast(cc.mirrorH ? '🔄 Đã bật đảo ngược ngang (chữ Việt vẫn giữ đúng chiều!)' : 'Đã tắt đảo ngược ngang', 'ok');
    };
  }
  if ($('btnCcVisualReset')) {
    $('btnCcVisualReset').onclick = () => {
      cc.mirrorH = false;
      cc.cropTopPct = 0;
      cc.cropBottomPct = 0;
      cc.subMarginV = Number(state.cfg.subMarginV) || 16;
      cc.subSize = Number(state.cfg.subSize) || 32;
      cc.blur = { ...state.cfg.blurRect };
      cc.subTouched = false;
      ccUpdateVisualPreview();
      showToast('↺ Đã đặt lại Lật / Cắt góc / Phụ đề về mặc định!', 'ok');
    };
  }
  if ($('rngCcCropTop')) {
    $('rngCcCropTop').oninput = () => {
      ccSwitchToSourcePreviewIfPossible();
      cc.cropTopPct = Math.max(0, Math.min(25, Number($('rngCcCropTop').value) || 0));
      if (cc.cropTopPct + cc.cropBottomPct > 44) cc.cropBottomPct = Math.max(0, 44 - cc.cropTopPct);
      ccUpdateVisualPreview();
    };
  }
  if ($('rngCcCropBot')) {
    $('rngCcCropBot').oninput = () => {
      ccSwitchToSourcePreviewIfPossible();
      cc.cropBottomPct = Math.max(0, Math.min(25, Number($('rngCcCropBot').value) || 0));
      if (cc.cropTopPct + cc.cropBottomPct > 44) cc.cropTopPct = Math.max(0, 44 - cc.cropBottomPct);
      ccUpdateVisualPreview();
    };
  }
  document.querySelectorAll('.cc-mini-btn[data-crop]').forEach((btn) => {
    btn.onclick = () => {
      ccSwitchToSourcePreviewIfPossible();
      const which = btn.dataset.crop;
      const d = Number(btn.dataset.delta) || 0;
      if (which === 'top') {
        cc.cropTopPct = Math.max(0, Math.min(25, cc.cropTopPct + d));
        if (cc.cropTopPct + cc.cropBottomPct > 44) cc.cropBottomPct = Math.max(0, 44 - cc.cropTopPct);
      } else {
        cc.cropBottomPct = Math.max(0, Math.min(25, cc.cropBottomPct + d));
        if (cc.cropTopPct + cc.cropBottomPct > 44) cc.cropTopPct = Math.max(0, 44 - cc.cropBottomPct);
      }
      ccUpdateVisualPreview();
    };
  });
  if ($('rngCcSubMargin')) {
    $('rngCcSubMargin').oninput = () => {
      ccSwitchToSourcePreviewIfPossible();
      cc.subMarginV = Math.max(2, Math.min(45, Number($('rngCcSubMargin').value) || 12));
      cc.subTouched = true;
      ccSyncBlurBehindSub();
      ccUpdateVisualPreview();
    };
  }
  if ($('rngCcSubSize')) {
    $('rngCcSubSize').oninput = () => {
      ccSwitchToSourcePreviewIfPossible();
      cc.subSize = Math.max(20, Math.min(60, Number($('rngCcSubSize').value) || 32));
      cc.subTouched = true;
      ccSyncBlurBehindSub();
      ccUpdateVisualPreview();
    };
  }
  if ($('chkCcSyncBlur')) {
    $('chkCcSyncBlur').onchange = () => {
      cc.syncBlur = $('chkCcSyncBlur').checked;
      if (cc.syncBlur) {
        ccSyncBlurBehindSub();
        ccUpdateVisualPreview();
      }
    };
  }

  // Direct finger/mouse vertical drag of #ccLiveSub right on top of the live video!
  (function initCcSubDrag() {
    const el = $('ccLiveSub');
    if (!el) return;
    let dragging = false, startY = 0, origMargin = 16;
    const getY = (e) => (e.touches ? e.touches[0].clientY : e.clientY);
    const onStart = (e) => {
      e.preventDefault();
      e.stopPropagation();
      ccSwitchToSourcePreviewIfPossible();
      dragging = true;
      startY = getY(e);
      origMargin = cc.subMarginV;
    };
    const onMove = (e) => {
      if (!dragging) return;
      e.preventDefault();
      const inner = $('ccCropInner');
      const h = (inner && inner.clientHeight) || 240;
      const dy = getY(e) - startY;
      cc.subMarginV = Math.max(2, Math.min(45, origMargin - (dy / h) * 100));
      cc.subTouched = true;
      ccSyncBlurBehindSub();
      ccUpdateVisualPreview();
    };
    const onEnd = () => { dragging = false; };
    el.addEventListener('mousedown', onStart);
    el.addEventListener('touchstart', onStart, { passive: false });
    window.addEventListener('mousemove', onMove);
    window.addEventListener('touchmove', onMove, { passive: false });
    window.addEventListener('mouseup', onEnd);
    window.addEventListener('touchend', onEnd);
  })();

  if ($('ccVideo')) {
    const ccVid = $('ccVideo');
    const ccAud = $('ccDubAudio');
    const syncAudTime = (t) => {
      if (cc.usingSourcePreview && ccAud && ccAud.src) {
        try {
          if (Math.abs((ccAud.currentTime || 0) - t) > 0.14) ccAud.currentTime = t;
        } catch {}
      }
    };
    const togglePlay = () => {
      if (!cc.duration) return;
      if (ccVid.paused) {
        const cur = ccVid.currentTime || 0;
        const curSeg = cc.segments.find((s) => cur >= s.start && cur < s.end - 0.03);
        if (curSeg && curSeg.deleted) {
          const nextKept = cc.segments.find((s) => !s.deleted && s.start >= curSeg.end - 0.02)
            || cc.segments.find((s) => !s.deleted);
          if (nextKept) ccVid.currentTime = nextKept.start;
        }
        syncAudTime(ccVid.currentTime || 0);
        ccVid.play().catch(() => {});
        if (cc.usingSourcePreview && ccAud && ccAud.src) ccAud.play().catch(() => {});
      } else {
        ccVid.pause();
      }
    };
    ccVid.onclick = togglePlay;
    if ($('btnCcPlay')) $('btnCcPlay').onclick = togglePlay;
    ccVid.addEventListener('play', () => {
      if ($('btnCcPlay')) $('btnCcPlay').textContent = '⏸️';
      if ($('ccPlayCircle')) $('ccPlayCircle').style.opacity = '0';
      if (cc.usingSourcePreview && ccAud && ccAud.src) {
        syncAudTime(ccVid.currentTime || 0);
        ccAud.play().catch(() => {});
      }
      ccStartPlaybackLoop();
    });
    ccVid.addEventListener('pause', () => {
      if ($('btnCcPlay')) $('btnCcPlay').textContent = '▶️';
      if ($('ccPlayCircle')) $('ccPlayCircle').style.opacity = '1';
      if (ccAud) ccAud.pause();
      if (cc.rafId) { cancelAnimationFrame(cc.rafId); cc.rafId = null; }
    });
    ccVid.addEventListener('seeked', () => {
      syncAudTime(ccVid.currentTime || 0);
      if (cc.usingSourcePreview && $('ccLiveSubPill')) {
        $('ccLiveSubPill').textContent = ccGetLiveSubTextAt(ccVid.currentTime || 0);
      }
    });
  }

  // Timeline drag/scroll scrubs video smoothly under fixed white center playhead
  if ($('ccScroll')) {
    let scrollDebounce = null;
    $('ccScroll').addEventListener('scroll', () => {
      if (cc.programmaticScroll || !cc.open || !cc.duration) return;
      const v = $('ccVideo');
      if (v && !v.paused) v.pause();
      const t = Math.max(0, Math.min(cc.duration, $('ccScroll').scrollLeft / cc.pxPerSec));
      if ($('ccClock')) $('ccClock').textContent = `${fmtClock(t)} / ${fmtClock(cc.duration)}`;
      if (v) v.currentTime = t;
      if (scrollDebounce) clearTimeout(scrollDebounce);
      scrollDebounce = setTimeout(() => {
        const idx = cc.segments.findIndex((s) => t >= s.start - 0.01 && t <= s.end + 0.01);
        if (idx >= 0 && idx !== cc.selectedIdx) {
          cc.selectedIdx = idx;
          ccRenderTimeline();
        }
      }, 80);
    }, { passive: true });
  }

  function ccSetZoom(newPx) {
    const v = $('ccVideo');
    const cur = v ? (v.currentTime || 0) : 0;
    cc.pxPerSec = Math.max(20, Math.min(160, Math.round(newPx)));
    if ($('rngCcZoom')) $('rngCcZoom').value = cc.pxPerSec;
    ccRenderTimeline();
    ccScrollToTime(cur);
  }
  if ($('rngCcZoom')) $('rngCcZoom').oninput = () => ccSetZoom(Number($('rngCcZoom').value) || 50);
  if ($('btnCcZoomOut')) $('btnCcZoomOut').onclick = () => ccSetZoom(cc.pxPerSec - 20);
  if ($('btnCcZoomIn')) $('btnCcZoomIn').onclick = () => ccSetZoom(cc.pxPerSec + 20);

  // Fine-tune +/- step buttons (-5s, -1s, -0.1s, +0.1s, +1s, +5s) with press-and-hold repeat
  document.querySelectorAll('.cc-step-btn').forEach((btn) => {
    const delta = Number(btn.dataset.step) || 0;
    let holdTimer = null;
    let holdInterval = null;
    const stepOnce = () => {
      const v = $('ccVideo');
      if (!v || !cc.duration) return;
      if (!v.paused) v.pause();
      ccSeekTo((v.currentTime || 0) + delta);
    };
    const stopHold = () => {
      if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
      if (holdInterval) { clearInterval(holdInterval); holdInterval = null; }
    };
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      stepOnce();
      stopHold();
      holdTimer = setTimeout(() => { holdInterval = setInterval(stepOnce, 120); }, 340);
    });
    btn.addEventListener('pointerup', stopHold);
    btn.addEventListener('pointerleave', stopHold);
    btn.addEventListener('pointercancel', stopHold);
  });

  // Fine-tune +/- edge boundary adjust buttons for selected segment
  document.querySelectorAll('.cc-edge-btn').forEach((btn) => {
    btn.onclick = () => {
      const seg = cc.segments[cc.selectedIdx];
      if (!seg) return;
      const edge = btn.dataset.edge;
      const delta = Number(btn.dataset.delta) || 0;
      const minLen = 0.05;
      if (edge === 'start') {
        if (cc.selectedIdx === 0) return showToast('Đây là mép đầu 00:00 của video!', 'err');
        const prev = cc.segments[cc.selectedIdx - 1];
        const nextVal = Math.max(prev.start + minLen, Math.min(seg.end - minLen, seg.start + delta));
        ccSaveUndo();
        prev.end = nextVal;
        seg.start = nextVal;
        ccRenderTimeline();
        ccSeekTo(nextVal);
      } else if (edge === 'end') {
        if (cc.selectedIdx >= cc.segments.length - 1) return showToast('Đây là mép cuối của video!', 'err');
        const next = cc.segments[cc.selectedIdx + 1];
        const nextVal = Math.max(seg.start + minLen, Math.min(next.end - minLen, seg.end + delta));
        ccSaveUndo();
        seg.end = nextVal;
        next.start = nextVal;
        ccRenderTimeline();
        ccSeekTo(nextVal);
      }
    };
  });

  // Anti-Copyright Micro-Cut (0.1s / 0.2s / 0.3s / 0.5s) + Auto-Sprinkle + Split/Delete/Trim/Undo
  let ccMicroDur = 0.1;

  function ccApplyCutRangeOnSegments(cutStart, cutEnd) {
    const nextSegs = [];
    for (const seg of cc.segments) {
      if (seg.end <= cutStart + 0.005 || seg.start >= cutEnd - 0.005) {
        nextSegs.push({ ...seg });
        continue;
      }
      if (seg.start < cutStart - 0.005) {
        nextSegs.push({ start: seg.start, end: cutStart, deleted: seg.deleted });
      }
      const midS = Math.max(seg.start, cutStart);
      const midE = Math.min(seg.end, cutEnd);
      if (midE > midS + 0.005) {
        nextSegs.push({ start: midS, end: midE, deleted: true });
      }
      if (seg.end > cutEnd + 0.005) {
        nextSegs.push({ start: cutEnd, end: seg.end, deleted: seg.deleted });
      }
    }
    cc.segments = nextSegs;
  }

  if ($('ccMicroPills')) {
    $('ccMicroPills').querySelectorAll('.cc-mpill').forEach((b) => {
      b.onclick = () => {
        ccMicroDur = Number(b.dataset.mdur) || 0.1;
        $('ccMicroPills').querySelectorAll('.cc-mpill').forEach((x) => x.classList.toggle('active', x === b));
        if ($('btnCcMicroCut')) $('btnCcMicroCut').textContent = `⚡ Cắt ${ccMicroDur}s tại đây`;
      };
    });
  }

  if ($('btnCcMicroCut')) {
    $('btnCcMicroCut').onclick = () => {
      const v = $('ccVideo');
      if (!v || !cc.duration) return;
      if (!v.paused) v.pause();
      const cur = v.currentTime || 0;
      let cStart = cur;
      let cEnd = cur + ccMicroDur;
      if (cEnd > cc.duration) {
        cEnd = cc.duration;
        cStart = Math.max(0, cEnd - ccMicroDur);
      }
      if (cEnd - cStart < 0.04) return showToast('Video quá ngắn để cắt thêm!', 'err');
      ccSaveUndo();
      ccApplyCutRangeOnSegments(cStart, cEnd);
      const delIdx = cc.segments.findIndex((s) => s.deleted && Math.abs(s.start - cStart) < 0.02);
      if (delIdx >= 0) cc.selectedIdx = delIdx;
      ccRenderTimeline();
      showToast(`⚡ Đã đánh dấu cắt ${ccMicroDur}s né BQ (${fmtClock(cStart)} → ${fmtClock(cEnd)})`, 'ok');
    };
  }

  if ($('btnCcAutoSprinkle')) {
    $('btnCcAutoSprinkle').onclick = () => {
      if (!cc.duration || cc.duration < 3) return showToast('Video quá ngắn để tự rải cắt!', 'err');
      const everySec = Math.max(3, Number($('selCcSprinkle')?.value) || 8);
      if (everySec <= ccMicroDur + 1) return showToast('Khoảng cách rải phải lớn hơn độ dài cắt!', 'err');
      ccSaveUndo();
      let count = 0;
      for (let t = everySec; t < cc.duration - 1.0; t += everySec) {
        const cEnd = Math.min(cc.duration - 0.2, t + ccMicroDur);
        if (cEnd - t >= 0.04) {
          ccApplyCutRangeOnSegments(t, cEnd);
          count++;
        }
      }
      if (count === 0) {
        cc.undoStack.pop();
        return showToast(`Video ngắn hơn ${everySec}s — chọn khoảng rải nhỏ hơn (VD: Mỗi 5s) hoặc dùng nút Cắt ${ccMicroDur}s tại đây!`, 'err');
      }
      cc.selectedIdx = Math.min(cc.selectedIdx, cc.segments.length - 1);
      ccRenderTimeline();
      showToast(`🎯 Đã tự rải ${count} điểm cắt ${ccMicroDur}s (mỗi ${everySec}s) né bản quyền!`, 'ok');
    };
  }

  if ($('btnCcSplit')) {
    $('btnCcSplit').onclick = () => {
      const v = $('ccVideo');
      if (!v || !cc.duration) return;
      if (!v.paused) v.pause();
      const t = v.currentTime || 0;
      const idx = cc.segments.findIndex((s) => t >= s.start + 0.05 && t <= s.end - 0.05);
      if (idx < 0) return showToast('Di chuyển vạch trắng cách mép ít nhất 0.05s để Tách!', 'err');
      ccSaveUndo();
      const cur = cc.segments[idx];
      cc.segments.splice(idx, 1,
        { start: cur.start, end: t, deleted: cur.deleted },
        { start: t, end: cur.end, deleted: cur.deleted }
      );
      cc.selectedIdx = idx + 1;
      ccRenderTimeline();
      showToast(`✂️ Đã tách tại ${fmtClock(t)}! Chạm chọn đoạn thừa rồi bấm Xóa.`, 'ok');
    };
  }

  if ($('btnCcToggleDel')) {
    $('btnCcToggleDel').onclick = () => {
      const seg = cc.segments[cc.selectedIdx];
      if (!seg) return;
      if (!seg.deleted && cc.segments.filter((s) => !s.deleted).length <= 1) {
        return showToast('Hãy Tách video thành ít nhất 2 đoạn trước khi xóa đoạn thừa!', 'err');
      }
      ccSaveUndo();
      seg.deleted = !seg.deleted;
      ccRenderTimeline();
      showToast(seg.deleted
        ? `🗑️ Đã đánh dấu cắt bỏ đoạn #${cc.selectedIdx + 1} (${fmtClock(seg.start)} → ${fmtClock(seg.end)})`
        : `♻️ Đã giữ lại đoạn #${cc.selectedIdx + 1}`, 'ok');
    };
  }

  if ($('btnCcTrimLeft')) {
    $('btnCcTrimLeft').onclick = () => {
      const v = $('ccVideo');
      if (!v || !cc.duration) return;
      if (!v.paused) v.pause();
      const t = v.currentTime || 0;
      const idx = cc.segments.findIndex((s) => t >= s.start + 0.05 && t <= s.end - 0.05);
      if (idx < 0) return showToast('Đặt vạch trắng vào bên trong đoạn cần cắt bỏ phần bên trái!', 'err');
      ccSaveUndo();
      const cur = cc.segments[idx];
      cc.segments.splice(idx, 1,
        { start: cur.start, end: t, deleted: true },
        { start: t, end: cur.end, deleted: cur.deleted }
      );
      cc.selectedIdx = idx + 1;
      ccRenderTimeline();
      showToast(`◀️ Đã cắt bỏ phần bên trái (${fmtClock(cur.start)} → ${fmtClock(t)})`, 'ok');
    };
  }

  if ($('btnCcTrimRight')) {
    $('btnCcTrimRight').onclick = () => {
      const v = $('ccVideo');
      if (!v || !cc.duration) return;
      if (!v.paused) v.pause();
      const t = v.currentTime || 0;
      const idx = cc.segments.findIndex((s) => t >= s.start + 0.05 && t <= s.end - 0.05);
      if (idx < 0) return showToast('Đặt vạch trắng vào bên trong đoạn cần cắt bỏ phần bên phải!', 'err');
      ccSaveUndo();
      const cur = cc.segments[idx];
      cc.segments.splice(idx, 1,
        { start: cur.start, end: t, deleted: cur.deleted },
        { start: t, end: cur.end, deleted: true }
      );
      cc.selectedIdx = idx;
      ccRenderTimeline();
      showToast(`▶️ Đã cắt bỏ phần bên phải (${fmtClock(t)} → ${fmtClock(cur.end)})`, 'ok');
    };
  }

  if ($('btnCcUndo')) {
    $('btnCcUndo').onclick = () => {
      if (!cc.undoStack.length) return showToast('Không có thao tác nào để hoàn tác!', 'err');
      const snap = cc.undoStack.pop();
      cc.segments = snap.segments;
      cc.selectedIdx = Math.min(snap.selectedIdx, Math.max(0, cc.segments.length - 1));
      ccRenderTimeline();
      showToast('↩️ Đã hoàn tác!', 'ok');
    };
  }

  if ($('btnCcCancelExport')) {
    $('btnCcCancelExport').onclick = () => {
      cc.exportAbort?.abort();
    };
  }

  if ($('btnCcExport')) {
    $('btnCcExport').onclick = async () => {
      const cuts = ccGetDeletedCuts();
      const hasVisual = ccHasVisualChanges();
      if (!state.lastResultBlob || (!cuts.length && !hasVisual)) return;

      const v = $('ccVideo');
      const aud = $('ccDubAudio');
      if (v) v.pause();
      if (aud) aud.pause();

      // Unlock AudioContext on iOS Safari synchronously inside button click gesture!
      startIosAudioKeepAlive();

      cc.exportAbort = new AbortController();
      $('btnCcExport').disabled = true;
      $('btnCcClose').disabled = true;
      $('ccExportOverlay').classList.add('open');
      $('ccExportFill').style.width = '6%';

      const actions = [];
      if (cuts.length) actions.push(`cắt ${cuts.length} đoạn`);
      if (cc.mirrorH) actions.push('đảo ngược ngang');
      if (cc.cropTopPct > 0 || cc.cropBottomPct > 0) actions.push(`cắt góc ${cc.cropTopPct}%/${cc.cropBottomPct}%`);
      if (cc.subTouched) actions.push(`đồng bộ phụ đề ${Math.round(cc.subMarginV)}%`);
      $('ccExportMsg').textContent = `Đang xuất hậu kỳ (${actions.join(' + ')})...`;

      const needsRecompose = cc.usingSourcePreview && hasVisual && ccCanRecomposeFromSource();
      let recomposeDrawOpts = null;
      if (needsRecompose) {
        const baseOpts = buildDrawOpts(false);
        recomposeDrawOpts = {
          ...baseOpts,
          mirror: Boolean(state.cfg.mirror) !== Boolean(cc.mirrorH),
          blurRect: cc.syncBlur ? { ...cc.blur } : { ...state.cfg.blurRect },
          subMarginV: Math.round(cc.subMarginV),
          subSize: cc.subSize,
          cues: cc.cues,
        };
      }

      try {
        const postRes = await exportPostEditedMp4({
          sourceVideoEl: needsRecompose ? $('sourceVideo') : null,
          resultVideoUrl: state.lastResultUrl,
          resultBlob: state.lastResultBlob,
          masterAudioBuffer: needsRecompose ? state.lastMasterAudioBuffer : null,
          durationSec: cc.duration,
          cuts,
          mirrorH: cc.mirrorH,
          cropTopPct: cc.cropTopPct,
          cropBottomPct: cc.cropBottomPct,
          recomposeFromSource: needsRecompose,
          quality: state.cfg.quality,
          enginePreference: state.cfg.exportEngine,
          drawOpts: recomposeDrawOpts,
          audioCtx: sharedExportAudioCtx,
          onProgress: (pct, msg) => {
            if ($('ccExportFill')) $('ccExportFill').style.width = `${Math.max(4, Math.min(100, pct))}%`;
            if ($('ccExportMsg') && msg) $('ccExportMsg').textContent = `${msg} (${pct}%)`;
          },
          signal: cc.exportAbort.signal,
        });

        // Sync dragged subtitle height & blur position back to main config so it persists!
        if (cc.subTouched) {
          state.cfg.subMarginV = Math.round(cc.subMarginV);
          state.cfg.subSize = cc.subSize;
          if (cc.syncBlur) state.cfg.blurRect = { ...cc.blur };
          saveConfig();
          syncUiFromConfig();
          renderPreviewCanvas();
        }

        if (state.lastResultUrl && state.lastResultUrl !== state.uncutResultUrl) {
          URL.revokeObjectURL(state.lastResultUrl);
        }
        state.lastResultBlob = postRes.blob;
        state.lastResultUrl = URL.createObjectURL(postRes.blob);
        state.lastResultExt = postRes.mimeType.includes('webm') ? 'webm' : 'mp4';
        state.hasBeenCut = true;
        state.lastExportOutDur = postRes.durationSec;
        cc.loadedThumbUrl = '';

        const rv = $('resultVideo');
        if (rv) {
          rv.muted = false;
          rv.volume = 1.0;
          rv.src = state.lastResultUrl;
          rv.load();
        }

        const mb = (postRes.blob.size / (1024 * 1024)).toFixed(2);
        if ($('resultMeta')) {
          $('resultMeta').textContent = `✂️ Đã hậu kỳ · ${fmtClock(postRes.durationSec)} · ${mb} MB · ${postRes.engineUsed}`;
        }
        if (typeof window._pushWebHistory === 'function') {
          window._pushWebHistory({
            name: (state.videoFile?.name || 'Video').replace(/\.[^.]+$/, '') + `_edited.${state.lastResultExt}`,
            sizeMb: mb,
            duration: Math.round(postRes.durationSec),
            cueCount: cc.cues.length,
            srt: state.lastSrt,
            blob: postRes.blob,
            createdAt: Date.now(),
          });
        }

        closeCapcutEditor();
        syncResetCutsBtn();
        emitStudioEvent('vl:export-done', {
          blob: postRes.blob,
          url: state.lastResultUrl,
          ext: state.lastResultExt,
          sizeMb: mb,
          durationSec: postRes.durationSec,
          engineUsed: postRes.engineUsed,
          postEdited: true,
          sourceName: state.videoFile?.name || 'VanLinh_Auto',
        });
        showToast(document.body.classList.contains('is-desktop-pc') ? '✅ Đã xuất bản hậu kỳ xong! Bấm "Lưu Video MP4" nhé!' : '✅ Đã xuất bản hậu kỳ xong! Bấm "Lưu vào Ảnh iPhone" nhé!', 'ok');
      } catch (err) {
        const msg = err?.message || String(err);
        showToast(msg.includes('Đã hủy') ? '⏹️ Đã hủy xuất hậu kỳ.' : `Lỗi hậu kỳ: ${msg}`, msg.includes('Đã hủy') ? '' : 'err');
      } finally {
        stopIosAudioKeepAlive();
        cc.exportAbort = null;
        $('btnCcExport').disabled = false;
        $('btnCcClose').disabled = false;
        $('ccExportOverlay').classList.remove('open');
      }
    };
  }

  if ($('btnResetCuts')) {
    $('btnResetCuts').onclick = () => {
      if (!state.uncutResultBlob || !state.uncutResultUrl) return;
      if (state.lastResultUrl && state.lastResultUrl !== state.uncutResultUrl) {
        URL.revokeObjectURL(state.lastResultUrl);
      }
      state.lastResultBlob = state.uncutResultBlob;
      state.lastResultUrl = state.uncutResultUrl;
      state.hasBeenCut = false;
      cc.loadedThumbUrl = '';
      const rv = $('resultVideo');
      if (rv) {
        rv.src = state.lastResultUrl;
        rv.load();
      }
      syncResetCutsBtn();
      showToast('↩️ Đã khôi phục bản video gốc chưa cắt sửa!', 'ok');
    };
  }
})();
