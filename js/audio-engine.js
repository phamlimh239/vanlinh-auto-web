/**
 * Client-Side Web Audio Engine (0đ Server Cost, iOS Safari RAM-Safe):
 *  - Extracts compact 16kHz Mono 16-bit WAV (~1.9 MB/min) for Groq/Gemini AI
 *  - Calls /api/tts for Vietnamese dubbing with bounded concurrency (2 workers)
 *  - Mixes Original Audio + Time-Aligned Vietnamese TTS + Auto-Ducked Looping BGM via OfflineAudioContext
 */

import { API_BASE } from './api-config.js';

function getAudioCtxClass() {
  return window.AudioContext || window.webkitAudioContext;
}

function getOfflineAudioCtxClass() {
  return window.OfflineAudioContext || window.webkitOfflineAudioContext;
}

export function encodePcm16Wav(float32Samples, sampleRate) {
  const dataLen = float32Samples.length * 2;
  const buf = new ArrayBuffer(44 + dataLen);
  const dv = new DataView(buf);
  const writeStr = (off, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(off + i, s.charCodeAt(i)); };

  writeStr(0, 'RIFF');
  dv.setUint32(4, 36 + dataLen, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true);
  dv.setUint16(22, 1, true);
  dv.setUint32(24, sampleRate, true);
  dv.setUint32(28, sampleRate * 2, true);
  dv.setUint16(32, 2, true);
  dv.setUint16(34, 16, true);
  writeStr(36, 'data');
  dv.setUint32(40, dataLen, true);

  let off = 44;
  for (let i = 0; i < float32Samples.length; i++) {
    const s = Math.max(-1, Math.min(1, float32Samples[i]));
    dv.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    off += 2;
  }
  return new Blob([buf], { type: 'audio/wav' });
}

/**
 * Decode an audio/video File into an AudioBuffer safely on iOS Safari.
 */
export async function decodeMediaAudio(blobOrFile) {
  const AC = getAudioCtxClass();
  const ctx = new AC();
  try {
    const ab = await blobOrFile.arrayBuffer();
    const decoded = await ctx.decodeAudioData(ab);
    return decoded;
  } catch {
    return null; // Video has no audio track or unsupported audio codec
  } finally {
    try { await ctx.close(); } catch {}
  }
}

/**
 * Extract compact 16kHz Mono WAV for Groq Whisper / Gemini Audio upload.
 * Keeps iPhone RAM tiny by immediately releasing intermediate buffers.
 */
export async function extractAudio16kWav(videoFile, onProgress) {
  onProgress?.(8, '🎧 Đang tách âm thanh chuẩn 16kHz ngay trên máy...');
  const decoded = await decodeMediaAudio(videoFile);
  if (!decoded || decoded.duration <= 0.1) {
    return { wavBlob: null, origBuffer: null };
  }

  const targetRate = 16000;
  const targetLength = Math.max(1, Math.ceil(decoded.duration * targetRate));
  const OAC = getOfflineAudioCtxClass();
  const offline = new OAC(1, targetLength, targetRate);
  const src = offline.createBufferSource();
  src.buffer = decoded;
  src.connect(offline.destination);
  src.start(0);

  const rendered = await offline.startRendering();
  const mono = rendered.getChannelData(0);
  const wavBlob = encodePcm16Wav(mono, targetRate);
  return { wavBlob, origBuffer: decoded };
}

/**
 * Fetch a single TTS clip via /api/tts and decode to AudioBuffer.
 */
export async function synthesizeSingleTts({ text, voice, rate, geminiKey, signal }) {
  const token = (typeof localStorage !== 'undefined' && localStorage.getItem('vl_ios_auth_token')) || '';
  const deviceHash = (typeof localStorage !== 'undefined' && localStorage.getItem('vl_ios_device_hash')) || '';
  const r = await fetch(`${API_BASE}/tts`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-VL-Token': token,
      'X-VL-Device': deviceHash,
    },
    signal,
    body: JSON.stringify({ text, voice, rate, geminiKey }),
  });
  if (!r.ok) {
    let msg = `Lỗi tạo giọng (${r.status})`;
    try {
      const j = await r.json();
      if (j.error) msg = j.error;
    } catch {}
    throw new Error(msg);
  }
  const provider = r.headers.get('X-TTS-Provider') || 'edge';
  const blob = await r.blob();
  return { blob, provider };
}

/**
 * Synthesize all SRT cues in parallel (2 workers — safe for iPhone Safari & Edge-TTS).
 */
export async function synthesizeAllCues({ cues, voice, speed, geminiKey, onProgress, signal }) {
  const AC = getAudioCtxClass();
  const decodeCtx = new AC();
  const results = new Array(cues.length).fill(null);
  let completed = 0;
  let nextIndex = 0;

  async function worker() {
    while (nextIndex < cues.length) {
      if (signal?.aborted) throw new Error('Đã hủy tác vụ.');
      const idx = nextIndex++;
      const cue = cues[idx];
      const text = String(cue.text || '').replace(/\n+/g, ' ').trim();
      if (!text) {
        completed++;
        continue;
      }

      let lastErr = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const { blob } = await synthesizeSingleTts({
            text,
            voice,
            rate: speed,
            geminiKey,
            signal,
          });
          const ab = await blob.arrayBuffer();
          const audioBuf = await decodeCtx.decodeAudioData(ab);
          results[idx] = { start: cue.start, end: cue.end, buffer: audioBuf };
          lastErr = null;
          break;
        } catch (e) {
          if (e.name === 'AbortError' || signal?.aborted) throw new Error('Đã hủy tác vụ.');
          lastErr = e;
        }
      }
      if (lastErr) {
        // Keep pipeline resilient on single weird punctuation cue
        console.warn(`TTS cue #${idx + 1} skipped:`, lastErr.message);
      }

      completed++;
      const pct = 52 + Math.round((completed / Math.max(1, cues.length)) * 18);
      onProgress?.(pct, `🎙️ Đang tạo giọng lồng tiếng (${completed}/${cues.length} câu)...`);
    }
  }

  try {
    await Promise.all([worker(), worker()]);
  } finally {
    try { await decodeCtx.close(); } catch {}
  }

  return results.filter(Boolean);
}

/**
 * Mix Original Video Audio + Time-Aligned Vietnamese TTS + Auto-Ducked BGM into a clean 44.1kHz Stereo AudioBuffer.
 */
export async function mixMasterAudio({
  origBuffer,
  ttsClips,
  bgmBuffer,
  durationSec,
  origVol = 0,
  bgmVol = 0.15,
  dubEnabled = false,
  sampleRate = 44100,
}) {
  const totalSec = Math.max(0.5, Number(durationSec) || 1);
  const totalSamples = Math.ceil(totalSec * sampleRate);
  const OAC = getOfflineAudioCtxClass();
  const offline = new OAC(2, totalSamples, sampleRate);

  // Master compressor to prevent clipping when voice + bgm + orig combine
  const comp = offline.createDynamicsCompressor();
  comp.threshold.value = -3;
  comp.knee.value = 12;
  comp.ratio.value = 4;
  comp.attack.value = 0.005;
  comp.release.value = 0.12;
  comp.connect(offline.destination);

  // Trim leading/trailing silence per TTS clip & hard-anchor to exact cue.start (zero lip-sync drift!)
  function trimBufferBounds(buf) {
    const data = buf.getChannelData(0);
    const thr = 0.012;
    const sr = buf.sampleRate;
    let s = 0;
    while (s < data.length && Math.abs(data[s]) < thr) s++;
    let e = data.length - 1;
    while (e > s && Math.abs(data[e]) < thr) e--;
    const pad = Math.round(sr * 0.015);
    const startSec = Math.max(0, (s - pad) / sr);
    const endSec = Math.min(buf.duration, (e + pad) / sr);
    return { offset: startSec, dur: Math.max(0.05, endSec - startSec) };
  }

  // Determine exact speech windows for smooth auto-ducking
  const speechWindows = [];
  const validClips = dubEnabled ? (ttsClips || []).filter((c) => c?.buffer) : [];

  for (let i = 0; i < validClips.length; i++) {
    const clip = validClips[i];
    const nextStart = i + 1 < validClips.length ? validClips[i + 1].start : totalSec;
    const availSec = Math.max(0.28, nextStart - clip.start - 0.02);
    const { offset, dur } = trimBufferBounds(clip.buffer);
    let playRate = 1.0;
    if (dur > availSec) {
      playRate = Math.min(1.85, dur / availSec);
    }
    const actualDur = Math.min(dur / playRate, Math.max(0.25, availSec + 0.06));
    const startAt = Math.max(0, clip.start);
    const endTime = Math.min(totalSec, startAt + actualDur);

    const src = offline.createBufferSource();
    src.buffer = clip.buffer;
    src.playbackRate.value = playRate;
    const gain = offline.createGain();
    gain.gain.setValueAtTime(1.15, startAt);
    if (endTime - startAt > 0.04) {
      gain.gain.setValueAtTime(1.15, Math.max(startAt, endTime - 0.025));
      gain.gain.linearRampToValueAtTime(0.0, endTime);
    }
    src.connect(gain);
    gain.connect(comp);
    src.start(startAt, offset, Math.max(0.05, (endTime - startAt) * playRate));

    speechWindows.push([startAt, endTime]);
  }

  // Helper to apply smooth ducking envelope to a GainNode
  function applyDucking(gainParam, baseGain, duckRatio) {
    gainParam.setValueAtTime(baseGain, 0);
    if (!speechWindows.length || baseGain <= 0.001) return;
    const ducked = baseGain * duckRatio;
    for (const [s, e] of speechWindows) {
      const fadeIn = Math.max(0, s - 0.08);
      const fadeOut = Math.min(totalSec, e + 0.14);
      gainParam.setTargetAtTime(ducked, fadeIn, 0.04);
      gainParam.setTargetAtTime(baseGain, fadeOut, 0.08);
    }
  }

  // 1. Original video audio
  if (origBuffer && origVol > 0.005) {
    const src = offline.createBufferSource();
    src.buffer = origBuffer;
    const g = offline.createGain();
    applyDucking(g.gain, origVol, dubEnabled ? 0.35 : 1.0);
    src.connect(g);
    g.connect(comp);
    src.start(0);
  }

  // 2. Looping BGM with smooth auto-ducking
  if (bgmBuffer && bgmVol > 0.005) {
    const src = offline.createBufferSource();
    src.buffer = bgmBuffer;
    src.loop = true;
    const g = offline.createGain();
    applyDucking(g.gain, bgmVol, dubEnabled ? 0.36 : 1.0);
    src.connect(g);
    g.connect(comp);
    src.start(0);
    src.stop(totalSec);
  }

  return await offline.startRendering();
}
