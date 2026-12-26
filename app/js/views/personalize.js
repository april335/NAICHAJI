/* ===== personalize.js · 个性化设置 + 自定义 CSS 编辑器 ===== */
(() => {

  /* 应用清单来自 VP.appRegistry（唯一来源），这里只取 key + 中文名 */
  const APP_KEYS = VP.appRegistry.APPS.map(a => ({ k: a.k, n: a.n }));
  const WALLPAPERS = [
    { label: '浅色渐变（默认）', value: 'radial-gradient(130% 80% at 82% -14%, #dbe7f3 0%, transparent 56%), radial-gradient(120% 90% at 6% 112%, #d9efe4 0%, transparent 52%), linear-gradient(178deg,#f7f9fb 0%,#eef2f6 55%,#e8edf2 100%)' },
    { label: '晨雾蓝', value: 'radial-gradient(120% 80% at 30% 0%, #d3e5f4 0%, #e8eff6 55%, #dde8f2 100%)' },
    { label: '薄荷绿', value: 'radial-gradient(120% 80% at 30% 0%, #d5efe2 0%, #e6f4ec 55%, #dcefe6 100%)' },
    { label: '奶油杏', value: 'radial-gradient(120% 80% at 25% 0%, #f7e8d8 0%, #f5efe6 55%, #efe6da 100%)' },
    { label: '浅雾紫', value: 'radial-gradient(120% 80% at 25% 0%, #e6e2f2 0%, #f0eef6 55%, #e8e4f0 100%)' }
  ];

  /* ============ 可复用的个性化操作 ============
     美化 App 的「个性化」分区和个性化设置页共用这几个函数：
     参数传当前 settings.desktopConfig，改完直接落库并 VP.rerender() 刷新当前页。
     这样两处入口不会各写一份逻辑（之前的 bug 多来自两套代码跑偏）。 */
  function openWallpaper(cfg) {
    VP.pick({
      title: '桌面壁纸',
      options: WALLPAPERS.map(w => ({ value: w.value, label: w.label })),
      value: cfg.wallpaper.type === 'gradient' ? cfg.wallpaper.value : '',
      onPick: async (v) => {
        cfg.wallpaper = { type: 'gradient', value: v };
        await VP.store.saveSettings({ desktopConfig: cfg });
        VP.toast('壁纸已更换');
        VP.rerender();
      }
    });
    /* 追加「上传本地图片」入口（VP.pick 只支持文本选项） */
    const dlg = document.querySelector('#dialogGeneric .c');
    if (dlg) {
      const up = document.createElement('button');
      up.className = 'btn sm';
      up.style.cssText = 'display:block;margin:8px 0 4px';
      up.textContent = '上传本地图片做壁纸';
      up.onclick = () => {
        VP.pickImageFile((f, dataUrl) => {
          VP.shrinkImage(dataUrl, 800, async (shrunk) => {
            cfg.wallpaper = { type: 'image', value: shrunk };
            await VP.store.saveSettings({ desktopConfig: cfg });
            document.getElementById('maskGeneric').classList.remove('show');
            VP.toast('壁纸已更换为自定义图片');
            VP.rerender();
          });
        });
      };
      dlg.appendChild(up);
    }
  }

  function openIcons(cfg) {
    const html = APP_KEYS.map(a => {
      const custom = (cfg.icons || {})[a.k] || {};
      return `<div class="sel" style="display:flex;align-items:center;gap:8px">
        <span style="width:44px">${VP.esc(a.n)}</span>
        <input class="inp" data-label="${a.k}" value="${VP.esc(custom.label || a.n)}" placeholder="显示名称" style="flex:1">
        <input class="inp" data-emoji="${a.k}" value="${VP.esc(custom.emoji || '')}" placeholder="emoji" style="width:64px;text-align:center">
      </div>`;
    }).join('');
    VP.alert({
      title: '图标与名称',
      html: html + '<p style="margin:8px 0 0;font-size:11.5px;color:#8a929b">名称留空恢复默认；emoji 填一个表情符号可替换图标（如 🌳 💬 🤖）。</p>',
      okText: '保存',
      onOk: async () => {
        const icons = { ...(cfg.icons || {}) };
        APP_KEYS.forEach(a => {
          const label = document.querySelector(`[data-label="${a.k}"]`).value.trim();
          const emoji = document.querySelector(`[data-emoji="${a.k}"]`).value.trim();
          icons[a.k] = { label: label || a.n, emoji: emoji.slice(0, 2) };
        });
        cfg.icons = icons;
        await VP.store.saveSettings({ desktopConfig: cfg });
        VP.toast('图标设置已保存');
        VP.rerender();
      }
    });
  }

  function openLayout(cfg) {
    VP.pick({
      title: '桌面布局',
      value: String(cfg.cols),
      /* 列表末尾顺带提供「恢复默认排序」：不新增页面，也免得用户非要去桌面上长按 */
      options: [4, 5, 6].map(c => ({ value: String(c), label: c + ' 列' }))
        .concat([{ value: '__reset_order', label: '恢复默认桌面排序' }]),
      onPick: async (v) => {
        if (v === '__reset_order') {
          VP.confirmDanger('恢复默认排序', '桌面图标与时钟将回到初始位置（时钟在顶部）；图标名称、emoji 与壁纸不受影响。', async () => {
            if (VP.desktopDrag && VP.desktopDrag.resetIconOrder) {
              await VP.desktopDrag.resetIconOrder();
            } else {
              const s = await VP.store.getSettings();
              await VP.store.saveSettings({ desktopConfig: { ...s.desktopConfig, iconOrder: VP.store.DEFAULT_ICON_ORDER.slice() } });
              VP.toast('已恢复默认排序');
            }
            VP.rerender();
          });
          return;
        }
        cfg.cols = Number(v);
        await VP.store.saveSettings({ desktopConfig: cfg });
        VP.toast('桌面布局已更新');
        VP.rerender();
      }
    });
  }

  function openSkins() { VP.go('css'); }

  /* 对外只暴露这几个动作 + 当前状态描述，供美化 App 直接调用 */
  VP.personalizeUI = { openWallpaper, openIcons, openLayout, openSkins, APP_KEYS, WALLPAPER_COUNT: WALLPAPERS.length };

  /* ============ 个性化设置主页 ============ */
  async function renderPersonalize() {
    const settings = await VP.store.getSettings();
    const cfg = settings.desktopConfig;
    const skins = await VP.store.listSkins();
    const activeSkin = skins.find(s => s.isActive);
    const clockOn = !settings.clockConfig || settings.clockConfig.widgetEnable !== false;

    const view = VP.h('view');
    view.innerHTML = `
      <div class="nav"><button class="back" data-back>←</button><div class="title">个性化设置</div></div>
      <div class="body">
        <div class="list">
          <div class="row" id="rowWall"><div class="grow"><div class="t">桌面壁纸</div><div class="s">${cfg.wallpaper.type === 'image' ? '当前：自定义图片' : '当前：预设渐变'}</div></div><span style="color:#c3c9cf">›</span></div>
          <div class="row" id="rowIcons"><div class="grow"><div class="t">图标与名称</div><div class="s">${APP_KEYS.length} 个应用可自定义</div></div><span style="color:#c3c9cf">›</span></div>
          <div class="row" id="rowLayout"><div class="grow"><div class="t">桌面布局</div><div class="s">${cfg.cols} 列</div></div><span style="color:#c3c9cf">›</span></div>
          <div class="row" id="rowClock"><div class="grow"><div class="t">桌面时钟</div><div class="s">${clockOn ? '已显示 · ' + (VP.clock.SIZE_NAMES[settings.clockConfig.widgetSize] || '中号') : '已隐藏'}</div></div><span style="color:#c3c9cf">›</span></div>
          <div class="row" id="rowCss"><div class="grow"><div class="t">自定义 CSS</div><div class="s">${skins.length} 套皮肤 · ${activeSkin ? '「' + VP.esc(activeSkin.skinName) + '」启用中' : '未启用'}</div></div><span style="color:#c3c9cf">›</span></div>
        </div>
        <div class="note">可视化项面向普通用户，上传即生效。自定义 CSS 走独立编辑器，校验与预览通过后才应用，选择器自动加作用域前缀，不污染外层网页。</div>
      </div>`;

    view.querySelector('[data-back]').onclick = () => VP.back();

    view.querySelector('#rowWall').onclick = () => openWallpaper(cfg);
    view.querySelector('#rowIcons').onclick = () => openIcons(cfg);
    view.querySelector('#rowLayout').onclick = () => openLayout(cfg);
    view.querySelector('#rowClock').onclick = () => VP.go('clockStyle');
    view.querySelector('#rowCss').onclick = () => openSkins();
    return view;
  }
  VP.registerView('personalize', renderPersonalize);

  /* ============ CSS 编辑器 ============ */
  async function renderCss() {
    const skins = await VP.store.listSkins();
    const active = skins.find(s => s.isActive);
    let currentId = active ? active.id : (skins[0] ? skins[0].id : '');

    const view = VP.h('view');
    view.innerHTML = `
      <div class="nav"><button class="back" data-back>←</button><div class="title">自定义 CSS</div><button class="act" id="saveBtn">保存</button></div>
      <div class="body">
        <div class="card">
          <div class="kv"><div class="k">皮肤</div><div class="v">
            <select class="inp" id="skinSel">
              ${skins.map(s => `<option value="${s.id}" ${s.id === currentId ? 'selected' : ''}>${VP.esc(s.skinName)}${s.isActive ? '（启用中）' : ''}</option>`).join('')}
            </select>
            <div style="display:flex;gap:8px;margin-top:8px">
              <button class="btn sm" id="newSkin">新建皮肤</button>
              <button class="btn sm danger" id="delSkin">删除皮肤</button>
              <button class="btn sm" id="actSkin">启用此皮肤</button>
            </div>
          </div></div>
          <div class="kv"><div class="k">作用域</div><div class="v">选择器自动加作用域前缀（.vp-scope），仅作用于虚拟手机内部，不污染外层页面</div></div>
        </div>
        <div class="code">
          <div class="bar"><span>skin.css</span><span style="margin-left:auto" id="syntaxInfo"></span></div>
          <textarea id="cssInp" spellcheck="false" placeholder="/* 例：修改气泡颜色 */&#10;.bubble{background:#dcefff}&#10;.mline.me .bubble{background:#ffd9a0}"></textarea>
        </div>
        <div class="previewbox">
          <div class="cap"><span>隔离预览画布</span><span>不影响正式界面</span></div>
          <div class="demo">
            <div id="vp-preview-scope" style="background:#f5f6f7;border-radius:8px;padding:10px;font-size:12.5px;color:#333">
              <div style="display:flex;gap:8px;align-items:center;margin-bottom:8px">
                <span style="width:26px;height:26px;border-radius:6px;background:#4f9cf9;display:inline-block"></span>
                <span style="font-weight:600">预览区</span>
              </div>
              <div class="bubble" style="display:inline-block">对方气泡</div>
              <div class="mline me" style="margin:6px 0"><div class="bubble">我的气泡</div></div>
              <div class="row" style="border:0;padding:6px 0"><div class="avatar sm" style="background:#5c7c8a">A</div><div class="grow"><div class="t" style="font-size:13px">列表行</div></div></div>
            </div>
          </div>
        </div>
        <div class="btns">
          <button class="btn primary" id="applyBtn">校验并应用</button>
          <button class="btn" id="previewBtn">预览测试</button>
          <button class="btn" id="impBtn">导入</button>
          <button class="btn" id="expBtn">导出</button>
          <button class="btn danger" id="resetBtn">恢复默认</button>
        </div>
        <div class="note">应用流程：实时语法检测 → 隔离预览 → 确认应用。应用失败自动回退到上一份正常样式。恢复默认只取消启用，皮肤仍保留在库中。</div>
      </div>`;

    const ta = view.querySelector('#cssInp');
    const info = view.querySelector('#syntaxInfo');

    function drawSkin() {
      const s = skins.find(x => x.id === currentId);
      ta.value = s ? s.cssCode : '';
      checkSyntax();
    }
    function checkSyntax() {
      const errors = VP.flow.validateCss(ta.value);
      if (!ta.value.trim()) {
        info.textContent = '';
        info.style.color = '';
        return true;
      }
      if (errors.length) {
        info.textContent = errors[0];
        info.style.color = '#b3261e';
        return false;
      }
      info.textContent = '语法检测通过';
      info.style.color = '#0d8a49';
      return true;
    }
    ta.oninput = checkSyntax;

    view.querySelector('#skinSel').onchange = (e) => {
      currentId = e.target.value;
      drawSkin();
    };
    view.querySelector('[data-back]').onclick = () => VP.back();

    view.querySelector('#newSkin').onclick = () => {
      VP.alert({
        title: '新建皮肤',
        html: '<input class="inp" id="skinName" placeholder="皮肤名称，例如：夜蓝">',
        okText: '创建',
        onOk: async () => {
          const name = (document.getElementById('skinName').value || '').trim() || '新皮肤';
          const s = await VP.store.saveSkin({ id: VP.uuid(), skinName: name, cssCode: '', isActive: false, createdAt: 0 });
          VP.toast(`已创建皮肤「${name}」`);
          VP.rerender();
        }
      });
    };
    view.querySelector('#delSkin').onclick = () => {
      if (!currentId) return;
      const s = skins.find(x => x.id === currentId);
      if (!s) return;
      VP.confirmDanger('删除皮肤', `删除皮肤「${VP.esc(s.skinName)}」？${s.isActive ? '它当前正在启用，删除后将恢复默认界面。' : ''}`, async () => {
        await VP.db.del('cssSkins', s.id);
        if (s.isActive) VP.flow.clearSkin();
        VP.toast('皮肤已删除');
        VP.rerender();
      });
    };
    view.querySelector('#actSkin').onclick = async () => {
      if (!currentId) return;
      if (!checkSyntax()) { VP.toast('校验未通过：' + info.textContent + '，未应用', true); return; }
      const ok = VP.flow.applySkinCss(ta.value);
      if (!ok) { VP.toast('应用失败，已自动回退上一份正常样式', true); return; }
      await VP.store.saveSkin({ ...(skins.find(x => x.id === currentId) || {}), cssCode: ta.value, id: currentId });
      await VP.store.activateSkin(currentId);
      /* 皮肤库与美化 App 的自定义 CSS 只能有一份生效：启用这套皮肤即关掉美化页里的那开关 */
      await VP.store.saveBeauty({ customCss: { enabled: false } });
      VP.toast('皮肤已启用');
      VP.rerender();
    };

    view.querySelector('#applyBtn').onclick = async () => {
      if (!currentId) { VP.toast('请先新建一个皮肤', true); return; }
      if (!checkSyntax()) { VP.toast('校验未通过：' + info.textContent + '，未应用', true); return; }
      const ok = VP.flow.applySkinCss(ta.value);
      if (!ok) { VP.toast('应用失败，已自动回退上一份正常样式', true); return; }
      await VP.store.saveSkin({ ...(skins.find(x => x.id === currentId) || { id: currentId, skinName: '未命名', createdAt: 0 }), cssCode: ta.value });
      await VP.store.activateSkin(currentId);
      await VP.store.saveBeauty({ customCss: { enabled: false } });
      VP.toast('校验通过，皮肤已保存并应用');
      VP.rerender();
    };

    view.querySelector('#previewBtn').onclick = () => {
      // 隔离预览：前缀改写到 #vp-preview-scope，只影响预览画布
      const box = view.querySelector('#vp-preview-scope');
      let st = document.getElementById('vp-preview-style');
      if (!st) { st = document.createElement('style'); st.id = 'vp-preview-style'; document.head.appendChild(st); }
      st.textContent = VP.flow.prefixCss(ta.value, '#vp-preview-scope');
      VP.toast('已载入预览（仅预览画布，正式界面未改变）');
    };

    view.querySelector('#impBtn').onclick = () => {
      VP.pickTextFile('.css,.txt', (f, text) => {
        ta.value = text;
        checkSyntax();
        VP.toast(`已导入 ${f.name}`);
      });
    };
    view.querySelector('#expBtn').onclick = () => {
      const s = skins.find(x => x.id === currentId);
      VP.download((s ? s.skinName : 'skin') + '.css', ta.value, 'text/css;charset=utf-8');
      VP.toast('已导出 css 文件');
    };
    view.querySelector('#resetBtn').onclick = () => {
      VP.flow.clearSkin();
      VP.store.activateSkin(null).then(async () => {
        await VP.store.saveBeauty({ customCss: { enabled: false } });
        VP.toast('已恢复默认界面，自定义皮肤保留在库中');
        VP.rerender();
      });
    };

    drawSkin();
    return view;
  }
  VP.registerView('css', renderCss);
})();
