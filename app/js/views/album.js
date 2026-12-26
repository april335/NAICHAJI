/* ===== album.js · 相册 APP =====
   阶段3：
     1. 统一收录 朋友圈配图 + 线上聊天生图（sceneType:'online'）+ 线下邂逅生图（'offline'）；
     2. 视图切换：全部 / 按角色分类；
     3. 角标区分图片来源，点图片看大图；
     4. 旧记录（只有 aiRoleId、无 sceneType）由 VP.store.listAlbum 读取时补齐并写回，
        不改表结构、不删旧数据。 */
(() => {

  const MODE_ALL = 'all';
  const MODE_ROLE = 'role';
  let mode = MODE_ALL;

  /* 图片看大图：全屏黑底，点任意位置关闭，Esc 也能关（与聊天页一致） */
  function openImageViewer(src) {
    if (!src) return;
    const mask = document.createElement('div');
    mask.className = 'img-viewer';
    const img = document.createElement('img');
    img.src = src;
    img.alt = '图片';
    mask.appendChild(img);
    let closed = false;
    const onKey = (e) => { if (e && (e.key === 'Escape' || e.keyCode === 27)) close(); };
    const close = () => {
      if (closed) return;
      closed = true;
      document.removeEventListener('keydown', onKey, true);
      try { if (mask.parentNode) mask.parentNode.removeChild(mask); } catch (e) { /* 忽略 */ }
    };
    mask.addEventListener('click', close);
    document.addEventListener('keydown', onKey, true);
    document.body.appendChild(mask);
  }

  function cellHtml(a, name) {
    const offline = a.sceneType === 'offline';
    const badge = `<span class="ab-badge${offline ? ' offline' : ''}">${offline ? '线下' : '线上'}</span>`;
    if (a.imageBase64) {
      return `
        <div class="ab-cell" data-img="${VP.esc(a.id)}">
          <img src="${a.imageBase64}" alt="" loading="lazy">
          <div class="ab-meta">
            <b>${badge}${VP.esc(name)}</b>
            <i>${VP.esc(a.caption || (offline ? '线下邂逅照片' : '聊天生图'))} · ${VP.fmtTime(a.createdAt)}</i>
          </div>
        </div>`;
    }
    return `
      <div class="ab-cell" data-img="">
        <div class="ab-ph">场景文字占位：${VP.esc(a.caption || '—')}</div>
        <div class="ab-meta">
          <b>${badge}${VP.esc(name)}</b>
          <i>${VP.fmtTime(a.createdAt)}</i>
        </div>
      </div>`;
  }

  async function renderAlbum() {
    const [images, roles] = await Promise.all([VP.store.listAlbum(), VP.store.listRoles()]);
    const nameOf = id => {
      const r = roles.find(x => x.id === id);
      return r ? VP.store.displayName(r) : '未知角色';
    };
    const byId = {};
    images.forEach(a => { byId[a.id] = a; });

    const view = VP.h('view');
    view.innerHTML = `
      <div class="nav"><button class="back" data-back>←</button><div class="title">相册 · ${images.length} 项</div></div>
      <div class="body">
        <div class="ab-seg" id="abSeg">
          <button type="button" data-mode="${MODE_ALL}" class="${mode === MODE_ALL ? 'on' : ''}">全部</button>
          <button type="button" data-mode="${MODE_ROLE}" class="${mode === MODE_ROLE ? 'on' : ''}">按角色分类</button>
        </div>
        <div id="albumBox"></div>
        <div class="note">统一收录朋友圈配图、线上聊天生图与线下邂逅生图；角标「线上 / 线下」区分来源。</div>
      </div>`;

    const box = view.querySelector('#albumBox');

    function draw() {
      if (!images.length) {
        box.innerHTML = VP.empty({ icon: '🖼️', title: '相册还是空的', sub: '朋友圈配图、线上聊天生图或线下邂逅生图会自动归档', cta: '去朋友圈发一条', id: 'abGoMoments' });
        return;
      }
      if (mode === MODE_ALL) {
        box.innerHTML = `<div class="ab-grid">${images.map(a => cellHtml(a, nameOf(a.roleId || a.aiRoleId))).join('')}</div>`;
      } else {
        /* 按角色分组：按该角色最近一张图的时间倒序，组内仍按时间倒序 */
        const order = [];
        const groups = {};
        images.forEach(a => {
          const rid = a.roleId || a.aiRoleId || '';
          if (!groups[rid]) { groups[rid] = []; order.push(rid); }
          groups[rid].push(a);
        });
        box.innerHTML = order.map(rid => `
          <div class="ab-group-head">${VP.esc(nameOf(rid))}<span>${groups[rid].length} 张</span></div>
          <div class="ab-grid">${groups[rid].map(a => cellHtml(a, nameOf(rid))).join('')}</div>`).join('');
      }
      box.querySelectorAll('.ab-cell').forEach(cell => {
        const id = cell.dataset.img;
        if (!id) return;
        cell.onclick = () => {
          const a = byId[id];
          if (a && a.imageBase64) openImageViewer(a.imageBase64);
        };
      });
    }

    view.querySelectorAll('#abSeg button').forEach(btn => {
      btn.onclick = () => {
        mode = btn.dataset.mode === MODE_ROLE ? MODE_ROLE : MODE_ALL;
        view.querySelectorAll('#abSeg button').forEach(b => b.classList.toggle('on', b === btn));
        draw();
      };
    });
    box.addEventListener('click', (e) => { if (e.target.closest('#abGoMoments')) VP.go('moments'); });
    view.querySelector('[data-back]').onclick = () => VP.back();
    draw();
    return view;
  }
  VP.registerView('album', renderAlbum);
})();
