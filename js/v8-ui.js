/**
 * Van Linh AuTo v8.0.0 — Unified Big Update UI Controller (PC Studio Pro + iPhone Web)
 * Mounts all 4 Pillars seamlessly into both Desktop (/pc/) and Mobile (/) layouts:
 *  1. Kho Phụ Đề Viral 2027 (8 Animated Templates + AI Keyword Highlight + Auto-Emoji)
 *  2. Auto-SFX Thông Minh (Toggle + Volume + 16-SFX Live Audition Grid)
 *  3. Cloud Sync Preset Button + Trí Nhớ Bộ Phim (Series Memory Manager)
 *  4. Khiên Né Bản Quyền v8.0 (1-Tap Shield) + Auto-Thumbnail 1 Chạm Modal + Mobile Multi-Link Batch Runner
 */

import { VIRAL_SUB_TEMPLATES } from './viral-subtitles.js?v=805';
import { SFX_CATALOG, previewSfxClip } from './sfx-engine.js?v=805';
import { fetchSeriesMemoryList, saveSeriesMemoryItem, deleteSeriesMemoryItem, loadLocalSeriesList } from './cloud-sync.js?v=805';
import { ANTI_REUP_LEVELS, scanBestThumbnailFrames, renderViralThumbnailCanvas, parseMultiVideoLinks } from './v8-pro-tools.js?v=805';

const $ = (id) => document.getElementById(id);

function esc(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function injectV8Styles() {
  if ($('vlV8Styles')) return;
  const st = document.createElement('style');
  st.id = 'vlV8Styles';
  st.textContent = `
    .v8-card { margin: 10px 0; padding: 10px 11px; border-radius: 13px; background: rgba(15,23,42,0.42); border: 1px solid rgba(148,163,184,0.22); }
    .v8-head { display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:8px; }
    .v8-title { font-size:12.5px; font-weight:800; color:#f8fafc; display:flex; align-items:center; gap:6px; }
    .v8-badge { font-size:10px; font-weight:800; padding:2px 7px; border-radius:999px; background:linear-gradient(135deg,#ec4899,#8b5cf6); color:#fff; letter-spacing:0.2px; }
    .v8-tpl-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:6px; margin-bottom:8px; }
    .v8-tpl-btn { cursor:pointer; border-radius:10px; padding:7px 8px; border:1.5px solid rgba(255,255,255,0.14); text-align:left; transition:all .15s ease; display:flex; flex-direction:column; gap:2px; background:#0f172a; }
    .v8-tpl-btn:hover { transform:translateY(-1px); border-color:rgba(255,255,255,0.45); }
    .v8-tpl-btn.active { border-color:#38bdf8; box-shadow:0 0 0 2px rgba(56,189,248,0.38); }
    .v8-tpl-name { font-size:11.5px; font-weight:900; line-height:1.15; }
    .v8-tpl-sub { font-size:9.5px; opacity:0.85; color:#e2e8f0; }
    .v8-sfx-grid { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:5px; margin-top:8px; }
    .v8-sfx-chip { cursor:pointer; border:1px solid rgba(148,163,184,0.25); background:rgba(30,41,59,0.72); color:#f1f5f9; border-radius:8px; padding:5px 4px; font-size:10px; font-weight:700; text-align:center; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; transition:all .12s; }
    .v8-sfx-chip:hover { border-color:#38bdf8; background:rgba(56,189,248,0.22); }
    .v8-shield-row { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:6px; margin-top:6px; }
    .v8-shield-btn { cursor:pointer; border:1.5px solid rgba(148,163,184,0.25); background:rgba(15,23,42,0.65); color:#e2e8f0; border-radius:9px; padding:7px 8px; font-size:11px; font-weight:800; text-align:center; transition:all .14s; }
    .v8-shield-btn.active { border-color:#10b981; background:linear-gradient(135deg,rgba(16,185,129,0.28),rgba(56,189,248,0.18)); color:#fff; box-shadow:0 0 0 1px rgba(16,185,129,0.4); }
    .v8-row { display:flex; align-items:center; gap:6px; flex-wrap:wrap; }
    .v8-thumb-frames { display:grid; grid-template-columns:repeat(5,minmax(0,1fr)); gap:6px; margin:8px 0; }
    .v8-thumb-frame { cursor:pointer; border-radius:8px; overflow:hidden; border:2px solid transparent; aspect-ratio:16/10; background:#020617; position:relative; }
    .v8-thumb-frame.active { border-color:#facc15; box-shadow:0 0 0 2px rgba(250,204,21,0.35); }
    .v8-thumb-frame img { width:100%; height:100%; object-fit:cover; display:block; }
    .v8-thumb-canvas-wrap { display:flex; justify-content:center; align-items:center; background:#020617; border-radius:12px; padding:10px; border:1px solid rgba(148,163,184,0.22); max-height:360px; overflow:hidden; }
    #v8ThumbCanvas { max-width:100%; max-height:340px; border-radius:8px; box-shadow:0 10px 30px rgba(0,0,0,0.6); }
    .v8-mobile-batch { margin:10px 0; padding:10px; border-radius:12px; background:rgba(15,23,42,0.55); border:1px solid rgba(139,92,246,0.45); }
    body.theme-light .v8-card { background:rgba(241,245,249,0.88); border-color:rgba(15,23,42,0.12); }
    body.theme-light .v8-title { color:#0f172a; }
    body.theme-light .v8-sfx-chip, body.theme-light .v8-shield-btn { background:#fff; color:#0f172a; border-color:rgba(15,23,42,0.15); }
    body.theme-light .v8-shield-btn.active { background:rgba(16,185,129,0.18); color:#065f46; border-color:#10b981; }
  `;
  document.head.appendChild(st);
}

export function initV8StudioUi(VL) {
  if (!VL || window.__vlV8UiMounted) return;
  window.__vlV8UiMounted = true;
  injectV8Styles();

  let seriesList = loadLocalSeriesList();
  let thumbCandidates = [];
  let selectedThumbSource = null;

  // =========================================================================
  // PILLAR 1: KHO PHỤ ĐỀ VIRAL 2027 (mounted right next to #chkSubKaraoke)
  // =========================================================================
  function mountViralSubtitlesUi() {
    const anchor = $('chkSubKaraoke')?.closest('.field, .row, .switch-row, label') || $('chkSubKaraoke')?.parentElement;
    if (!anchor || $('v8ViralSubBox')) return;
    const box = document.createElement('div');
    box.id = 'v8ViralSubBox';
    box.className = 'v8-card';
    box.innerHTML = `
      <div class="v8-head">
        <div class="v8-title">✨ Kho Phụ Đề Viral 2027 <span class="v8-badge">v8.0</span></div>
      </div>
      <div class="v8-tpl-grid" id="v8ViralTplGrid">
        ${VIRAL_SUB_TEMPLATES.map((t) => `
          <button type="button" class="v8-tpl-btn" data-vtpl="${t.id}" style="background:${t.previewBg};">
            <span class="v8-tpl-name" style="color:${t.previewColor};">${esc(t.name)}</span>
            <span class="v8-tpl-sub">${esc(t.badge)}</span>
          </button>
        `).join('')}
      </div>
      <div class="v8-row" style="justify-content:space-between; font-size:12px;">
        <label style="display:flex; align-items:center; gap:5px; cursor:pointer; font-weight:700;">
          <input type="checkbox" id="chkV8ViralHighlight" /> 🔥 Tự nhấn từ khóa Neon
        </label>
        <label style="display:flex; align-items:center; gap:5px; cursor:pointer; font-weight:700;">
          <input type="checkbox" id="chkV8ViralEmoji" /> 😱 Auto-Emoji
        </label>
      </div>
    `;
    anchor.insertAdjacentElement('afterend', box);

    box.querySelectorAll('.v8-tpl-btn').forEach((btn) => {
      btn.onclick = () => {
        VL.state.cfg.viralTemplate = btn.dataset.vtpl;
        if (btn.dataset.vtpl !== 'classic') VL.state.cfg.karaokeEnabled = true;
        VL.saveConfig();
        syncV8Controls();
        VL.renderPreviewCanvas();
        VL.showToast(`✨ Đã chọn mẫu phụ đề: ${btn.querySelector('.v8-tpl-name')?.textContent}`, 'ok');
      };
    });
    $('chkV8ViralHighlight').onchange = (e) => {
      VL.state.cfg.viralHighlight = e.target.checked;
      VL.saveConfig();
      VL.renderPreviewCanvas();
    };
    $('chkV8ViralEmoji').onchange = (e) => {
      VL.state.cfg.viralAutoEmoji = e.target.checked;
      VL.saveConfig();
      VL.renderPreviewCanvas();
    };
  }

  // =========================================================================
  // PILLAR 2: AUTO-SFX THÔNG MINH (mounted right below #selBgm)
  // =========================================================================
  function mountAutoSfxUi() {
    const anchor = $('selBgm')?.closest('.field, .row, .card-sub, div') || $('selBgm')?.parentElement;
    if (!anchor || $('v8AutoSfxBox')) return;
    const box = document.createElement('div');
    box.id = 'v8AutoSfxBox';
    box.className = 'v8-card';
    box.innerHTML = `
      <div class="v8-head">
        <label class="v8-title" style="cursor:pointer;">
          <input type="checkbox" id="chkV8AutoSfx" /> 🔊 Auto-SFX Thông Minh (AI tự chèn)
        </label>
        <span class="v8-badge">16 SFX</span>
      </div>
      <div style="font-size:11px; opacity:0.82; margin-bottom:7px;">
        AI tự chèn Boom / Whoosh / Quạ kêu / Ka-Ching đúng cảnh cao trào (không bao giờ hiện chữ lên phụ đề hay bị giọng đọc nhầm).
      </div>
      <div class="v8-row" style="margin-bottom:6px; font-size:11.5px;">
        <span>Âm lượng SFX:</span>
        <input type="range" id="rngV8SfxVol" min="20" max="100" step="5" value="65" style="flex:1;" />
        <strong id="lblV8SfxVol" style="min-width:34px; text-align:right;">65%</strong>
      </div>
      <details>
        <summary style="cursor:pointer; font-size:11.5px; font-weight:700; color:#38bdf8;">🎧 Nghe thử 16 hiệu ứng âm thanh tích hợp</summary>
        <div class="v8-sfx-grid" id="v8SfxPreviewGrid">
          ${SFX_CATALOG.map((s) => `<button type="button" class="v8-sfx-chip" data-sfx="${s.id}" title="${esc(s.hint)}">${s.emoji} ${esc(s.label)}</button>`).join('')}
        </div>
      </details>
    `;
    anchor.insertAdjacentElement('afterend', box);

    $('chkV8AutoSfx').onchange = (e) => {
      VL.state.cfg.autoSfx = e.target.checked;
      VL.saveConfig();
      VL.showToast(e.target.checked ? '🔊 Đã bật Auto-SFX Thông Minh!' : 'Đã tắt Auto-SFX.', e.target.checked ? 'ok' : '');
    };
    $('rngV8SfxVol').oninput = (e) => {
      const v = Number(e.target.value) || 65;
      VL.state.cfg.sfxVol = v;
      if ($('lblV8SfxVol')) $('lblV8SfxVol').textContent = `${v}%`;
      VL.saveConfig();
    };
    box.querySelectorAll('.v8-sfx-chip').forEach((btn) => {
      btn.onclick = () => {
        previewSfxClip(btn.dataset.sfx, (Number(VL.state.cfg.sfxVol ?? 65)) / 100);
      };
    });
  }

  // =========================================================================
  // PILLAR 3: CLOUD SYNC PRESET + TRÍ NHỚ BỘ PHIM (SERIES MEMORY)
  // =========================================================================
  function mountCloudAndSeriesUi() {
    const presetRow = $('selChannelPreset')?.closest('.row, .field, div');
    if (!presetRow || $('v8SeriesBox')) return;

    // Add 1-click Cloud Sync button right beside #btnSavePreset
    const btnCloudSync = document.createElement('button');
    btnCloudSync.type = 'button';
    btnCloudSync.id = 'btnV8CloudSync';
    btnCloudSync.className = 'btn btn-sm';
    btnCloudSync.title = 'Đồng bộ Preset từ đám mây (Android ↔ iPhone ↔ PC)';
    btnCloudSync.textContent = '☁️';
    btnCloudSync.onclick = () => VL.syncCloudPresets?.(false);
    presetRow.appendChild(btnCloudSync);

    const box = document.createElement('div');
    box.id = 'v8SeriesBox';
    box.className = 'v8-card';
    box.innerHTML = `
      <div class="v8-head">
        <div class="v8-title">🧠 Trí Nhớ Bộ Phim (Series Memory) <span class="v8-badge">Cloud</span></div>
        <button type="button" class="btn btn-sm" id="btnV8OpenSeriesModal" style="padding:3px 8px; font-size:11px;">✏️ Quản lý</button>
      </div>
      <div class="v8-row">
        <select id="selV8Series" class="grow" style="padding:6px 8px; font-size:12px;">
          <option value="">-- Không dùng (Video lẻ) --</option>
        </select>
        <button type="button" class="btn btn-sm" id="btnV8NewSeries" style="padding:5px 9px; font-size:11px;">➕ Phim mới</button>
      </div>
      <div id="v8SeriesMeta" style="font-size:11px; opacity:0.82; margin-top:6px; display:none;"></div>
    `;
    presetRow.insertAdjacentElement('afterend', box);

    // Mount Series Memory Modal
    const modal = document.createElement('div');
    modal.id = 'v8SeriesModal';
    modal.className = 'modal-backdrop';
    modal.innerHTML = `
      <div class="modal-sheet" style="max-width:520px;">
        <div class="modal-head">
          <h3>🧠 Trí Nhớ Bộ Phim (Đồng bộ Đám Mây)</h3>
          <button type="button" class="btn btn-sm" data-close="v8SeriesModal">✕</button>
        </div>
        <div style="font-size:12px; opacity:0.85; margin-bottom:10px;">
          AI tự động nhớ tên nhân vật, cách xưng hô và tóm tắt tập trước để dịch 100 tập không bao giờ lệch tên hay đổi vai vế!
        </div>
        <label style="font-size:12px; font-weight:700;">Tên bộ phim:</label>
        <input type="text" id="inpV8SeriesName" placeholder="VD: Phàm Nhân Tu Tiên / Tổng Tài..." style="margin:4px 0 8px; width:100%;" />
        <div class="v8-row" style="margin-bottom:8px;">
          <label style="font-size:12px; font-weight:700;">Số tập đã dịch:</label>
          <input type="number" id="inpV8SeriesEp" min="1" max="9999" value="1" style="width:84px; padding:4px 8px;" />
        </div>
        <label style="font-size:12px; font-weight:700;">📖 Tên nhân vật & Thuật ngữ (mỗi dòng 1 cặp <code>Gốc => Việt</code>):</label>
        <textarea id="txtV8SeriesGlossary" rows="3" placeholder="韩立 => Hàn Lập&#10;筑基 => Trúc Cơ" style="margin:4px 0 8px; width:100%;"></textarea>
        <label style="font-size:12px; font-weight:700;">💬 Quy tắc xưng hô:</label>
        <textarea id="txtV8SeriesPronouns" rows="2" placeholder="Hàn Lập gọi Nam Cung Uyển: nàng / tiền bối" style="margin:4px 0 8px; width:100%;"></textarea>
        <label style="font-size:12px; font-weight:700;">📝 Tóm tắt diễn biến tập gần nhất (AI tự cập nhật sau mỗi tập):</label>
        <textarea id="txtV8SeriesSummary" rows="3" placeholder="Tóm tắt ngắn 2-3 câu..." style="margin:4px 0 10px; width:100%;"></textarea>
        <div class="v8-row" style="justify-content:space-between;">
          <button type="button" class="btn btn-sm" id="btnV8SeriesDel" style="color:#f87171; border-color:rgba(248,113,113,0.4);">🗑️ Xóa phim này</button>
          <button type="button" class="btn btn-primary" id="btnV8SeriesSave">☁️ Lưu & Đồng Bộ Đám Mây</button>
        </div>
      </div>
    `;
    document.body.appendChild(modal);
    modal.querySelector('[data-close="v8SeriesModal"]').onclick = () => VL.closeModal('v8SeriesModal');
    modal.onclick = (e) => { if (e.target === modal) VL.closeModal('v8SeriesModal'); };

    const applyActiveSeries = (name) => {
      VL.state.cfg.activeSeriesName = name || '';
      const found = seriesList.find((x) => x.seriesName === name) || null;
      VL.state.activeSeriesMemory = found;
      VL.saveConfig();
      const meta = $('v8SeriesMeta');
      if (meta) {
        if (found) {
          const gCount = String(found.glossary || '').split(/\r?\n/).filter((l) => l.trim()).length;
          meta.style.display = 'block';
          meta.innerHTML = `✅ Đang bật <strong>${esc(found.seriesName)}</strong> · Đã nhớ <strong>${found.episodeCount || 1} tập</strong> · ${gCount} nhân vật/thuật ngữ.`;
        } else {
          meta.style.display = 'none';
        }
      }
    };

    const renderSeriesSelect = () => {
      const sel = $('selV8Series');
      if (!sel) return;
      const cur = VL.state.cfg.activeSeriesName || '';
      sel.innerHTML = '<option value="">-- Không dùng (Video lẻ) --</option>' +
        seriesList.map((s) => `<option value="${esc(s.seriesName)}">🎬 ${esc(s.seriesName)} (Tập ${s.episodeCount || 1})</option>`).join('');
      if (cur && seriesList.some((x) => x.seriesName === cur)) sel.value = cur;
      applyActiveSeries(sel.value);
    };

    const openSeriesEditor = (item = null) => {
      $('inpV8SeriesName').value = item?.seriesName || '';
      $('inpV8SeriesEp').value = item?.episodeCount || 1;
      $('txtV8SeriesGlossary').value = item?.glossary || '';
      $('txtV8SeriesPronouns').value = item?.pronouns || '';
      $('txtV8SeriesSummary').value = item?.summary || '';
      $('btnV8SeriesDel').style.display = item?.seriesName ? 'inline-flex' : 'none';
      VL.openModal('v8SeriesModal');
    };

    $('selV8Series').onchange = (e) => applyActiveSeries(e.target.value);
    $('btnV8NewSeries').onclick = () => openSeriesEditor(null);
    $('btnV8OpenSeriesModal').onclick = () => openSeriesEditor(VL.state.activeSeriesMemory || null);

    $('btnV8SeriesSave').onclick = async () => {
      const btn = $('btnV8SeriesSave');
      btn.disabled = true;
      try {
        const res = await saveSeriesMemoryItem({
          seriesName: $('inpV8SeriesName').value,
          glossary: $('txtV8SeriesGlossary').value,
          pronouns: $('txtV8SeriesPronouns').value,
          summary: $('txtV8SeriesSummary').value,
          episodeCount: Number($('inpV8SeriesEp').value) || 1,
        });
        if (!res.ok) throw new Error(res.error || 'Không lưu được');
        seriesList = res.series || loadLocalSeriesList();
        VL.state.cfg.activeSeriesName = res.item.seriesName;
        renderSeriesSelect();
        VL.closeModal('v8SeriesModal');
        VL.showToast(res.cloud ? `☁️ Đã lưu Trí nhớ phim "${res.item.seriesName}" lên đám mây!` : `✅ Đã lưu Trí nhớ phim "${res.item.seriesName}" trên máy!`, 'ok');
      } catch (e) {
        VL.showToast(e.message, 'err');
      } finally {
        btn.disabled = false;
      }
    };

    $('btnV8SeriesDel').onclick = async () => {
      const name = $('inpV8SeriesName').value.trim();
      if (!name) return;
      const res = await deleteSeriesMemoryItem(name);
      seriesList = res.series || loadLocalSeriesList();
      if (VL.state.cfg.activeSeriesName === name) VL.state.cfg.activeSeriesName = '';
      renderSeriesSelect();
      VL.closeModal('v8SeriesModal');
      VL.showToast(`Đã xóa trí nhớ phim "${name}".`, '');
    };

    const refreshSeriesFromCloud = async () => {
      const res = await fetchSeriesMemoryList();
      if (Array.isArray(res.series)) {
        seriesList = res.series;
        renderSeriesSelect();
      }
    };
    window.addEventListener('vl:auth-changed', (e) => { if (e.detail?.loggedIn) refreshSeriesFromCloud(); });
    window.addEventListener('vl:series-updated', (e) => {
      if (Array.isArray(e.detail?.series) && e.detail.series.length) seriesList = e.detail.series;
      renderSeriesSelect();
      if (e.detail?.item?.seriesName) {
        VL.showToast(`🧠 Đã tự động cập nhật Trí nhớ phim "${e.detail.item.seriesName}" (Tập ${e.detail.item.episodeCount})!`, 'ok');
      }
    });
    renderSeriesSelect();
    if (VL.state.auth?.loggedIn) refreshSeriesFromCloud();
  }

  // =========================================================================
  // PILLAR 4: KHIÊN NÉ BẢN QUYỀN 1 CHẠM + AUTO-THUMBNAIL STUDIO + MULTI-LINK
  // =========================================================================
  function mountAntiReupAndThumbUi() {
    const anchor = $('chkAutoJumpCut')?.closest('.field, .row, .switch-row, label') || $('chkAutoJumpCut')?.parentElement;
    if (anchor && !$('v8AntiReupBox')) {
      const box = document.createElement('div');
      box.id = 'v8AntiReupBox';
      box.className = 'v8-card';
      box.innerHTML = `
        <div class="v8-head">
          <div class="v8-title">🛡️ Khiên Né Bản Quyền 1 Chạm <span class="v8-badge">v8.0</span></div>
        </div>
        <div style="font-size:11px; opacity:0.82; margin-bottom:4px;">
          Tự động Micro Ken Burns zoom (1.00x→1.05x) + cắt vi điểm 0.1s <strong>chỉ vào khoảng lặng</strong> + đổi color-hash sạch metadata.
        </div>
        <div class="v8-shield-row" id="v8ShieldRow">
          ${Object.values(ANTI_REUP_LEVELS).map((lv) => `
            <button type="button" class="v8-shield-btn" data-shield="${lv.id}">${esc(lv.label)}</button>
          `).join('')}
        </div>
        <button type="button" class="btn btn-sm btn-block" id="btnV8OpenThumb" style="margin-top:9px; border-color:#facc15; color:#fde047; font-weight:800;">
          📸 Tạo Ảnh Bìa Auto-Thumbnail 1 Chạm (PNG/JPG)
        </button>
      `;
      anchor.insertAdjacentElement('beforebegin', box);

      box.querySelectorAll('.v8-shield-btn').forEach((btn) => {
        btn.onclick = () => {
          VL.state.cfg.antiReupLevel = btn.dataset.shield;
          VL.saveConfig();
          syncV8Controls();
          VL.renderPreviewCanvas();
          VL.showToast(`🛡️ Khiên Anti-Reup: ${btn.textContent}`, 'ok');
        };
      });
      $('btnV8OpenThumb').onclick = openThumbnailStudio;
    }

    // Also add quick Auto-Thumbnail button right beside #btnGenViralMeta in Result area
    if ($('btnGenViralMeta') && !$('btnV8OpenThumbResult')) {
      const btn2 = document.createElement('button');
      btn2.type = 'button';
      btn2.id = 'btnV8OpenThumbResult';
      btn2.className = 'btn btn-sm';
      btn2.style.cssText = 'margin-bottom:10px; border-color:#facc15; color:#fde047; font-weight:800;';
      btn2.textContent = '📸 Auto-Thumbnail 1 Chạm';
      btn2.onclick = openThumbnailStudio;
      $('btnGenViralMeta').insertAdjacentElement('afterend', btn2);
    }

    // Mount Auto-Thumbnail Studio Modal
    if (!$('v8ThumbModal')) {
      const modal = document.createElement('div');
      modal.id = 'v8ThumbModal';
      modal.className = 'modal-backdrop';
      modal.innerHTML = `
        <div class="modal-sheet" style="max-width:560px;">
          <div class="modal-head">
            <h3>📸 Auto-Thumbnail Studio 1 Chạm</h3>
            <button type="button" class="btn btn-sm" data-close="v8ThumbModal">✕</button>
          </div>
          <div class="v8-thumb-canvas-wrap">
            <canvas id="v8ThumbCanvas" width="1080" height="1920"></canvas>
          </div>
          <div class="v8-row" style="justify-content:space-between; margin-top:8px;">
            <span style="font-size:11.5px; font-weight:700;">🎞️ 5 khung hình đẹp nhất từ video:</span>
            <button type="button" class="btn btn-sm" id="btnV8ThumbUseCurrent">🎯 Dùng khung đang xem</button>
          </div>
          <div class="v8-thumb-frames" id="v8ThumbFrames"></div>
          <div class="v8-row" style="margin-bottom:7px;">
            <select id="selV8ThumbAspect" style="padding:6px 8px; font-size:12px;">
              <option value="9:16">📱 9:16 TikTok / Shorts</option>
              <option value="16:9">🖥️ 16:9 YouTube Ngang</option>
            </select>
            <select id="selV8ThumbStyle" class="grow" style="padding:6px 8px; font-size:12px;">
              <option value="viral_yellow">⚡ Vàng Viral Bắt Mắt</option>
              <option value="crimson_drama">🔥 Đỏ Kịch Tính Review</option>
              <option value="neon_cyber">💎 Neon Cyber 2027</option>
            </select>
            <input type="text" id="inpV8ThumbBadge" value="TẬP 01" placeholder="TẬP 01" style="width:92px; padding:6px 8px; font-size:12px;" />
          </div>
          <input type="text" id="inpV8ThumbTitle" placeholder="Nhập tiêu đề móc câu nổi bật..." style="width:100%; margin-bottom:10px; font-weight:700;" />
          <div class="v8-row" style="justify-content:flex-end;">
            <button type="button" class="btn btn-sm" id="btnV8ThumbDlJpg">💾 Tải JPG (Nhẹ)</button>
            <button type="button" class="btn btn-primary" id="btnV8ThumbDlPng">📥 Tải Ảnh Bìa PNG Nét</button>
          </div>
        </div>
      `;
      document.body.appendChild(modal);
      modal.querySelector('[data-close="v8ThumbModal"]').onclick = () => VL.closeModal('v8ThumbModal');
      modal.onclick = (e) => { if (e.target === modal) VL.closeModal('v8ThumbModal'); };

      const redrawThumb = () => {
        const cvs = $('v8ThumbCanvas');
        if (!cvs) return;
        renderViralThumbnailCanvas(cvs, {
          sourceMedia: selectedThumbSource || $('sourceVideo'),
          aspect: $('selV8ThumbAspect')?.value || '9:16',
          style: $('selV8ThumbStyle')?.value || 'viral_yellow',
          episodeBadge: $('inpV8ThumbBadge')?.value || '',
          title: $('inpV8ThumbTitle')?.value || '',
          channelName: VL.state.cfg.logo?.channelName || VL.state.cfg.frame?.channelName || '',
          logoImg: VL.state.logoImg || null,
        });
      };

      ['selV8ThumbAspect', 'selV8ThumbStyle'].forEach((id) => { $(id).onchange = redrawThumb; });
      ['inpV8ThumbBadge', 'inpV8ThumbTitle'].forEach((id) => { $(id).oninput = redrawThumb; });
      $('btnV8ThumbUseCurrent').onclick = () => {
        selectedThumbSource = $('sourceVideo');
        $('v8ThumbFrames')?.querySelectorAll('.v8-thumb-frame').forEach((el) => el.classList.remove('active'));
        redrawThumb();
      };
      const downloadThumb = (mime, ext) => {
        redrawThumb();
        const cvs = $('v8ThumbCanvas');
        const a = document.createElement('a');
        a.href = cvs.toDataURL(mime, 0.94);
        a.download = `VanLinh_Thumbnail_${Date.now()}.${ext}`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        VL.showToast(`📸 Đã tải Ảnh Bìa ${ext.toUpperCase()} thành công!`, 'ok');
      };
      $('btnV8ThumbDlPng').onclick = () => downloadThumb('image/png', 'png');
      $('btnV8ThumbDlJpg').onclick = () => downloadThumb('image/jpeg', 'jpg');
      window.__vlRedrawThumb = redrawThumb;
    }

    // Upgrade #inpDlUrl in dlModal for Multi-Link Batch hint
    const dlTa = $('inpDlUrl');
    if (dlTa && !$('v8MultiLinkHint')) {
      dlTa.placeholder = 'Dán 1 link hoặc NHIỀU link (mỗi dòng 1 link Douyin / TikTok / YT Shorts / FB — tối đa 15 link Batch!)';
      const hint = document.createElement('div');
      hint.id = 'v8MultiLinkHint';
      hint.style.cssText = 'font-size:11.5px; font-weight:700; color:#38bdf8; margin:-4px 0 8px; display:none;';
      dlTa.insertAdjacentElement('afterend', hint);
      dlTa.addEventListener('input', () => {
        const links = parseMultiVideoLinks(dlTa.value, 15);
        if (links.length > 1) {
          hint.style.display = 'block';
          hint.textContent = `📦 Chế độ Multi-Link Batch: Đã nhận ${links.length} link → Tự tải & xếp hàng xuất hàng loạt!`;
        } else {
          hint.style.display = 'none';
        }
      });
    }

    // Mobile Multi-Link Batch Queue Runner (for iPhone / Mobile where PC left panel isn't present)
    if (!document.body?.dataset?.studioMode || document.body.dataset.studioMode !== 'pc') {
      const mobileQueue = [];
      let mobileRunning = false;
      let mobileStop = false;

      const ensureMobileShelf = () => {
        if ($('v8MobileBatchShelf')) return $('v8MobileBatchShelf');
        const goBtn = $('btnGo');
        if (!goBtn) return null;
        const shelf = document.createElement('div');
        shelf.id = 'v8MobileBatchShelf';
        shelf.className = 'v8-mobile-batch';
        shelf.style.display = 'none';
        shelf.innerHTML = `
          <div class="v8-head">
            <div class="v8-title">📦 Hàng đợi Multi-Link (<span id="v8MobBatchCnt">0</span>)</div>
            <div class="v8-row">
              <button type="button" class="btn btn-sm btn-primary" id="btnV8MobRun">▶ Chạy hết</button>
              <button type="button" class="btn btn-sm" id="btnV8MobStop" style="display:none; color:#f87171;">⏹ Dừng</button>
              <button type="button" class="btn btn-sm" id="btnV8MobClear">✕</button>
            </div>
          </div>
          <div id="v8MobBatchList" style="font-size:11.5px; display:flex; flex-direction:column; gap:4px; max-height:140px; overflow:auto;"></div>
        `;
        goBtn.insertAdjacentElement('beforebegin', shelf);
        $('btnV8MobClear').onclick = () => {
          if (mobileRunning) return;
          mobileQueue.length = 0;
          renderMobBatch();
        };
        $('btnV8MobStop').onclick = () => {
          mobileStop = true;
          $('btnCancel')?.click();
        };
        $('btnV8MobRun').onclick = async () => {
          if (mobileRunning || VL.state.busy) return;
          mobileRunning = true;
          mobileStop = false;
          $('btnV8MobRun').style.display = 'none';
          $('btnV8MobStop').style.display = 'inline-flex';
          for (const it of mobileQueue) {
            if (mobileStop) break;
            if (it.status === 'done') continue;
            it.status = 'running';
            renderMobBatch();
            try {
              await VL.loadVideoFile(it.file, it.file.name);
              await VL.runPipeline({ reuseSrt: false });
              if (VL.state.lastResultBlob) {
                VL.downloadMp4File();
                it.status = 'done';
              } else {
                it.status = 'error';
              }
            } catch {
              it.status = 'error';
            }
            renderMobBatch();
          }
          mobileRunning = false;
          $('btnV8MobRun').style.display = 'inline-flex';
          $('btnV8MobStop').style.display = 'none';
        };
        return shelf;
      };

      const renderMobBatch = () => {
        const shelf = ensureMobileShelf();
        if (!shelf) return;
        shelf.style.display = mobileQueue.length ? 'block' : 'none';
        if ($('v8MobBatchCnt')) $('v8MobBatchCnt').textContent = String(mobileQueue.length);
        const list = $('v8MobBatchList');
        if (list) {
          list.innerHTML = mobileQueue.map((it, i) => {
            const ic = it.status === 'done' ? '✅' : (it.status === 'running' ? '⚡' : (it.status === 'error' ? '❌' : '⏳'));
            return `<div style="display:flex; justify-content:space-between; gap:6px; padding:4px 6px; border-radius:7px; background:rgba(255,255,255,0.06);"><span>${ic} ${i + 1}. ${esc(it.file.name)}</span></div>`;
          }).join('');
        }
      };

      VL._mobileBatchEnqueueHook = async (files) => {
        for (const f of files) mobileQueue.push({ file: f, status: 'pending' });
        renderMobBatch();
        if (files[0] && !VL.state.busy) await VL.loadVideoFile(files[0], files[0].name);
      };
    }
  }

  async function openThumbnailStudio() {
    const vid = $('sourceVideo');
    if (!VL.state.videoFile || !vid || !VL.state.videoDuration) {
      VL.showToast('Hãy chọn video trước khi tạo Ảnh Bìa Auto-Thumbnail!', 'err');
      return;
    }
    const defaultAspect = (VL.state.cfg.canvas916 || VL.state.videoHeight >= VL.state.videoWidth) ? '9:16' : '16:9';
    if ($('selV8ThumbAspect')) $('selV8ThumbAspect').value = defaultAspect;
    if ($('inpV8ThumbTitle') && !$('inpV8ThumbTitle').value.trim()) {
      const hook = String(VL.state.cfg.hookText || '').trim();
      const firstCue = String(VL.state.lastCues?.[0]?.text || '').replace(/\[[^\]]+\]/g, '').replace(/[{}]/g, '').trim();
      $('inpV8ThumbTitle').value = hook || firstCue.slice(0, 48) || 'CÁI KẾT KHÔNG NGỜ TỚI!';
    }
    if ($('inpV8ThumbBadge') && VL.state.activeSeriesMemory?.episodeCount) {
      $('inpV8ThumbBadge').value = `TẬP ${String(VL.state.activeSeriesMemory.episodeCount).padStart(2, '0')}`;
    }
    VL.openModal('v8ThumbModal');
    const strip = $('v8ThumbFrames');
    if (strip) strip.innerHTML = '<div style="grid-column:1/-1; font-size:11.5px; opacity:0.8; padding:8px 0;">⏳ Đang quét 5 khung hình sắc nét nhất...</div>';
    selectedThumbSource = vid;
    window.__vlRedrawThumb?.();
    try {
      thumbCandidates = await scanBestThumbnailFrames(vid, VL.state.videoDuration, 5);
      if (thumbCandidates.length && strip) {
        selectedThumbSource = thumbCandidates[0].canvas;
        strip.innerHTML = thumbCandidates.map((c, idx) => `
          <div class="v8-thumb-frame ${idx === 0 ? 'active' : ''}" data-tidx="${idx}" title="${c.timeSec.toFixed(1)}s">
            <img src="${c.dataUrl}" alt="Frame ${idx + 1}" />
          </div>
        `).join('');
        strip.querySelectorAll('.v8-thumb-frame').forEach((el) => {
          el.onclick = () => {
            const idx = Number(el.dataset.tidx);
            if (!thumbCandidates[idx]) return;
            selectedThumbSource = thumbCandidates[idx].canvas;
            strip.querySelectorAll('.v8-thumb-frame').forEach((x) => x.classList.remove('active'));
            el.classList.add('active');
            window.__vlRedrawThumb?.();
          };
        });
        window.__vlRedrawThumb?.();
      }
    } catch {
      if (strip) strip.innerHTML = '';
    }
  }

  function syncV8Controls() {
    const cfg = VL.state.cfg || {};
    const curTpl = cfg.viralTemplate || 'classic';
    document.querySelectorAll('#v8ViralTplGrid .v8-tpl-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.vtpl === curTpl);
    });
    if ($('chkV8ViralHighlight')) $('chkV8ViralHighlight').checked = cfg.viralHighlight !== false;
    if ($('chkV8ViralEmoji')) $('chkV8ViralEmoji').checked = Boolean(cfg.viralAutoEmoji);
    if ($('chkV8AutoSfx')) $('chkV8AutoSfx').checked = Boolean(cfg.autoSfx);
    const sVol = Number(cfg.sfxVol ?? 65);
    if ($('rngV8SfxVol')) $('rngV8SfxVol').value = String(sVol);
    if ($('lblV8SfxVol')) $('lblV8SfxVol').textContent = `${sVol}%`;
    const curShield = cfg.antiReupLevel || 'off';
    document.querySelectorAll('#v8ShieldRow .v8-shield-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.shield === curShield);
    });
  }

  mountViralSubtitlesUi();
  mountAutoSfxUi();
  mountCloudAndSeriesUi();
  mountAntiReupAndThumbUi();
  syncV8Controls();
  window.addEventListener('vl:config-synced', syncV8Controls);
}
