/* ===== call.js · 语音 / 视频通话全屏沉浸态（半双工，无真实对端） =====
   一轮一次：按住说话 → 转写与语气 → 现有文本 LLM → TTS 播报 → 等待下一句；
   视频默认仅本地预览、不上传画面；挂断释放全部轨道并写 callLogs 摘要。 */
(() => {
  const iconPhone = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" width="22" height="22"><path d="M6.6 3.8h3l1.3 3.4-1.8 1.6a11 11 0 006.1 6.1l1.6-1.8 3.4 1.3v3a1.8 1.8 0 01-2 1.8C9.8 19.1 4.9 14.2 4.8 5.8a1.8 1.8 0 011.8-2z"></path></svg>';
  const iconVideo = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" width="22" height="22"><rect x="3" y="6.5" width="12.5" height="11" rx="2"></rect><path d="M15.5 10.4l5-3v9.2l-5-3z"></path></svg>';
  const iconMic = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" width="22" height="22"><rect x="9" y="3.2" width="6" height="11" rx="3"></rect><path d="M5.8 11.4a6.2 6.2 0 0012.4 0M12 17.6v3M9 20.6h6"></path></svg>';

  async function renderCall(params) {
    const p = params || {};
    const c = VP.voice.currentCall();
    if (!c || (p.roleId && c.roleId !== p.roleId)) {
      if (!p.roleId) {
        const v = VP.h('view');
        v.innerHTML = `<div class="nav"><button class="back" data-back>←</button><div class="title">通话</div></div>
          <div class="body">${VP.empty({ icon: '📞', title: '没有进行中的通话', sub: '请从聊天页发起语音或视频通话' })}</div>`;
        v.querySelector('[data-back]').onclick = () => VP.back();
        return v;
      }
      const started = await VP.voice.startCall(p.roleId, p.kind || 'voice');
      if (!started.ok) {
        const v = VP.h('view');
        v.innerHTML = `<div class="nav"><button class="back" data-back>←</button><div class="title">无法发起通话</div></div>
          <div class="body">${VP.empty({ icon: '🔇', title: started.reason || '设备不可用', sub: '文字聊天仍可正常使用' })}</div>`;
        v.querySelector('[data-back]').onclick = () => VP.back();
        return v;
      }
    }
    const cur = VP.voice.currentCall();
    const role = cur.role || await VP.store.getRole(cur.roleId);
    const name = role ? VP.store.displayName(role) : 'Char';
    const isVideo = cur.kind === 'video';

    const view = VP.h('view');
    view.classList.add('vp-call-view');
    view.innerHTML = `
      <div class="vp-call-screen${isVideo ? ' is-video' : ''}">
        ${isVideo ? `
          <div class="vp-vid-stage">
            <video id="vpLocalVideo" class="vp-vid-local" autoplay muted playsinline></video>
            <div class="vp-vid-center">
              ${VP.avatarHtml(role || { name }, 'lg')}
              <div class="vp-vid-name">${VP.esc(name)}</div>
              <div class="vp-vid-sub">视频通话 · 画面仅本地预览</div>
            </div>
            <div class="vp-vid-priv"><b>隐私：</b>画面仅本地预览，默认不上传</div>
            <button class="vp-vid-snap" id="vpSnapBtn" type="button">发送当前画面</button>
          </div>` : ''}
        <div class="vp-call-hd">
          <div class="vp-call-top"><button type="button" class="vp-call-min" id="vpCallMin" aria-label="最小化">⌄</button><span>${isVideo ? '视频通话' : '语音通话'} · ${cur.space === 'alt' ? '分身' : '主机'}</span></div>
          ${isVideo ? '' : `<div class="vp-call-av">${VP.esc(String(name).slice(0, 1) || 'C')}</div>`}
          <div class="vp-call-name">${VP.esc(name)}</div>
          <div class="vp-call-timer" id="vpCallTimer">00:00</div>
        </div>
        <div class="vp-call-sub" id="vpCallSub"><span class="vp-call-hint">按住下方「说话」，说完后 TA 会回应</span></div>
        <div class="vp-call-ops">
          <button type="button" class="vp-cop" id="vpMuteBtn"><i>${iconMic}</i><span>静音</span></button>
          <button type="button" class="vp-cop" id="vpSpeakerBtn"><i>${iconPhone}</i><span>扬声器</span></button>
          <button type="button" class="vp-cop hang" id="vpHangBtn"><i>✕</i><span>挂断</span></button>
        </div>
        <div class="vp-call-talk">
          <button type="button" class="vp-call-say" id="vpCallSay" aria-label="按住说话">${iconMic}<span>按住说话</span></button>
          <div class="vp-call-tip"><b id="vpCallState">半双工 · 一轮一次</b><span id="vpCallStatus">不会抢话，说完后自动回应</span></div>
          <div class="vp-call-wave" id="vpCallWave"><i></i><i></i><i></i><i></i><i></i></div>
        </div>
      </div>`;

    /* 本地视频预览：只挂流，不上传任何画面 */
    if (isVideo) {
      const vid = view.querySelector('#vpLocalVideo');
      try { if (vid && cur.stream) vid.srcObject = cur.stream; } catch (e) { /* 忽略 */ }
      const snap = view.querySelector('#vpSnapBtn');
      if (snap) {
        snap.onclick = () => {
          VP.confirm('发送当前画面', '仅把这一帧截图存入本机相册作为本次通话记录，不会自动上传给模型。确定？', async () => {
            try {
              const cvs = document.createElement('canvas');
              cvs.width = vid.videoWidth || 480; cvs.height = vid.videoHeight || 640;
              cvs.getContext('2d').drawImage(vid, 0, 0, cvs.width, cvs.height);
              const ref = await VP.media.save(cvs.toDataURL('image/jpeg', 0.8));
              if (ref) {
                await VP.db.put('albumImages', {
                  id: VP.uuid(), image: ref, aiRoleId: cur.roleId,
                  caption: `与${name}的通话画面`, createdAt: VP.now()
                });
                VP.toast('当前画面已存入相册');
              } else VP.toast('截图失败', true);
            } catch (e) { VP.toast('截图失败：' + e.message, true); }
          });
        };
      }
    }

    const t0 = Date.now();
    const timer = VP.viewLife && VP.viewLife.interval
      ? VP.viewLife.interval(view, () => {
        const s = Math.floor((Date.now() - t0) / 1000);
        const el = view.querySelector('#vpCallTimer');
        if (el) el.textContent = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
      }, 1000)
      : setInterval(() => {
        const s = Math.floor((Date.now() - t0) / 1000);
        const el = view.querySelector('#vpCallTimer');
        if (el) el.textContent = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
      }, 1000);

    const hangup = async () => {
      if (!VP.viewLife || !VP.viewLife.interval) clearInterval(timer);
      const row = await VP.voice.endCall();
      VP.toast(row ? `通话结束 · ${row.durationSec}秒 · ${row.turns} 轮` : '通话已结束');
      VP.back();
    };
    view.querySelector('#vpHangBtn').onclick = hangup;
    view.querySelector('#vpCallMin').onclick = hangup;
    if (!VP.viewLife || !VP.viewLife.interval) {
      if (VP.viewLife && VP.viewLife.cleanup) VP.viewLife.cleanup(view, () => clearInterval(timer));
    }
    if (VP.viewLife && VP.viewLife.cleanup) {
      VP.viewLife.cleanup(view, () => {
        if (VP.voice.currentCall() && VP.voice.currentCall().callId === cur.callId) VP.voice.endCall();
      });
    }

    view.querySelector('#vpMuteBtn').onclick = (e) => {
      const on = e.currentTarget.classList.toggle('on');
      (cur.stream || []).getAudioTracks && cur.stream.getAudioTracks().forEach(t => { t.enabled = !on; });
      VP.toast(on ? '已静音本机麦克风' : '已取消静音');
    };
    const spkBtn = view.querySelector('#vpSpeakerBtn');
    spkBtn.onclick = async () => {
      const perm = await VP.voicePerm.get();
      await VP.voicePerm.set({ speaker: !perm.speaker });
      const now = await VP.voicePerm.get();
      spkBtn.classList.toggle('on', now.speaker);
      VP.toast(now.speaker ? '已开启角色语音播报' : '已静音：仅显示文字字幕');
    };

    /* 按住说话 → callTurn 半双工一轮 */
    const sayBtn = view.querySelector('#vpCallSay');
    const sub = view.querySelector('#vpCallSub');
    const stateEl = view.querySelector('#vpCallState');
    const statusEl = view.querySelector('#vpCallStatus');
    const wave = view.querySelector('#vpCallWave');
    let busy = false;
    const addLine = (who, text, tone) => {
      const d = VP.h('vp-call-line');
      d.innerHTML = `<b>${VP.esc(who)}</b>${tone ? `<span class="vp-call-tone">${VP.esc(tone)}</span>` : ''}<div>${VP.esc(String(text || '').slice(0, 400))}</div>`;
      sub.appendChild(d);
      sub.scrollTop = sub.scrollHeight;
    };
    let press = null;
    sayBtn.onpointerdown = (e) => {
      if (e.button != null && e.button !== 0) return;
      if (busy) { VP.toast('等 TA 说完再开口'); return; }
      e.preventDefault();
      press = { startY: e.clientY, cancel: false };
      stateEl.textContent = '正在听…'; statusEl.textContent = '松手发送 · 上滑取消';
      wave.classList.add('speaking');
    };
    document.addEventListener('pointermove', (e) => {
      if (!press) return;
      press.cancel = e.clientY < press.startY - 60;
      statusEl.textContent = press.cancel ? '松开即取消' : '松手发送 · 上滑取消';
    });
    document.addEventListener('pointerup', async () => {
      if (!press) return;
      const canceled = press.cancel;
      press = null;
      wave.classList.remove('speaking');
      if (canceled) { stateEl.textContent = '半双工 · 一轮一次'; statusEl.textContent = '已取消，未发送'; return; }
      busy = true;
      stateEl.textContent = 'TA 正在回应…'; statusEl.textContent = '语音播报中，稍等片刻';
      try {
        const res = await VP.voice.callTurn();
        if (!res || !res.ok) {
          stateEl.textContent = '半双工 · 一轮一次';
          statusEl.textContent = (res && res.reason) || '没能听清，请再说一次';
          VP.toast((res && res.reason) || '通话本轮未成功', true);
        } else {
          const u = res.userMsg || {};
          const a = res.aiMsg || {};
          addLine('我', VP.msgModel ? VP.msgModel.effectiveContent(u) : u.content, u.voice && u.voice.tone && u.voice.tone.label);
          addLine(name, VP.msgModel ? VP.msgModel.effectiveContent(a) : a.content, '');
          stateEl.textContent = '半双工 · 一轮一次'; statusEl.textContent = '轮到你说话了';
        }
      } catch (err) {
        stateEl.textContent = '半双工 · 一轮一次'; statusEl.textContent = '本轮失败，可重试';
        VP.toast('通话本轮失败：' + (err.message || err), true);
      } finally { busy = false; }
    });
    return view;
  }
  VP.registerView('call', renderCall);
})();
