/* ===== voice.js · 语音消息 / 语气识别 / 半双工通话态（首期级联，R1~R7 定稿） =====
   1. 严格复用 flow 两阶段发送：prepareUserMessage 落用户消息 → 单独上屏 → sendMessage 生成回复。
   2. 正文读取统一经 VP.msgModel；语气线索只进当轮 Prompt（toneHint），不写长期记忆。
   3. 主 / 分身空间由 session 的 space 决定，callLogs 带 space 隔离。
   4. 通话无真实对端：录音 → 转写与语气 → 现有文本 LLM → TTS 播报，半双工一轮一次。 */
VP.voice = (() => {
  const MAX_SEC = 60;
  let recorderState = null;
  let callState = null;

  /* ===== 声学特征提取（纯本地 Web Audio，不上传） ===== */
  function analyzeSamples(samples, durationSec) {
    const n = samples.length || 1;
    const sum = samples.reduce((a, b) => a + b, 0);
    const avgRms = sum / n;
    const peakRms = samples.reduce((a, b) => Math.max(a, b), 0);
    const head = samples.slice(0, Math.max(1, Math.floor(n / 3)));
    const tail = samples.slice(-Math.max(1, Math.floor(n / 3)));
    const avgOf = (arr) => arr.reduce((a, b) => a + b, 0) / (arr.length || 1);
    const loudnessTrend = avgOf(tail) - avgOf(head);
    const quiet = samples.filter(v => v < Math.max(0.008, avgRms * 0.35)).length;
    const pauseRatio = quiet / n;
    /* 零交叉率近似语速与音高趋势（仅作粗粒度语气线索） */
    let zc = 0;
    for (let i = 1; i < samples.length; i++) if ((samples[i - 1] < 0) !== (samples[i] < 0)) zc++;
    const zcr = zc / Math.max(0.1, durationSec);
    return {
      durationSec: Math.round(durationSec * 10) / 10,
      avgRms: Math.round(avgRms * 10000) / 10000,
      peakRms: Math.round(peakRms * 10000) / 10000,
      loudnessTrend: Math.round(loudnessTrend * 10000) / 10000,
      zcr: Math.round(zcr),
      speechRate: zcr > 260 ? '急促' : (zcr < 90 ? '缓慢' : '平稳'),
      pauseRatio: Math.round(pauseRatio * 100) / 100,
      pitchTrend: zcr > 260 ? '偏高' : (zcr < 90 ? '偏低' : '平稳')
    };
  }
  function acousticTone(ac) {
    if (!ac || !ac.avgRms) return { label: '平静', intensity: '低', basis: 'acoustic', confidence: 0.3 };
    if (ac.pauseRatio > 0.42) return { label: '犹豫', intensity: '中', basis: 'acoustic', confidence: 0.55 };
    if (ac.peakRms > 0.28 || ac.loudnessTrend > 0.06) return { label: '激动', intensity: '高', basis: 'acoustic', confidence: 0.65 };
    if (ac.speechRate === '急促') return { label: '急促', intensity: '中', basis: 'acoustic', confidence: 0.6 };
    if (ac.pitchTrend === '偏低') return { label: '低沉', intensity: '中', basis: 'acoustic', confidence: 0.55 };
    return { label: '平稳', intensity: '低', basis: 'acoustic', confidence: 0.6 };
  }

  /* ===== 语气融合判读：声学线索 + 文本 + LLM 上下文判读，失败回落声学 ===== */
  async function judgeTone({ transcript, acoustic, roleId, context }) {
    const base = acousticTone(acoustic);
    const text = String(transcript || '').trim();
    const punct = /[！!]{1,}|[？?]{2,}|…{2,}/.test(text);
    if (!text) return base;
    let scheme = null;
    try { scheme = await VP.store.resolveScheme(roleId, 'chat'); } catch (e) { /* 忽略 */ }
    if (!scheme) {
      const label = punct && base.label === '平稳' ? '激动' : base.label;
      return { ...base, label, basis: 'acoustic+text' };
    }
    const t0 = performance.now();
    try {
      const prompt = [
        '根据下面这条语音的转写内容与声学线索，判断说话人的情绪语气。',
        '只输出一行 JSON：{"emotion":"平静|温柔|激动|急促|低沉|犹豫|平稳|委屈|生气","intensity":"低|中|高","hint":"一句话"}',
        '不要输出任何解释或 Markdown。',
        `转写：${text.slice(0, 500)}`,
        `声学线索：响度 ${acoustic && acoustic.avgRms}，响度趋势 ${acoustic && acoustic.loudnessTrend}，语速 ${acoustic && acoustic.speechRate}，停顿占比 ${acoustic && acoustic.pauseRatio}`,
        context ? `上下文：${String(context).slice(0, 300)}` : ''
      ].filter(Boolean).join('\n');
      const res = await VP.ai.callChat({
        scheme, aiRoleId: roleId || '', aiName: '语气识别',
        purpose: 'toneDetect', silentFail: true, timeoutMs: 10000,
        messages: [{ role: 'user', content: prompt }]
      });
      const ok = !!res && res.ok;
      await VP.voiceModels.logVoice({
        purpose: 'tone', model: { id: 'tone-judge', label: '语气判读' }, scheme, ok,
        httpCode: ok ? 200 : 0, errText: ok ? '' : String((res && res.error) || '解析失败'),
        summary: `${text.length} 字`, costTime: Math.round(performance.now() - t0), silentFail: true
      });
      if (ok) {
        const raw = String(res.content || '').match(/\{[\s\S]*\}/);
        if (raw) {
          const j = JSON.parse(raw[0]);
          const label = String(j.emotion || base.label).slice(0, 10);
          const intensity = ['低', '中', '高'].indexOf(j.intensity) >= 0 ? j.intensity : base.intensity;
          return { label, intensity, basis: 'fusion', confidence: 0.8, hint: String(j.hint || '').slice(0, 80) };
        }
      }
    } catch (e) { /* 失败回落声学线索 */ }
    return punct && base.label === '平稳' ? { ...base, label: '激动', basis: 'acoustic+text' } : base;
  }

  /* ===== 录音：MediaRecorder + AnalyserNode + 并行浏览器实时识别 ===== */
  function record(opts) {
    opts = opts || {};
    const maxSec = Math.min(MAX_SEC, Math.max(5, Number(opts.maxSec) || MAX_SEC));
    return (async () => {
      const perm = await VP.voicePerm.request('mic');
      if (!perm.ok) return { ok: false, reason: perm.reason };
      const stream = perm.stream;
      let actx = null;
      try {
        const chunks = [];
        const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4']
          .find(t => window.MediaRecorder && MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t)) || '';
        const mr = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
        const started = performance.now();
        const samples = [];
        if (window.AudioContext || window.webkitAudioContext) {
          try {
            const AC = window.AudioContext || window.webkitAudioContext;
            actx = new AC();
            const src = actx.createMediaStreamSource(stream);
            const an = actx.createAnalyser();
            an.fftSize = 512;
            src.connect(an);
            const buf = new Float32Array(an.fftSize);
            const timer = setInterval(() => {
              try {
                an.getFloatTimeDomainData(buf);
                let s = 0;
                for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
                samples.push(Math.sqrt(s / buf.length));
              } catch (e) { /* 忽略 */ }
            }, 80);
            recorderState = { stopSample: () => clearInterval(timer) };
          } catch (e) { actx = null; }
        }
        VP.voiceModels.startBrowserRecognition();
        if (opts.onStart) opts.onStart();
        const done = await new Promise((resolve) => {
          let finished = false;
          const finish = () => {
            if (finished) return;
            finished = true;
            clearTimeout(autoStop);
            if (recorderState && recorderState.stopSample) recorderState.stopSample();
            recorderState = null;
            const live = VP.voiceModels.stopBrowserRecognition();
            resolve({ blob: new Blob(chunks, { type: mr.mimeType || mime || 'audio/webm' }), liveTranscript: live });
          };
          mr.ondataavailable = (e) => { if (e && e.data && e.data.size) chunks.push(e.data); };
          mr.onstop = finish;
          mr.onerror = () => finish();
          const autoStop = setTimeout(() => { try { mr.stop(); } catch (e) { finish(); } }, maxSec * 1000);
          recorderState = Object.assign(recorderState || {}, {
            stop: () => { try { mr.stop(); } catch (e) { finish(); } },
            cancel: () => { chunks.length = 0; try { mr.stop(); } catch (e) { finish(); } }
          });
          try { mr.start(); } catch (e) { finish(); }
        });
        const durationSec = Math.max(0.5, (performance.now() - started) / 1000);
        const acoustic = analyzeSamples(samples, durationSec);
        return { ok: true, ...done, durationSec, acoustic, tone: acousticTone(acoustic) };
      } catch (e) {
        return { ok: false, reason: '录音失败：' + (e.message || e) };
      } finally {
        VP.voicePerm.stopStream(stream);
        if (actx) { try { await actx.close(); } catch (e) { /* 忽略 */ } }
      }
    })();
  }
  /* 松手结束：保留已录 chunks，触发 mr.onstop 正常收尾 */
  const stopRecord = () => {
    if (!recorderState) return false;
    try { if (recorderState.stop) { recorderState.stop(); return true; } } catch (e) { /* 忽略 */ }
    return false;
  };
  /* 上滑取消：清空 chunks 后停止 */
  const cancelRecord = () => {
    if (recorderState && recorderState.cancel) {
      try { recorderState.cancel(); } catch (e) { /* 忽略 */ }
    } else stopRecord();
    VP.voiceModels.stopBrowserRecognition();
  };

  /* ===== 语音消息两阶段 =====
     阶段一：prepareVoice → 转写/语气/存音频/落用户消息，UI 立刻单独上屏语音气泡
     阶段二：sendVoiceReply → sendMessage 生成角色回复，可附 TTS 播报 */
  async function prepareVoice(roleId, blob, opts) {
    opts = opts || {};
    let asr;
    if (opts.overrideText) asr = { ok: true, text: String(opts.overrideText).trim(), asr: 'manual' };
    else asr = await VP.voiceModels.transcribe(blob, { liveTranscript: opts.liveTranscript });
    const transcript = String(asr.text || '').trim();
    if (!transcript) return { ok: false, needText: true, reason: '未识别到内容，请补一句文字后发送', durationSec: opts.durationSec || 0 };
    const acoustic = opts.acoustic || null;
    const tone = await judgeTone({ transcript, acoustic, roleId, context: opts.context });
    const mediaId = blob && VP.media && VP.media.saveAudio
      ? await VP.media.saveAudio(blob, { durationSec: opts.durationSec, mime: blob.type })
      : '';
    const meta = {
      kind: 'voice',
      voice: {
        mediaId, durationSec: opts.durationSec || 0, transcript,
        tone: { label: tone.label, intensity: tone.intensity, basis: tone.basis },
        asr: asr.asr || 'none', engine: opts.engine || ''
      }
    };
    const prep = await VP.flow.prepareUserMessage(roleId, transcript, {
      space: opts.space, meta
    });
    if (!prep.ok) return prep;
    const toneHint = `「${transcript.slice(0, 300)}」\n语气线索：${tone.label}（强度 ${tone.intensity}，依据 ${tone.basis}）。`;
    return { ...prep, tone, toneHint, asr: asr.asr || 'none', mediaId };
  }
  async function sendVoiceReply(roleId, text, prep, opts) {
    opts = opts || {};
    const res = await VP.flow.sendMessage(roleId, text, {
      userMsg: prep.userMsg, session: prep.session, role: prep.role,
      toneHint: opts.toneHint || prep.toneHint, space: prep.session && prep.session.space
    });
    if (res.ok && (opts.speak !== false)) {
      const perm = await VP.voicePerm.get();
      if (perm.speaker) {
        const replyText = (res.aiMsg && res.aiMsg.content) || '';
        if (replyText) {
          const role = prep.role || await VP.store.getRole(roleId);
          VP.voice.synthesize(replyText, roleId, { voiceConfig: role && role.voiceConfig })
            .catch(() => { /* 播报失败不回滚已上屏回复 */ });
        }
      }
    }
    return res;
  }
  const synthesize = (text, roleId, opts) => VP.voiceModels.synthesize(text, opts);

  /* ===== 语音气泡渲染（正文由 VP.msgModel 读取，撤回/引用/编辑规则统一） ===== */
  function voiceBubbleHtml(msg, isMe) {
    const v = msg.voice || {};
    const sec = Math.max(1, Math.round(Number(v.durationSec) || 1));
    const bars = [5, 11, 7, 16, 10, 14, 6, 12, 8, 15, 9, 5]
      .map(h => `<i style="height:${h}px"></i>`).join('');
    const toneHtml = (v.tone && v.tone.label && optsToneVisible())
      ? `<span class="vp-vtone">${VP.esc(v.tone.label)}</span>` : '';
    const src = v.asr === 'browser' ? '浏览器识别' : (v.asr === 'api' ? 'API 转写' : '手补文字');
    const trans = String((VP.msgModel && VP.msgModel.effectiveContent(msg)) || '').trim();
    return `<div class="vp-vbub" data-vmid="${VP.esc(msg.id)}">
      <div class="vp-vrow">
        <button type="button" class="vp-vplay" data-vplay="${VP.esc(msg.id)}" aria-label="播放语音">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l10-6.5z"></path></svg>
        </button>
        <div class="vp-vwav">${bars}</div>
        <span class="vp-vdur">${sec}"</span>
      </div>
      ${toneHtml}
      ${trans ? `<div class="vp-vtrans">${VP.esc(trans)}</div>` : ''}
      <div class="vp-vsrc">语音 · ${VP.esc(src)}${v.engine ? ' · ' + VP.esc(v.engine) : ''}</div>
    </div>`;
  }
  let toneVisibleCache = true;
  const optsToneVisible = () => toneVisibleCache;
  async function refreshToneVisible() {
    try { toneVisibleCache = !!(await VP.voicePerm.get()).toneTag; } catch (e) { toneVisibleCache = true; }
    return toneVisibleCache;
  }
  async function playVoice(msg, btn) {
    const v = msg && msg.voice;
    if (!v || !v.mediaId) { VP.toast('[语音] 音频素材未包含在备份中'); return; }
    const url = await VP.media.resolve(v.mediaId);
    if (!url) { VP.toast('[语音] 音频素材未包含在备份中，转写内容仍可查看'); return; }
    try {
      if (VP._voiceAudio) { VP._voiceAudio.pause(); VP._voiceAudio = null; }
      const a = new Audio(url);
      VP._voiceAudio = a;
      const wave = btn && btn.parentNode ? btn.parentNode.querySelector('.vp-vwav') : null;
      if (wave) wave.classList.add('speaking');
      const clear = () => { if (wave) wave.classList.remove('speaking'); if (VP._voiceAudio === a) VP._voiceAudio = null; };
      a.onended = clear; a.onerror = clear;
      await a.play();
    } catch (e) { VP.toast('语音播放失败', true); }
  }

  /* ===== 半双工通话态（无真实对端，一轮一次） ===== */
  function currentCall() { return callState; }
  async function startCall(roleId, kind) {
    const k = kind === 'video' ? 'video' : 'voice';
    const chk = await VP.voicePerm.canCall(k);
    if (!chk.ok) return { ok: false, reason: chk.reason };
    const req = await VP.voicePerm.request(k);
    if (!req.ok) return { ok: false, reason: req.reason };
    const role = await VP.store.getRole(roleId);
    if (!role) { VP.voicePerm.stopStream(req.stream); return { ok: false, reason: '角色不存在' }; }
    const sess = await VP.flow.getSession(roleId, VP.space ? VP.space.get() : 'main');
    callState = {
      callId: VP.uuid(), roleId, role, session: sess,
      space: VP.space ? VP.space.ofRow(sess) : 'main',
      kind: k, stream: req.stream, startedAt: VP.now(), turns: 0, transcript: [], mediaIds: []
    };
    return { ok: true, call: callState };
  }
  async function callTurn() {
    const c = callState;
    if (!c) return { ok: false, reason: '通话已结束' };
    const rec = await record({ maxSec: 30 });
    if (!rec.ok) return rec;
    const prep = await prepareVoice(c.roleId, rec.blob, {
      liveTranscript: rec.liveTranscript, durationSec: rec.durationSec,
      acoustic: rec.acoustic, space: c.space, engine: '通话'
    });
    if (!prep.ok) return prep;
    c.turns++;
    c.transcript.push(String(prep.userMsg.content || '').slice(0, 120));
    if (prep.mediaId) c.mediaIds.push(prep.mediaId);
    const res = await sendVoiceReply(c.roleId, String(prep.userMsg.content || ''), prep, { speak: true });
    if (!res.ok) return { ...res, userMsg: prep.userMsg };
    const aiText = (res.aiMsg && res.aiMsg.content) || '';
    if (aiText) c.transcript.push(aiText.slice(0, 120));
    return { ok: true, userMsg: prep.userMsg, aiMsg: res.aiMsg, text: aiText };
  }
  async function endCall(status) {
    const c = callState;
    callState = null;
    if (!c) return null;
    cancelRecord();
    VP.voicePerm.stopStream(c.stream);
    const durationSec = Math.max(1, Math.round((VP.now() - c.startedAt) / 1000));
    const summary = c.transcript.slice(0, 6).join(' / ').slice(0, 300);
    const row = {
      id: c.callId, roleId: c.roleId, space: c.space, kind: c.kind,
      direction: 'out', status: status || 'completed',
      durationSec, turns: c.turns, startedAt: c.startedAt,
      summary, mediaIds: c.mediaIds
    };
    try { await VP.db.put('callLogs', row); } catch (e) { /* 忽略 */ }
    return row;
  }

  return {
    MAX_SEC, analyzeSamples, acousticTone, judgeTone, record, stopRecord, cancelRecord,
    prepareVoice, sendVoiceReply, synthesize, voiceBubbleHtml, playVoice,
    refreshToneVisible, currentCall, startCall, callTurn, endCall
  };
})();
