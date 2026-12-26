/* 对话通讯 - 我的 → 设置（纯静态 UI）
   说明：
   1. 与桌面设置页（views/settings.js）完全独立，路由、组件、状态互不共用；
   2. 本次只做 UI：开关与数值均为页面内静态默认值，不读写任何存储，
      不实现定时器、API 调用与通知推送；
   3. 刷新页面后全部回到默认值。 */
(function () {
  'use strict';

  const ICO = {
    notify: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 16.5V11a6 6 0 1 1 12 0v5.5l1.4 1.6H4.6L6 16.5z"/><path d="M10 19.6a2.1 2.1 0 0 0 4 0"/></svg>`,
    ai: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.5l1.7 4.4 4.4 1.7-4.4 1.7L12 15.7l-1.7-4.4L5.9 9.6l4.4-1.7L12 3.5z"/><path d="M17.8 15.2l.9 2.1 2.1.9-2.1.9-.9 2.1-.9-2.1-2.1-.9 2.1-.9.9-2.1z"/></svg>`,
    theme: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 3.4v2M12 18.6v2M3.4 12h2M18.6 12h2M6.2 6.2l1.4 1.4M16.4 16.4l1.4 1.4M17.8 6.2l-1.4 1.4M7.6 16.4l-1.4 1.4"/></svg>`,
    font: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 19l5.2-13h1.6L17 19"/><path d="M7.3 14.6h7.4"/></svg>`,
    lang: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.6"/><path d="M3.6 12h16.8"/><path d="M12 3.4c2.3 2.4 3.5 5.4 3.5 8.6s-1.2 6.2-3.5 8.6c-2.3-2.4-3.5-5.4-3.5-8.6s1.2-6.2 3.5-8.6z"/></svg>`,
    data: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="12" cy="6.4" rx="7" ry="2.8"/><path d="M5 6.4v11.2c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8V6.4"/><path d="M5 12c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8"/></svg>`,
    info: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="12" cy="12" r="8.6"/><path d="M12 10.6v5.4"/><circle cx="12" cy="7.9" r=".9" fill="currentColor" stroke="none"/></svg>`,
    mute: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 16.5V11a6 6 0 1 1 12 0v5.5l1.4 1.6H4.6L6 16.5z"/><path d="M4 4l16 16"/></svg>`,
    sound: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.5h3.4L12 5.6v12.8L7.4 14.5H4z"/><path d="M15.6 9a4.4 4.4 0 0 1 0 6"/></svg>`,
    shield: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.6l7 2.7v5.3c0 4-2.9 7.4-7 8.8-4.1-1.4-7-4.8-7-8.8V6.3l7-2.7z"/><path d="M9.2 12l2 2 3.6-3.8"/></svg>`,
    clock: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="12" cy="12" r="8.6"/><path d="M12 7.6V12l3 1.8"/></svg>`,
    count: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h10"/></svg>`,
    interval: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="12" cy="12" r="8.6"/><path d="M12 8v4.4l3 1.8"/></svg>`,
    moments: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.6"/><circle cx="12" cy="12" r="3.1"/><path d="M12 3.4v5.5M12 15.1v5.5M3.4 12h5.5M15.1 12h5.5"/></svg>`,
    user: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8.4" r="3.6"/><path d="M4.9 19.6c.6-3.4 3.6-5.4 7.1-5.4s6.5 2 7.1 5.4"/></svg>`
  };

  /* 状态统一由对话通讯独立 store 提供（js/commstore.js，localStorage: comm_settings_v1） */
  const S = VP.commSettings;

  const NAV = (title) =>
    `<div class="nav"><button class="back" data-back>←</button><div class="title">${title}</div></div>`;

  const ROW = (o) => `
    <div class="vrow cs-row" ${o.id ? `id="${o.id}"` : ''} ${o.click ? 'style="cursor:pointer"' : ''}>
      ${o.icon ? `<span class="mine-ico">${o.icon}</span>` : '<span class="cs-ico-gap"></span>'}
      <span class="mine-label">${o.label}${o.sub ? `<em class="cs-sub">${o.sub}</em>` : ''}</span>
      ${o.switch !== undefined ? `<button class="switch ${o.switch ? 'on' : ''}"></button>` : ''}
      ${o.value ? `<span class="mine-value">${o.value}</span>` : ''}
      ${o.arrow ? '<span class="mine-arrow">›</span>' : ''}
    </div>`;

  function bindRows(view) {
    view.querySelectorAll('.cs-row .switch').forEach((sw) => {
      sw.onclick = (e) => {
        e.stopPropagation();
        sw.classList.toggle('on');
        const k = sw.closest('.cs-row').dataset.k;
        if (k) S.set(k, sw.classList.contains('on'));
        /* 主动消息开关：切换后给轻提示（开 →「已设置」，关 →「已关闭」） */
        if (k === 'aiEnabled') VP.toast(sw.classList.contains('on') ? '已设置' : '已关闭');
        /* 消息通知页开关：开 →「已打开」，关 →「已关闭」 */
        if (k === 'notifyEnabled' || k === 'soundEnabled') VP.toast(sw.classList.contains('on') ? '已打开' : '已关闭');
      };
    });
  }

  /* ============ 设置（对话通讯 - 我的 → 设置） ============ */
  async function renderChatSettings() {
    /* 朋友圈定时参数复用原有 settings store，不新建状态 */
    const store = await VP.store.getSettings();
    const roles = await VP.store.listRoles();
    const autoCount = roles.filter(r => r.momentAutoPublish).length;
    const view = VP.h('view');
    view.innerHTML = `
      ${NAV('设置')}
      <div class="body">
        <div class="sec-head">消息</div>
        <div class="vcard">
          ${ROW({ icon: ICO.notify, label: '消息通知', value: S.get('notifyEnabled') ? '已开启' : '未开启', arrow: true, id: 'rowNotify', click: true })}
          ${ROW({ icon: ICO.ai, label: 'AI 主动消息', value: S.get('aiEnabled') ? '已开启' : '已关闭', arrow: true, id: 'rowAi', click: true })}
        </div>
        <div class="sec-head">通用</div>
        <div class="vcard">
          ${ROW({ icon: ICO.theme, label: '外观', value: '浅色', arrow: true, id: 'rowTheme', click: true })}
          ${ROW({ icon: ICO.font, label: '字体大小', value: '标准', arrow: true, id: 'rowFont', click: true })}
          ${ROW({ icon: ICO.lang, label: '语言', value: '简体中文', arrow: true, id: 'rowLang', click: true })}
        </div>
        <div class="sec-head">数据</div>
        <div class="vcard">
          ${ROW({ icon: ICO.data, label: '数据与存储', arrow: true, id: 'rowData', click: true })}
        </div>
        <div class="sec-head">朋友圈</div>
        <div class="vcard">
          <div class="vrow cs-row" id="rowMomentTimer">
            <span class="mine-ico">${ICO.moments}</span>
            <span class="mine-label">全局定时自动发布</span>
            <span class="mine-value">${store.momentGlobalTimerEnable ? '已开启' : '已关闭'}</span>
            <button class="switch ${store.momentGlobalTimerEnable ? 'on' : ''}" id="swMomentTimer"></button>
          </div>
          ${ROW({ icon: ICO.interval, label: '定时间隔', value: `当前 ${store.momentTimerInterval} 分钟`, arrow: true, id: 'rowMomentInterval', click: true })}
          ${ROW({ icon: ICO.user, label: '按角色开关', value: `当前 ${autoCount} 个角色开启`, sub: '在各角色资料页设置', arrow: true, id: 'rowMomentRoles', click: true })}
        </div>
        <div class="sec-head">关于</div>
        <div class="vcard">
          ${ROW({ icon: ICO.info, label: '版本信息', value: 'v1.0.0' })}
        </div>
        <div class="vcard">
          <div class="vrow cs-logout" id="rowLogout">退出登录</div>
        </div>
      </div>`;

    /* ===== 朋友圈：复用原有 settings store 与原有定时器逻辑，仅迁移入口 ===== */
    view.querySelector('#swMomentTimer').onclick = async (e) => {
      const on = e.target.classList.toggle('on');
      await VP.store.saveSettings({ momentGlobalTimerEnable: on });
      view.querySelector('#rowMomentTimer .mine-value').textContent = on ? '已开启' : '已关闭';
      on ? VP.flow.startGlobalTimer() : VP.flow.stopGlobalTimer();
      VP.toast(on ? '已开启' : '已关闭');
    };
    view.querySelector('#rowMomentInterval').onclick = () => VP.pick({
      title: '定时间隔',
      value: String(store.momentTimerInterval),
      options: [10, 30, 60, 120, 360, 720].map(m => ({ value: String(m), label: m < 60 ? `每 ${m} 分钟` : `每 ${m / 60} 小时` })),
      onPick: async (v) => {
        await VP.store.saveSettings({ momentTimerInterval: Number(v) });
        if (store.momentGlobalTimerEnable) VP.flow.startGlobalTimer();
        VP.toast('定时间隔已更新');
        VP.rerender();
      }
    });
    view.querySelector('#rowMomentRoles').onclick = () => VP.go('contacts');

    view.querySelector('#rowNotify').onclick = () => VP.go('chatsettingsNotify');
    view.querySelector('#rowAi').onclick = () => VP.go('chatsettingsAi');
    view.querySelector('#rowTheme').onclick = () => VP.toast('静态展示，未接入设置');
    view.querySelector('#rowFont').onclick = () => VP.toast('静态展示，未接入设置');
    view.querySelector('#rowLang').onclick = () => VP.toast('静态展示，未接入设置');
    view.querySelector('#rowData').onclick = () => VP.toast('静态展示，未接入设置');
    view.querySelector('#rowLogout').onclick = () => VP.toast('静态展示，未接入登录逻辑');
    return view;
  }
  VP.registerView('chatsettings', renderChatSettings);

  /* ============ 消息通知 ============ */
  function renderChatNotify() {
    const view = VP.h('view');
    view.innerHTML = `
      ${NAV('消息通知')}
      <div class="body">
        <div class="sec-head">通知</div>
        <div class="vcard">
          <div class="vrow cs-row" data-k="notifyEnabled">
            <span class="mine-ico">${ICO.notify}</span>
            <span class="mine-label">新消息通知</span>
            <button class="switch ${S.get('notifyEnabled') ? 'on' : ''}"></button>
          </div>
          <div class="vrow cs-row" data-k="soundEnabled">
            <span class="mine-ico">${ICO.sound}</span>
            <span class="mine-label">声音提醒</span>
            <button class="switch ${S.get('soundEnabled') ? 'on' : ''}"></button>
          </div>
          ${ROW({ icon: ICO.shield, label: '通知权限状态', value: '未授权', arrow: true, id: 'rowPerm', click: true })}
        </div>
        <div class="sec-head">免打扰</div>
        <div class="vcard">
          ${ROW({ icon: ICO.clock, label: '免打扰时段', value: S.quietText(), arrow: true, id: 'rowQuiet', click: true })}
        </div>
        <div class="note">免打扰内仅静音，消息照常接收</div>
      </div>`;

    bindRows(view);
    view.querySelector('#rowPerm').onclick = () => VP.toast('请在浏览器设置中开启通知权限');
    view.querySelector('#rowQuiet').onclick = () => VP.pick({
      title: '免打扰时段',
      value: S.quietText(),
      options: [
        { value: '22:00 - 08:00', label: '22:00 - 08:00' },
        { value: '23:00 - 07:00', label: '23:00 - 07:00' },
        { value: '00:00 - 09:00', label: '00:00 - 09:00' },
        { value: '12:00 - 14:00', label: '12:00 - 14:00' }
      ],
      onPick: (v) => {
        const p = String(v).split(' - ');
        S.patch({ quietStart: p[0], quietEnd: p[1] });
        VP.toast('免打扰时段已更新');
        VP.rerender();
      }
    });
    return view;
  }
  VP.registerView('chatsettingsNotify', renderChatNotify);

  /* ============ AI 主动消息 ============ */
  function renderChatAi() {
    const view = VP.h('view');
    view.innerHTML = `
      ${NAV('AI 主动消息')}
      <div class="body">
        <div class="sec-head">全局</div>
        <div class="vcard">
          <div class="vrow cs-row" data-k="aiEnabled">
            <span class="mine-ico">${ICO.ai}</span>
            <span class="mine-label">主动消息</span>
            <button class="switch ${S.get('aiEnabled') ? 'on' : ''}"></button>
          </div>
          ${ROW({ icon: ICO.interval, label: '触发间隔', value: `${S.get('intervalMin')} 分钟`, arrow: true, id: 'rowInterval', click: true })}
          ${ROW({ icon: ICO.count, label: '每日上限', value: `${S.get('dailyLimit')} 条`, arrow: true, id: 'rowLimit', click: true })}
          ${ROW({ icon: ICO.mute, label: '免打扰时段', value: '跟随消息通知', id: 'rowFollowQuiet', click: true })}
        </div>
        <div class="sec-head">例外会话<span class="cs-head-count">(0)</span></div>
        <div class="vcard">
          <div class="vrow"><span class="mine-label cs-empty">暂无例外会话</span></div>
        </div>
        <div class="note">已单独配置的会话不受全局改动影响</div>
      </div>`;

    bindRows(view);
    view.querySelector('#rowInterval').onclick = () => VP.pick({
      title: '触发间隔',
      value: String(S.get('intervalMin')),
      options: [
        { value: '30', label: '30 分钟' },
        { value: '60', label: '60 分钟' },
        { value: '120', label: '120 分钟' }
      ],
      onPick: (v) => { S.set('intervalMin', Number(v)); VP.toast('触发间隔已更新'); VP.rerender(); }
    });
    view.querySelector('#rowLimit').onclick = () => VP.pick({
      title: '每日上限',
      value: String(S.get('dailyLimit')),
      options: [
        { value: '3', label: '3 条' },
        { value: '5', label: '5 条' },
        { value: '10', label: '10 条' }
      ],
      onPick: (v) => { S.set('dailyLimit', Number(v)); VP.toast('每日上限已更新'); VP.rerender(); }
    });
    view.querySelector('#rowFollowQuiet').onclick = () => VP.go('chatsettingsNotify');
    return view;
  }
  VP.registerView('chatsettingsAi', renderChatAi);
})();
