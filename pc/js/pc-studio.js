/**
 * Van Linh AuTo PC Studio Pro v7.5.15 — Dedicated Desktop Controller
 * Adds Desktop-Exclusive NLE Features on top of shared ../js/app.js core:
 *  - Interactive Horizontal Multi-Track Timeline (Video / Subtitles / Audio)
 *  - Real-Time Canvas Preview Playback synced to Playhead & Subtitle Highlight
 *  - Edge-Draggable Subtitle Trimming & Inline Quick Cue Editor + 1-Line TTS Preview
 *  - Local .SRT Import & Export
 *  - Multi-Video PC Batch Queue + Auto-Save to Chosen Folder (File System Access API)
 *  - Desktop Keyboard Shortcuts (Space, Arrows, Ctrl+Enter, Ctrl+S, Delete)
 *  - Hardware WebCodecs GPU Detection & Quick PC Presets
 */

const $ = (id) => document.getElementById(id);

function fmtTc(sec) {
  const s = Math.max(0, Number(sec) || 0);
  const m = Math.floor(s / 60);
  const rem = (s - m * 60).toFixed(1).padStart(4, '0');
  return `${String(m).padStart(2, '0')}:${rem}`;
}

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function cleanFileName(name, suffix = '_VanLinh', ext = 'mp4') {
  const base = String(name || 'VanLinh_Auto')
    .replace(/\.[^.]+$/, '')
    .replace(/[^a-zA-Z0-9_\u00C0-\u024F\u1E00-\u1EFF-]+/g, '_')
    .slice(0, 48);
  return `${base}${suffix}.${ext}`;
}

function initPcStudio(VL) {
  if (!VL || window.__vlPcStudioMounted) return;
  window.__vlPcStudioMounted = true;

  const pc = {
    pxPerSec: 60,
    playing: false,
    rafId: null,
    selectedCueIdx: -1,
    exportDirHandle: null,
    batchItems: [], // [{ id, file, name, sizeMb, status: 'pending'|'running'|'done'|'error', errMsg }]
    batchRunning: false,
    batchStopReq: false,
    activeBatchId: null,
    activeDrag: null,
  };

  // ===== 1. GPU WEBCODECS DETECTION =====
  (async function detectGpu() {
    const pill = $('pcGpuPill');
    if (!pill) return;
    try {
      if (typeof VideoEncoder !== 'undefined' && typeof VideoEncoder.isConfigSupported === 'function') {
        const res = await VideoEncoder.isConfigSupported({
          codec: 'avc1.640028',
          width: 1920,
          height: 1080,
          bitrate: 6_500_000,
          framerate: 30,
          hardwareAcceleration: 'prefer-hardware',
        });
        if (res?.supported) {
          pill.textContent = '⚡ GPU WebCodecs 1080p/2K';
          pill.classList.remove('warn');
          return;
        }
      }
      pill.textContent = '🖥️ Chế độ Trình duyệt MP4';
      pill.classList.add('warn');
    } catch {
      pill.textContent = '⚡ GPU PC Sẵn sàng';
    }
  })();

  // ===== 2. LEFT PANEL TABS & COLLAPSE + CENTER VIEW SWITCHER =====
  if ($('btnPcToggleLeft')) {
    $('btnPcToggleLeft').onclick = () => {
      $('pcWorkspace')?.classList.toggle('left-collapsed');
    };
  }

  document.querySelectorAll('.pc-panel-tab').forEach((tab) => {
    tab.onclick = () => {
      document.querySelectorAll('.pc-panel-tab').forEach((t) => t.classList.remove('active'));
      document.querySelectorAll('.pc-left-pane').forEach((p) => p.classList.remove('active'));
      tab.classList.add('active');
      $(tab.dataset.pcLeft)?.classList.add('active');
    };
  });

  function switchCenterView(viewName) {
    const isRes = viewName === 'result';
    $('btnPcViewEditor')?.classList.toggle('active', !isRes);
    $('btnPcViewResult')?.classList.toggle('active', isRes);
    $('pcViewEditor')?.classList.toggle('active', !isRes);
    $('pcViewResult')?.classList.toggle('active', isRes);
    if (!isRes) stopPreviewPlayback();
    const hasRes = Boolean(VL.state.lastResultBlob || VL.state.lastResultUrl);
    if ($('pcNoResultPlaceholder')) $('pcNoResultPlaceholder').style.display = hasRes ? 'none' : 'block';
    if ($('resultCard')) $('resultCard').style.display = hasRes ? 'block' : 'none';
  }
  if ($('btnPcViewEditor')) $('btnPcViewEditor').onclick = () => switchCenterView('editor');
  if ($('btnPcViewResult')) $('btnPcViewResult').onclick = () => switchCenterView('result');

  // Hero shortcut buttons inside empty stage
  if ($('btnPcHeroPickVideo')) $('btnPcHeroPickVideo').onclick = () => $('inpVideoFile')?.click();
  if ($('btnPcHeroLink')) $('btnPcHeroLink').onclick = () => VL.openModal('dlModal');

  // Quick toggle pills in Center Header (synced bidirectionally with Inspector checkboxes)
  function syncQuickToggles() {
    const c = VL.state.cfg;
    $('btnPcQuickBlur')?.classList.toggle('active', Boolean(c.blurEnabled));
    $('btnPcQuick916')?.classList.toggle('active', Boolean(c.canvas916));
    $('btnPcQuickMirror')?.classList.toggle('active', Boolean(c.mirror));
  }
  if ($('btnPcQuickBlur')) {
    $('btnPcQuickBlur').onclick = () => {
      const cb = $('chkBlur');
      if (cb) { cb.checked = !cb.checked; cb.dispatchEvent(new Event('change')); }
      syncQuickToggles();
    };
  }
  if ($('btnPcQuick916')) {
    $('btnPcQuick916').onclick = () => {
      const cb = $('chkCanvas916');
      if (cb) { cb.checked = !cb.checked; cb.dispatchEvent(new Event('change')); }
      syncQuickToggles();
    };
  }
  if ($('btnPcQuickMirror')) {
    $('btnPcQuickMirror').onclick = () => {
      const cb = $('chkMirror');
      if (cb) { cb.checked = !cb.checked; cb.dispatchEvent(new Event('change')); }
      syncQuickToggles();
    };
  }
  if ($('btnPcQuickAlign')) {
    $('btnPcQuickAlign').onclick = () => $('btnAlignSubBlur')?.click();
  }

  // ===== 3. QUICK PC WORKFLOW PRESETS =====
  if ($('btnPcPresetTiktok')) {
    $('btnPcPresetTiktok').onclick = () => {
      Object.assign(VL.state.cfg, {
        canvas916: true,
        canvas916Bg: 'blur',
        karaokeEnabled: true,
        blurEnabled: true,
        quality: '1080p',
      });
      VL.saveConfig();
      VL.syncUiFromConfig();
      if ($('chkSubKaraoke')) { $('chkSubKaraoke').checked = true; $('chkSubKaraoke').dispatchEvent(new Event('change')); }
      VL.renderPreviewCanvas();
      syncQuickToggles();
      VL.showToast('📱 Đã áp dụng mẫu TikTok / Reels 9:16 + Karaoke + 1080p!', 'ok');
    };
  }
  if ($('btnPcPresetReview')) {
    $('btnPcPresetReview').onclick = () => {
      Object.assign(VL.state.cfg, {
        styles: ['review'],
        multiSpeaker: true,
        autoJumpCut: true,
        jumpCutSec: 1.0,
        quality: '1080p',
      });
      VL.saveConfig();
      VL.syncUiFromConfig();
      if ($('chkMultiSpeaker')) { $('chkMultiSpeaker').checked = true; $('chkMultiSpeaker').dispatchEvent(new Event('change')); }
      if ($('chkAutoJumpCut')) { $('chkAutoJumpCut').checked = true; $('chkAutoJumpCut').dispatchEvent(new Event('change')); }
      VL.renderPreviewCanvas();
      VL.showToast('🎬 Đã áp dụng mẫu Review Phim Đa Giọng + Auto Jump-Cut!', 'ok');
    };
  }
  if ($('btnPcPresetClean')) {
    $('btnPcPresetClean').onclick = () => {
      Object.assign(VL.state.cfg, {
        canvas916: false,
        mirror: false,
        zoom: 1.0,
        quality: '1440p',
      });
      VL.saveConfig();
      VL.syncUiFromConfig();
      VL.renderPreviewCanvas();
      syncQuickToggles();
      VL.showToast('🎥 Đã chuyển sang khung gốc 16:9 + Xuất 2K 1440p sắc nét!', 'ok');
    };
  }

  // ===== 4. FILE SYSTEM ACCESS API (AUTO-SAVE FOLDER & SAVE PICKER) =====
  async function writeBlobToDirectory(dirHandle, filename, blob) {
    const fileHandle = await dirHandle.getFileHandle(filename, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(blob);
    await writable.close();
    return true;
  }

  async function saveBlobOnPc(blob, filename, { silentIfFolder = false } = {}) {
    if (!blob) return false;
    // 1. If user picked a PC auto-export folder, save straight to disk with ZERO dialogs!
    if (pc.exportDirHandle) {
      try {
        await writeBlobToDirectory(pc.exportDirHandle, filename, blob);
        VL.showToast(`💾 Đã tự lưu "${filename}" vào thư mục [${pc.exportDirHandle.name}]!`, 'ok');
        return true;
      } catch (err) {
        console.warn('[PC Studio] Folder write failed, falling back:', err);
      }
    }
    // 2. If running interactive single save on Chrome/Edge PC, offer native Save As dialog
    if (!silentIfFolder && typeof window.showSaveFilePicker === 'function') {
      try {
        const handle = await window.showSaveFilePicker({
          suggestedName: filename,
          types: [{ description: 'MP4 Video', accept: { 'video/mp4': ['.mp4'] } }],
        });
        const writable = await handle.createWritable();
        await writable.write(blob);
        await writable.close();
        VL.showToast(`💾 Đã lưu "${handle.name || filename}" về máy tính!`, 'ok');
        return true;
      } catch (err) {
        if (err?.name === 'AbortError') return true; // User cancelled Save dialog cleanly
      }
    }
    return false; // Let app.js fallback to standard <a download>
  }

  VL._pcSaveBlobHook = async (blob, filename) => saveBlobOnPc(blob, filename, { silentIfFolder: false });
  VL._pcEnqueueFilesHook = async (files) => enqueueFiles(files);

  if ($('btnPcPickFolder')) {
    $('btnPcPickFolder').onclick = async () => {
      if (typeof window.showDirectoryPicker !== 'function') {
        VL.showToast('Trình duyệt này chưa hỗ trợ chọn thư mục (dùng Chrome / Edge trên PC để lưu tự động thẳng ổ cứng)!', 'err');
        return;
      }
      try {
        const handle = await window.showDirectoryPicker({ mode: 'readwrite' });
        pc.exportDirHandle = handle;
        const lbl = $('lblPcExportFolder');
        if (lbl) {
          lbl.textContent = `📁 Tự lưu → ${handle.name}/`;
          lbl.classList.add('ready');
        }
        VL.showToast(`✅ Đã chọn thư mục tự lưu: ${handle.name}/`, 'ok');
      } catch (err) {
        if (err?.name !== 'AbortError') VL.showToast('Không thể truy cập thư mục: ' + err.message, 'err');
      }
    };
  }

  // ===== 5. REAL-TIME MONITOR PREVIEW PLAYBACK =====
  function updateTimecodeUi(curSec) {
    const dur = Number(VL.state.videoDuration) || 0;
    const t = Math.max(0, Math.min(dur || 0, Number(curSec) || 0));
    if ($('pcTimecode')) $('pcTimecode').textContent = `${fmtTc(t)} / ${fmtTc(dur)}`;
    if ($('lblFrameTime')) $('lblFrameTime').textContent = `${t.toFixed(1)}s`;
    const rng = $('rngFrameTime');
    if (rng && !rng.matches(':active')) rng.value = t.toFixed(1);
    updateTimelinePlayhead(t);
  }

  function seekPreviewTo(sec) {
    const video = $('sourceVideo');
    const dur = Number(VL.state.videoDuration) || 0;
    if (!video || !dur) return;
    const t = Math.max(0, Math.min(dur, Number(sec) || 0));
    video.currentTime = t;
    updateTimecodeUi(t);
    video.addEventListener('seeked', () => VL.renderPreviewCanvas(), { once: true });
  }

  function stopPreviewPlayback() {
    pc.playing = false;
    if (pc.rafId) { cancelAnimationFrame(pc.rafId); pc.rafId = null; }
    const video = $('sourceVideo');
    if (video && !video.paused) {
      try { video.pause(); } catch {}
    }
    if ($('btnPcPreviewPlay')) $('btnPcPreviewPlay').textContent = '▶';
  }

  function startPreviewPlayback() {
    const video = $('sourceVideo');
    if (!video || !VL.state.videoDuration) return;
    if (video.currentTime >= VL.state.videoDuration - 0.1) video.currentTime = 0;
    video.muted = false;
    video.volume = 0.85;
    pc.playing = true;
    if ($('btnPcPreviewPlay')) $('btnPcPreviewPlay').textContent = '⏸';
    video.play().catch(() => {
      video.muted = true;
      video.play().catch(() => stopPreviewPlayback());
    });
    const tick = () => {
      if (!pc.playing) return;
      if (video.ended || video.paused) {
        stopPreviewPlayback();
        return;
      }
      VL.renderPreviewCanvas();
      updateTimecodeUi(video.currentTime);
      pc.rafId = requestAnimationFrame(tick);
    };
    pc.rafId = requestAnimationFrame(tick);
  }

  function togglePreviewPlayback() {
    if (!VL.state.videoDuration) return;
    if (pc.playing) stopPreviewPlayback();
    else startPreviewPlayback();
  }

  if ($('btnPcPreviewPlay')) $('btnPcPreviewPlay').onclick = togglePreviewPlayback;
  document.querySelectorAll('[data-pc-step]').forEach((btn) => {
    btn.onclick = () => {
      const video = $('sourceVideo');
      if (!video || !VL.state.videoDuration) return;
      stopPreviewPlayback();
      seekPreviewTo((video.currentTime || 0) + Number(btn.dataset.pcStep || 0));
    };
  });
  if ($('rngFrameTime')) {
    $('rngFrameTime').addEventListener('input', (e) => {
      stopPreviewPlayback();
      updateTimecodeUi(Number(e.target.value) || 0);
    });
  }

  // ===== 6. INTERACTIVE HORIZONTAL MULTI-TRACK TIMELINE =====
  function getTimelineDuration() {
    const vDur = Number(VL.state.videoDuration) || 0;
    const cues = VL.state.lastCues || [];
    const maxCue = cues.length ? Math.max(...cues.map((c) => Number(c.end) || 0)) : 0;
    return Math.max(10, vDur, maxCue + 1);
  }

  function updateTimelinePlayhead(sec) {
    const ph = $('pcTlPlayhead');
    if (!ph) return;
    const x = Math.max(0, (Number(sec) || 0) * pc.pxPerSec);
    ph.style.left = `${x.toFixed(1)}px`;

    // Highlight active cue block at playhead
    const t = Number(sec) || 0;
    document.querySelectorAll('#pcTlTrackSub .pc-tl-cue').forEach((el) => {
      const st = Number(el.dataset.start);
      const en = Number(el.dataset.end);
      el.classList.toggle('active-now', t >= st && t <= en);
    });

    // Auto-scroll timeline horizontally during playback
    const scrollEl = $('pcTlScroll');
    if (pc.playing && scrollEl) {
      const viewLeft = scrollEl.scrollLeft;
      const viewW = scrollEl.clientWidth;
      if (x > viewLeft + viewW - 80 || x < viewLeft + 20) {
        scrollEl.scrollLeft = Math.max(0, x - viewW * 0.25);
      }
    }
  }

  function renderTimeline() {
    const dur = getTimelineDuration();
    const totalW = Math.max(($('pcTlScroll')?.clientWidth || 640), Math.ceil(dur * pc.pxPerSec) + 80);
    const canvas = $('pcTlCanvas');
    if (canvas) canvas.style.width = `${totalW}px`;

    // 1. Ruler ticks
    const ruler = $('pcTlRuler');
    if (ruler) {
      const stepSec = pc.pxPerSec >= 110 ? 1 : (pc.pxPerSec >= 55 ? 2 : (pc.pxPerSec >= 30 ? 5 : 10));
      let html = '';
      for (let s = 0; s <= dur; s += stepSec) {
        const left = (s * pc.pxPerSec).toFixed(1);
        const mm = Math.floor(s / 60);
        const ss = String(Math.floor(s % 60)).padStart(2, '0');
        html += `<div class="pc-tl-tick" style="left:${left}px">${mm}:${ss}</div>`;
      }
      ruler.innerHTML = html;
    }

    // 2. Track V1 — Video clip
    const tv = $('pcTlTrackVideo');
    if (tv) {
      if (VL.state.videoFile && VL.state.videoDuration > 0) {
        const w = Math.max(24, VL.state.videoDuration * pc.pxPerSec);
        const tags = [];
        if (VL.state.cfg.blurEnabled) tags.push('🌫️ Blur');
        if (VL.state.cfg.canvas916) tags.push('📱 9:16');
        if (VL.state.cfg.mirror) tags.push('🪞 Mirror');
        if (VL.state.cfg.hookEnabled && VL.state.cfg.hookText) tags.push('🔥 Hook');
        tv.innerHTML = `<div class="pc-tl-video-clip" style="width:${w.toFixed(1)}px">
          <span>🎬 ${escapeHtml(VL.state.videoFile.name)}</span>
          <span style="opacity:0.75;">${VL.state.videoWidth}×${VL.state.videoHeight} · ${fmtTc(VL.state.videoDuration)}</span>
          ${tags.length ? `<span style="opacity:0.85;">· ${tags.join(' ')}</span>` : ''}
        </div>`;
        if ($('pcTlVidRes')) $('pcTlVidRes').textContent = `${VL.state.videoWidth}×${VL.state.videoHeight}`;
      } else {
        tv.innerHTML = '<div class="pc-tl-empty-hint">Nạp video để hiển thị trên Track V1</div>';
        if ($('pcTlVidRes')) $('pcTlVidRes').textContent = 'Chưa nạp';
      }
    }

    // 3. Track T1 — Interactive Subtitle Cue Blocks
    const ts = $('pcTlTrackSub');
    const cues = VL.state.lastCues || [];
    if ($('pcTlCueCount')) $('pcTlCueCount').textContent = `${cues.length} câu phụ đề`;
    if ($('btnPcExportReuseSrt')) {
      $('btnPcExportReuseSrt').style.display = (cues.length > 0 && Boolean(VL.state.videoFile)) ? 'inline-flex' : 'none';
    }
    if (ts) {
      if (!cues.length) {
        ts.innerHTML = '<div class="pc-tl-empty-hint">Chưa có phụ đề — Bấm Dịch AI, 📂 Nạp .SRT hoặc ➕ Thêm câu</div>';
      } else {
        const frag = document.createDocumentFragment();
        cues.forEach((c, idx) => {
          const left = Math.max(0, (Number(c.start) || 0) * pc.pxPerSec);
          const width = Math.max(18, (Math.max(0.2, (Number(c.end) || 0) - (Number(c.start) || 0))) * pc.pxPerSec);
          const div = document.createElement('div');
          div.className = 'pc-tl-cue' + (idx === pc.selectedCueIdx ? ' selected' : '');
          div.style.left = `${left.toFixed(1)}px`;
          div.style.width = `${width.toFixed(1)}px`;
          div.dataset.idx = String(idx);
          div.dataset.start = String(c.start);
          div.dataset.end = String(c.end);
          div.title = `#${idx + 1} (${fmtTc(c.start)} → ${fmtTc(c.end)}): ${c.text}`;
          div.innerHTML = `<div class="pc-tl-trim left" data-trim="start"></div><span class="pc-tl-cue-txt">${escapeHtml(c.text)}</span><div class="pc-tl-trim right" data-trim="end"></div>`;
          frag.appendChild(div);
        });
        ts.innerHTML = '';
        ts.appendChild(frag);
      }
    }

    // 4. Track A1 — Voice & BGM
    const ta = $('pcTlTrackAudio');
    if (ta) {
      const aDur = VL.state.videoDuration || 0;
      if (aDur > 0) {
        const w = Math.max(24, aDur * pc.pxPerSec);
        const voiceMeta = VL.getVoiceMeta(VL.state.cfg.dubVoice);
        const voiceTxt = VL.state.cfg.dubEnabled
          ? (VL.state.cfg.multiSpeaker ? '🎭 Đa giọng Nam/Nữ' : `🎙️ ${voiceMeta.label.split('(')[0].trim()}`) + ` (${Number(VL.state.cfg.dubSpeed || 1.1).toFixed(2)}x)`
          : '🔇 Tắt lồng tiếng';
        const bgmTxt = VL.state.cfg.bgmPath && VL.state.cfg.bgmPath !== 'none'
          ? `🎵 BGM ${VL.state.cfg.bgmVol}%`
          : '🔇 Không nhạc nền';
        ta.innerHTML = `<div class="pc-tl-audio-clip" style="width:${w.toFixed(1)}px">
          <span>${escapeHtml(voiceTxt)}</span>
          <span style="opacity:0.85;">· ${escapeHtml(bgmTxt)}</span>
        </div>`;
        if ($('pcTlAudioMeta')) $('pcTlAudioMeta').textContent = VL.state.cfg.dubEnabled ? `${Number(VL.state.cfg.dubSpeed || 1.1).toFixed(2)}x WSOLA` : 'Tắt giọng';
      } else {
        ta.innerHTML = '<div class="pc-tl-empty-hint">Giọng lồng tiếng AI &amp; Nhạc nền BGM sẽ hiển thị tại đây</div>';
      }
    }

    const curT = $('sourceVideo')?.currentTime || 0;
    updateTimelinePlayhead(curT);
    refreshInlineCueEditor();
  }

  // Ruler scrub (click & drag)
  const tlRuler = $('pcTlRuler');
  const tlScroll = $('pcTlScroll');
  if (tlRuler && tlScroll) {
    let scrubbing = false;
    const scrubFromClientX = (clientX) => {
      const rect = tlRuler.getBoundingClientRect();
      const x = Math.max(0, clientX - rect.left);
      const sec = x / pc.pxPerSec;
      seekPreviewTo(sec);
    };
    tlRuler.addEventListener('mousedown', (e) => {
      scrubbing = true;
      stopPreviewPlayback();
      scrubFromClientX(e.clientX);
    });
    window.addEventListener('mousemove', (e) => {
      if (scrubbing) scrubFromClientX(e.clientX);
    });
    window.addEventListener('mouseup', () => { scrubbing = false; });

    // Horizontal wheel scroll & Ctrl+Wheel zoom on Timeline
    tlScroll.addEventListener('wheel', (e) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const next = Math.max(20, Math.min(160, pc.pxPerSec + (e.deltaY < 0 ? 10 : -10)));
        if (next !== pc.pxPerSec) {
          pc.pxPerSec = next;
          if ($('rngPcTlZoom')) $('rngPcTlZoom').value = String(next);
          renderTimeline();
        }
      } else if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        e.preventDefault();
        tlScroll.scrollLeft += e.deltaY;
      }
    }, { passive: false });
  }

  // Interactive Cue Selection, Body Move, and Edge Trimming on Track T1
  const trackSub = $('pcTlTrackSub');
  if (trackSub) {
    trackSub.addEventListener('mousedown', (e) => {
      const cueEl = e.target.closest('.pc-tl-cue');
      if (!cueEl) {
        selectCue(-1);
        return;
      }
      e.preventDefault();
      const idx = Number(cueEl.dataset.idx);
      const cue = VL.state.lastCues?.[idx];
      if (!cue) return;

      selectCue(idx);
      stopPreviewPlayback();
      seekPreviewTo(cue.start + 0.05);

      const trimEl = e.target.closest('.pc-tl-trim');
      const mode = trimEl ? trimEl.dataset.trim : 'move';
      pc.activeDrag = {
        idx,
        mode,
        startX: e.clientX,
        origStart: Number(cue.start) || 0,
        origEnd: Number(cue.end) || 0,
        moved: false,
      };
    });

    window.addEventListener('mousemove', (e) => {
      if (!pc.activeDrag) return;
      const d = pc.activeDrag;
      const cue = VL.state.lastCues?.[d.idx];
      if (!cue) return;
      const dx = e.clientX - d.startX;
      if (Math.abs(dx) > 2) d.moved = true;
      const dt = dx / pc.pxPerSec;
      const maxDur = getTimelineDuration();

      if (d.mode === 'start') {
        const ns = Math.max(0, Math.min(d.origEnd - 0.25, d.origStart + dt));
        cue.start = Number(ns.toFixed(2));
      } else if (d.mode === 'end') {
        const ne = Math.max(d.origStart + 0.25, Math.min(maxDur, d.origEnd + dt));
        cue.end = Number(ne.toFixed(2));
      } else {
        const span = d.origEnd - d.origStart;
        const ns = Math.max(0, Math.min(maxDur - span, d.origStart + dt));
        cue.start = Number(ns.toFixed(2));
        cue.end = Number((ns + span).toFixed(2));
      }
      renderTimeline();
      VL.renderPreviewCanvas();
    });

    window.addEventListener('mouseup', () => {
      if (!pc.activeDrag) return;
      const moved = pc.activeDrag.moved;
      pc.activeDrag = null;
      if (moved) syncCuesToSrtTextarea();
    });
  }

  function syncCuesToSrtTextarea() {
    const cues = VL.state.lastCues || [];
    cues.sort((a, b) => (Number(a.start) || 0) - (Number(b.start) || 0));
    VL.state.lastSrt = VL.formatSrt(cues);
    if ($('txtTranslatedSrt')) $('txtTranslatedSrt').value = VL.state.lastSrt;
    renderTimeline();
    VL.renderPreviewCanvas();
  }

  function selectCue(idx) {
    pc.selectedCueIdx = idx;
    document.querySelectorAll('#pcTlTrackSub .pc-tl-cue').forEach((el) => {
      el.classList.toggle('selected', Number(el.dataset.idx) === idx);
    });
    refreshInlineCueEditor();
  }

  function refreshInlineCueEditor() {
    const bar = $('pcCueInlineBar');
    if (!bar) return;
    const cue = VL.state.lastCues?.[pc.selectedCueIdx];
    if (!cue) {
      bar.classList.remove('open');
      return;
    }
    bar.classList.add('open');
    if ($('pcCueInlineTime')) {
      $('pcCueInlineTime').textContent = `#${pc.selectedCueIdx + 1} · ${fmtTc(cue.start)} → ${fmtTc(cue.end)}`;
    }
    const raw = String(cue.text || '');
    const spkMatch = raw.match(/^\[(M|F)\]\s*/);
    const spk = spkMatch ? spkMatch[1] : '';
    const cleanTxt = spkMatch ? raw.slice(spkMatch[0].length) : raw;
    if ($('selPcCueSpeaker')) $('selPcCueSpeaker').value = spk;
    if ($('inpPcCueText') && document.activeElement !== $('inpPcCueText')) {
      $('inpPcCueText').value = cleanTxt;
    }
  }

  function applyInlineCueEdit() {
    const cue = VL.state.lastCues?.[pc.selectedCueIdx];
    if (!cue) return;
    const spk = $('selPcCueSpeaker')?.value || '';
    const txt = ($('inpPcCueText')?.value || '').trim();
    cue.text = spk ? `[${spk}] ${txt}` : txt;
    syncCuesToSrtTextarea();
  }

  if ($('inpPcCueText')) $('inpPcCueText').addEventListener('input', applyInlineCueEdit);
  if ($('selPcCueSpeaker')) $('selPcCueSpeaker').addEventListener('change', applyInlineCueEdit);
  if ($('btnPcCueClose')) $('btnPcCueClose').onclick = () => selectCue(-1);
  if ($('btnPcCueDel')) {
    $('btnPcCueDel').onclick = () => {
      if (pc.selectedCueIdx < 0 || !VL.state.lastCues?.[pc.selectedCueIdx]) return;
      VL.state.lastCues.splice(pc.selectedCueIdx, 1);
      pc.selectedCueIdx = -1;
      syncCuesToSrtTextarea();
      VL.showToast('🗑️ Đã xóa câu phụ đề khỏi Timeline!', 'ok');
    };
  }
  if ($('btnPcCueListen')) {
    $('btnPcCueListen').onclick = async () => {
      const cue = VL.state.lastCues?.[pc.selectedCueIdx];
      if (!cue) return;
      const raw = String(cue.text || '');
      const spkMatch = raw.match(/^\[(M|F)\]\s*/);
      const clean = raw.replace(/^\[(M|F)\]\s*/, '').trim();
      if (!clean) return;
      let voice = VL.state.cfg.dubVoice;
      if (VL.state.cfg.multiSpeaker && spkMatch) {
        voice = spkMatch[1] === 'M' ? VL.state.cfg.maleVoice : VL.state.cfg.femaleVoice;
      }
      const btn = $('btnPcCueListen');
      btn.disabled = true;
      btn.textContent = '⏳';
      try {
        const { blob } = await VL.synthesizeSingleTts({
          text: clean,
          voice,
          rate: VL.state.cfg.dubSpeed,
          geminiKey: VL.state.cfg.geminiApiKey,
        });
        const aud = $('subEditorPreviewAudio');
        if (aud.dataset.url) URL.revokeObjectURL(aud.dataset.url);
        const url = URL.createObjectURL(blob);
        aud.dataset.url = url;
        aud.src = url;
        aud.load();
        await aud.play();
      } catch (err) {
        VL.showToast(err.message || 'Không phát thử được giọng', 'err');
      } finally {
        btn.disabled = false;
        btn.textContent = '🔊 Nghe';
      }
    };
  }

  // Timeline Toolbar Actions (Zoom, Fit, Add Cue, Import/Export SRT)
  if ($('rngPcTlZoom')) {
    $('rngPcTlZoom').oninput = (e) => {
      pc.pxPerSec = Number(e.target.value) || 60;
      renderTimeline();
    };
  }
  if ($('btnPcTlZoomOut')) {
    $('btnPcTlZoomOut').onclick = () => {
      pc.pxPerSec = Math.max(20, pc.pxPerSec - 15);
      if ($('rngPcTlZoom')) $('rngPcTlZoom').value = String(pc.pxPerSec);
      renderTimeline();
    };
  }
  if ($('btnPcTlZoomIn')) {
    $('btnPcTlZoomIn').onclick = () => {
      pc.pxPerSec = Math.min(160, pc.pxPerSec + 15);
      if ($('rngPcTlZoom')) $('rngPcTlZoom').value = String(pc.pxPerSec);
      renderTimeline();
    };
  }
  if ($('btnPcTlFit')) {
    $('btnPcTlFit').onclick = () => {
      const dur = getTimelineDuration();
      const vw = Math.max(300, ($('pcTlScroll')?.clientWidth || 680) - 40);
      pc.pxPerSec = Math.max(20, Math.min(160, Math.floor(vw / dur)));
      if ($('rngPcTlZoom')) $('rngPcTlZoom').value = String(pc.pxPerSec);
      renderTimeline();
    };
  }

  if ($('btnPcAddCue')) {
    $('btnPcAddCue').onclick = () => {
      const curT = Number($('sourceVideo')?.currentTime || 0);
      const dur = getTimelineDuration();
      const start = Number(Math.max(0, curT).toFixed(2));
      const end = Number(Math.min(dur, start + 2.5).toFixed(2));
      VL.state.lastCues.push({ start, end, text: 'Lời thoại mới...', orig: '' });
      VL.state.lastCues.sort((a, b) => a.start - b.start);
      const newIdx = VL.state.lastCues.findIndex((c) => c.start === start && c.end === end);
      syncCuesToSrtTextarea();
      selectCue(newIdx);
      $('inpPcCueText')?.focus();
      $('inpPcCueText')?.select();
    };
  }

  if ($('btnPcOpenSubCards')) $('btnPcOpenSubCards').onclick = () => $('btnOpenSubCardEditor')?.click();
  if ($('btnPcExportReuseSrt')) {
    $('btnPcExportReuseSrt').onclick = () => {
      if (!VL.state.videoFile) return VL.showToast('Hãy nạp video trước!', 'err');
      if (!VL.state.lastCues?.length) return VL.showToast('Timeline chưa có câu phụ đề nào!', 'err');
      VL.runPipeline({ reuseSrt: true });
    };
  }
  if ($('btnPcSyncSrtToTl')) {
    $('btnPcSyncSrtToTl').onclick = () => {
      const raw = $('txtTranslatedSrt')?.value || '';
      const parsed = VL.parseSrt(raw);
      if (!parsed.length) return VL.showToast('Chưa có câu SRT hợp lệ!', 'err');
      VL.state.lastCues = parsed;
      VL.state.lastSrt = VL.formatSrt(parsed);
      renderTimeline();
      VL.renderPreviewCanvas();
      VL.showToast(`🔄 Đã đồng bộ ${parsed.length} câu lên Timeline!`, 'ok');
    };
  }

  async function importSrtFile(file) {
    if (!file) return;
    const text = await file.text();
    const parsed = VL.parseSrt(text);
    if (!parsed.length) {
      VL.showToast('File SRT không có mốc thời gian hợp lệ!', 'err');
      return;
    }
    VL.state.lastCues = parsed;
    VL.state.lastSrt = VL.formatSrt(parsed);
    if ($('txtTranslatedSrt')) $('txtTranslatedSrt').value = VL.state.lastSrt;
    renderTimeline();
    VL.renderPreviewCanvas();
    VL.showToast(`📂 Đã nạp ${parsed.length} câu từ "${file.name}" lên Timeline!`, 'ok');
  }

  if ($('inpPcSrtFile')) {
    $('inpPcSrtFile').onchange = async (e) => {
      const f = e.target.files?.[0];
      if (f) await importSrtFile(f);
      e.target.value = '';
    };
  }

  function exportSrtFile() {
    const rawSrt = VL.state.lastSrt || ($('txtTranslatedSrt')?.value || '').trim();
    if (!rawSrt) return VL.showToast('Chưa có phụ đề SRT để tải về!', 'err');
    // v8.0.5: strip internal meta tags ({{...}}, broken braces, [SFX:...]) cleanly so external players never show raw tags
    const srt = rawSrt
      .replace(/\[\s*SFX\s*[:：]?\s*[^\]\[\r\n]{0,28}\]/gi, '')
      .replace(/\[\s*SFX\s*[:：]?\s*[a-z0-9_-]*/gi, '')
      .replace(/[{}]+/g, '')
      .replace(/[ \t]{2,}/g, ' ');
    const blob = new Blob([srt], { type: 'text/plain;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = cleanFileName(VL.state.videoFile?.name || 'VanLinh_Sub', '_Vietsub', 'srt');
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    VL.showToast('💾 Đã tải file phụ đề .SRT về máy tính!', 'ok');
  }
  if ($('btnPcExportSrt')) $('btnPcExportSrt').onclick = exportSrtFile;

  // ===== 7. PC BATCH QUEUE MANAGER & MULTI-FILE DRAG-DROP =====
  function renderBatchList() {
    const list = $('pcBatchList');
    const cnt = $('pcBatchCount');
    const act = $('pcBatchActions');
    const clr = $('btnPcClearDoneBatch');
    if (cnt) cnt.textContent = String(pc.batchItems.length);
    if (act) act.style.display = pc.batchItems.length > 0 ? 'block' : 'none';
    if (clr) clr.style.display = pc.batchItems.some((x) => x.status === 'done' || x.status === 'error') ? 'inline-flex' : 'none';
    if (!list) return;

    if (!pc.batchItems.length) {
      list.innerHTML = `<div style="text-align:center; padding:12px 6px; font-size:11.5px; color:var(--muted);">
        Chưa có video nào trong hàng đợi.<br />Thêm nhiều video để chạy Batch tự động!
      </div>`;
      return;
    }

    const statusLabel = { pending: 'Chờ', running: 'Đang chạy', done: '✅ Xong', error: '⚠️ Lỗi' };
    list.innerHTML = pc.batchItems.map((it, i) => `
      <div class="pc-batch-item ${it.id === pc.activeBatchId ? 'active' : ''} ${it.status}" data-bid="${it.id}">
        <div class="pc-batch-idx">${i + 1}</div>
        <div class="pc-batch-meta">
          <div class="pc-batch-name" title="${escapeHtml(it.name)}">${escapeHtml(it.name)}</div>
          <div class="pc-batch-sub"><span>${it.sizeMb} MB</span>${it.errMsg ? `<span style="color:#f87171;">· ${escapeHtml(it.errMsg.slice(0, 34))}</span>` : ''}</div>
        </div>
        <span class="pc-batch-status ${it.status}">${statusLabel[it.status] || it.status}</span>
        ${!pc.batchRunning ? `<button type="button" class="pc-batch-del" data-bdel="${it.id}" title="Xóa khỏi hàng đợi">✕</button>` : ''}
      </div>
    `).join('');

    list.querySelectorAll('.pc-batch-item').forEach((row) => {
      row.onclick = async (e) => {
        if (e.target.closest('[data-bdel]')) return;
        if (pc.batchRunning || VL.state.busy) return VL.showToast('Đang xử lý video, vui lòng đợi xong!', 'err');
        const it = pc.batchItems.find((x) => x.id === row.dataset.bid);
        if (!it) return;
        pc.activeBatchId = it.id;
        renderBatchList();
        switchCenterView('editor');
        await VL.loadVideoFile(it.file, it.name);
      };
    });
    list.querySelectorAll('[data-bdel]').forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        const id = btn.dataset.bdel;
        pc.batchItems = pc.batchItems.filter((x) => x.id !== id);
        if (pc.activeBatchId === id) pc.activeBatchId = null;
        renderBatchList();
      };
    });
  }

  async function enqueueFiles(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    const srtFile = files.find((f) => /\.srt$/i.test(f.name || ''));
    const videoFiles = files.filter((f) => /^video\//i.test(f.type) || /\.(mp4|mov|m4v|webm|mkv)$/i.test(f.name || ''));

    if (videoFiles.length) {
      let firstNew = null;
      for (const f of videoFiles) {
        const dup = pc.batchItems.find((x) => x.name === f.name && x.file.size === f.size);
        if (dup) {
          if (!firstNew) firstNew = dup;
          continue;
        }
        const item = {
          id: 'b_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
          file: f,
          name: f.name || 'Video.mp4',
          sizeMb: (f.size / (1024 * 1024)).toFixed(1),
          status: 'pending',
          errMsg: '',
        };
        pc.batchItems.push(item);
        if (!firstNew) firstNew = item;
      }
      renderBatchList();
      if (firstNew && !VL.state.busy && !pc.batchRunning) {
        pc.activeBatchId = firstNew.id;
        renderBatchList();
        switchCenterView('editor');
        await VL.loadVideoFile(firstNew.file, firstNew.name);
      }
      if (videoFiles.length > 1) {
        VL.showToast(`📦 Đã thêm ${videoFiles.length} video vào Hàng đợi Batch PC!`, 'ok');
      }
    }

    if (srtFile) {
      await importSrtFile(srtFile);
    }

    if (!videoFiles.length && !srtFile) {
      VL.showToast('Hãy chọn file video (.mp4 / .mov / .webm) hoặc file phụ đề (.srt)!', 'err');
    }
  }

  // Override multi-file selection on #inpVideoFile (captured before app.js single handler via replace)
  const inpVid = $('inpVideoFile');
  if (inpVid) {
    inpVid.onchange = async (e) => {
      const files = Array.from(e.target.files || []);
      e.target.value = '';
      if (!files.length) return;
      try {
        await enqueueFiles(files);
      } catch (err) {
        VL.showError(err.message);
      }
    };
  }

  // Batch Drop Zone click + Full-Window Multi-File Drag & Drop
  const batchDrop = $('pcBatchDropZone');
  if (batchDrop) batchDrop.onclick = () => $('inpVideoFile')?.click();

  let dragDepth = 0;
  const isFileDrag = (e) => e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');
  const setDragStyle = (on) => {
    $('stage')?.classList.toggle('drag-over', on);
    batchDrop?.classList.toggle('drag-over', on);
  };
  window.addEventListener('dragenter', (e) => {
    if (!isFileDrag(e)) return;
    e.preventDefault();
    dragDepth++;
    setDragStyle(true);
  });
  window.addEventListener('dragover', (e) => {
    if (!isFileDrag(e)) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    setDragStyle(true);
  });
  window.addEventListener('dragleave', (e) => {
    if (!isFileDrag(e)) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) setDragStyle(false);
  });
  window.addEventListener('drop', async (e) => {
    if (!isFileDrag(e)) return;
    e.preventDefault();
    dragDepth = 0;
    setDragStyle(false);
    try {
      await enqueueFiles(e.dataTransfer?.files);
    } catch (err) {
      VL.showError(err.message);
    }
  });

  if ($('btnPcClearDoneBatch')) {
    $('btnPcClearDoneBatch').onclick = () => {
      pc.batchItems = pc.batchItems.filter((x) => x.status !== 'done' && x.status !== 'error');
      renderBatchList();
    };
  }

  // Automated Batch Runner
  if ($('btnPcStopBatch')) {
    $('btnPcStopBatch').onclick = () => {
      pc.batchStopReq = true;
      $('btnCancel')?.click();
      VL.showToast('⏹️ Đang dừng hàng đợi Batch...', '');
    };
  }

  if ($('btnPcRunBatch')) {
    $('btnPcRunBatch').onclick = async () => {
      const pending = pc.batchItems.filter((x) => x.status === 'pending' || x.status === 'error');
      if (!pending.length) {
        VL.showToast('Tất cả video trong hàng đợi đã hoàn tất!', 'ok');
        return;
      }
      if (pc.batchRunning || VL.state.busy) return;

      pc.batchRunning = true;
      pc.batchStopReq = false;
      $('btnPcRunBatch').style.display = 'none';
      $('btnPcStopBatch').style.display = 'inline-flex';
      const statusBar = $('pcBatchStatusBar');
      if (statusBar) statusBar.style.display = 'block';

      let okCount = 0;
      for (let i = 0; i < pending.length; i++) {
        if (pc.batchStopReq) break;
        const it = pending[i];
        pc.activeBatchId = it.id;
        it.status = 'running';
        it.errMsg = '';
        renderBatchList();
        if (statusBar) statusBar.textContent = `⚡ Đang chạy Batch ${i + 1}/${pending.length}: ${it.name}`;

        try {
          switchCenterView('editor');
          await VL.loadVideoFile(it.file, it.name);
          await VL.runPipeline({ reuseSrt: false });

          if (pc.batchStopReq) {
            it.status = 'pending';
            break;
          }
          if (VL.state.lastResultBlob) {
            const outName = cleanFileName(it.name, '_VanLinhPC', VL.state.lastResultExt || 'mp4');
            const savedToFolder = await saveBlobOnPc(VL.state.lastResultBlob, outName, { silentIfFolder: true });
            if (!savedToFolder) {
              const a = document.createElement('a');
              a.href = VL.state.lastResultUrl;
              a.download = outName;
              document.body.appendChild(a);
              a.click();
              a.remove();
            }
            it.status = 'done';
            okCount++;
          } else {
            it.status = 'error';
            it.errMsg = $('errorText')?.textContent || 'Không xuất được file';
          }
        } catch (err) {
          it.status = 'error';
          it.errMsg = err?.message || 'Lỗi không xác định';
        }
        renderBatchList();
      }

      pc.batchRunning = false;
      $('btnPcRunBatch').style.display = 'inline-flex';
      $('btnPcStopBatch').style.display = 'none';
      if (statusBar) {
        statusBar.textContent = pc.batchStopReq
          ? `⏹️ Đã dừng Batch (hoàn tất ${okCount}/${pending.length} video)`
          : `✅ Hoàn tất Batch: ${okCount}/${pending.length} video đã xuất!`;
      }
      VL.showToast(`🎉 Hoàn tất Batch: ${okCount}/${pending.length} video!`, 'ok');
    };
  }

  // ===== 8. LIFECYCLE EVENT LISTENERS FROM SHARED CORE =====
  window.addEventListener('vl:video-loaded', (e) => {
    const d = e.detail || {};
    stopPreviewPlayback();
    pc.selectedCueIdx = -1;
    if ($('pcProjectName')) $('pcProjectName').textContent = d.name || 'Video';
    if ($('pcProjectMeta')) $('pcProjectMeta').textContent = `· ${d.width}×${d.height} · ${fmtTc(d.duration)}`;
    $('btnPcViewResult')?.classList.remove('has-result');
    updateTimecodeUi($('sourceVideo')?.currentTime || 0);
    renderTimeline();
    syncQuickToggles();
    // Auto-fit timeline zoom nicely for loaded video duration
    const dur = Math.max(10, Number(d.duration) || 30);
    const vw = Math.max(360, ($('pcTlScroll')?.clientWidth || 720) - 48);
    pc.pxPerSec = Math.max(24, Math.min(120, Math.round(vw / Math.min(dur, 120))));
    if ($('rngPcTlZoom')) $('rngPcTlZoom').value = String(pc.pxPerSec);
    renderTimeline();
  });

  window.addEventListener('vl:cues-updated', () => {
    renderTimeline();
    VL.renderPreviewCanvas();
  });

  window.addEventListener('vl:config-changed', () => {
    syncQuickToggles();
    renderTimeline();
  });

  window.addEventListener('vl:export-done', async (e) => {
    const d = e.detail || {};
    $('btnPcViewResult')?.classList.add('has-result');
    // In single-video mode, auto-save to chosen folder if configured & switch to Result view
    if (!pc.batchRunning) {
      if (pc.exportDirHandle && d.blob) {
        const outName = cleanFileName(d.sourceName, d.postEdited ? '_Edited' : '_VanLinhPC', d.ext || 'mp4');
        await saveBlobOnPc(d.blob, outName, { silentIfFolder: true });
      }
      switchCenterView('result');
    }
    renderTimeline();
  });

  // ===== 9. DESKTOP KEYBOARD SHORTCUTS =====
  window.addEventListener('keydown', (e) => {
    // Ignore when CapCut modal or any other modal is open
    if ($('capcutModal')?.classList.contains('open')) return;
    if (document.querySelector('.modal-backdrop.open')) return;

    const tag = (e.target?.tagName || '').toUpperCase();
    const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable;

    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      if (!VL.state.busy) $('btnGo')?.click();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      if (VL.state.lastResultBlob) VL.downloadMp4File();
      else if (VL.state.lastSrt) exportSrtFile();
      return;
    }
    if (typing) return;

    if (e.code === 'Space') {
      if (VL.state.videoDuration > 0 && $('pcViewEditor')?.classList.contains('active')) {
        e.preventDefault();
        togglePreviewPlayback();
      }
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      if (VL.state.videoDuration > 0) {
        e.preventDefault();
        stopPreviewPlayback();
        const delta = (e.shiftKey ? 5 : 0.5) * (e.key === 'ArrowLeft' ? -1 : 1);
        seekPreviewTo(($('sourceVideo')?.currentTime || 0) + delta);
      }
    } else if (e.key === 'Delete' && pc.selectedCueIdx >= 0) {
      e.preventDefault();
      $('btnPcCueDel')?.click();
    }
  });

  // Initial sync
  syncQuickToggles();
  renderTimeline();
  renderBatchList();
}

// Mount immediately if VLStudio is ready, or wait for vl:studio-ready event
if (window.VLStudio) {
  initPcStudio(window.VLStudio);
} else {
  window.addEventListener('vl:studio-ready', () => initPcStudio(window.VLStudio), { once: true });
}
