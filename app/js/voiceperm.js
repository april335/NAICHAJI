/* ===== voiceperm.js · 设备权限三态与角色能力开关（默认保守，按需请求） =====
   原则（R2/R3/R5 定稿）：
   1. 设备授权 ≠ 角色能力：用户向浏览器授予麦克风/摄像头，角色主动来电单独控制且默认关。
   2. 三态 not-requested / granted / denied 是运行时态，不持久化；仅在 user 主动点录音/通话时请求。
   3. 轨道用完立即 track.stop()；拒绝权限只影响本次功能，绝不循环弹授权框。 */
VP.voicePerm = (() => {
  const runtime = { mic: 'not-requested', camera: 'not-requested' };
  const subs = new Set();
  const DEFAULT = {
    mic: 'ask', camera: 'off', speaker: true, autoAnswer: false,
    toneTag: true, videoNoUpload: true, voiceInBackup: false
  };

  const emit = () => subs.forEach(fn => { try { fn(); } catch (e) { /* 忽略 */ } });
  const subscribe = (fn) => { subs.add(fn); return () => subs.delete(fn); };

  function isSecure() {
    try {
      return !!(window.isSecureContext && navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
    } catch (e) { return false; }
  }
  const state = (kind) => {
    if (!isSecure()) return 'denied';
    return runtime[kind === 'camera' ? 'camera' : 'mic'] || 'not-requested';
  };
  const stateLabel = (s) => ({
    'not-requested': '未询问', granted: '已授权', denied: '未授权'
  }[s] || '未询问');

  async function get() {
    try {
      const s = await VP.store.getSettings();
      return { ...DEFAULT, ...(s.voicePerm || {}) };
    } catch (e) { return { ...DEFAULT }; }
  }
  async function set(patch) {
    const next = { ...(await get()), ...(patch || {}) };
    next.mic = ['ask', 'on', 'off'].indexOf(next.mic) >= 0 ? next.mic : 'ask';
    next.camera = ['off', 'on'].indexOf(next.camera) >= 0 ? next.camera : 'off';
    ['speaker', 'autoAnswer', 'toneTag', 'videoNoUpload', 'voiceInBackup'].forEach(k => { next[k] = !!next[k]; });
    await VP.store.saveSettings({ voicePerm: next });
    emit();
    return next;
  }

  /* 从浏览器权限接口同步一次真实状态（不主动弹窗） */
  async function refresh() {
    if (!isSecure()) {
      runtime.mic = 'denied'; runtime.camera = 'denied'; emit();
      return { ...runtime };
    }
    if (navigator.permissions && navigator.permissions.query) {
      for (const [kind, name] of [['mic', 'microphone'], ['camera', 'camera']]) {
        try {
          const p = await navigator.permissions.query({ name });
          runtime[kind] = p.state === 'granted' ? 'granted' : (p.state === 'denied' ? 'denied' : 'not-requested');
        } catch (e) { /* 浏览器不支持该权限名时保留原状态 */ }
      }
    }
    emit();
    return { ...runtime };
  }

  /* 按需请求设备，返回 MediaStream；调用方必须在结束时 stopStream(stream) */
  async function request(kind) {
    const k = kind === 'camera' ? 'camera' : 'mic';
    const cfg = await get();
    if (k === 'mic' && cfg.mic === 'off') return { ok: false, state: 'denied', reason: '麦克风已关闭' };
    if (k === 'camera' && cfg.camera !== 'on') return { ok: false, state: 'denied', reason: '摄像头未开启' };
    if (!isSecure()) {
      runtime[k] = 'denied'; emit();
      return { ok: false, state: 'denied', reason: '需 HTTPS 或 localhost 才能使用设备' };
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia(
        k === 'camera' ? { video: true, audio: true } : { audio: true }
      );
      runtime[k] = 'granted'; emit();
      return { ok: true, stream, state: 'granted' };
    } catch (e) {
      const denied = !!(e && (e.name === 'NotAllowedError' || e.name === 'PermissionDeniedError'));
      runtime[k] = denied ? 'denied' : 'not-requested'; emit();
      return {
        ok: false, state: runtime[k],
        reason: denied ? '权限被拒绝，可在浏览器地址栏重新允许' : '设备不可用或已被占用'
      };
    }
  }

  function stopStream(stream) {
    try {
      if (stream && stream.getTracks) stream.getTracks().forEach(t => { try { t.stop(); } catch (e) { /* 忽略 */ } });
    } catch (e) { /* 忽略 */ }
  }

  async function canRecord() {
    const cfg = await get();
    if (cfg.mic === 'off') return { ok: false, reason: '麦克风权限已关闭' };
    if (!isSecure()) return { ok: false, reason: '需 HTTPS 或 localhost' };
    if (state('mic') === 'denied') return { ok: false, reason: '麦克风未授权，可改用文字' };
    return { ok: true };
  }
  async function canCall(kind) {
    const cfg = await get();
    if (!isSecure()) return { ok: false, reason: '需 HTTPS 或 localhost' };
    if (state('mic') === 'denied' || cfg.mic === 'off') return { ok: false, reason: '麦克风未授权，可改用文字' };
    if (kind === 'video' && (cfg.camera !== 'on' || state('camera') === 'denied')) {
      return { ok: false, reason: '摄像头未开启，可改用语音通话' };
    }
    return { ok: true };
  }

  return { DEFAULT, isSecure, state, stateLabel, get, set, refresh, request, stopStream, canRecord, canCall, subscribe };
})();
