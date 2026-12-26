/* ===== worldtree.js · 世界书（书 → 条目）管理 + 注入效果预览 =====
   两级弹窗：书级只放书名 / 简介 / 书级内容 / 全局开关；
   条目级放名称 / 内容 / 挂载位置 / 深度 / 顺序 / 触发词 / 常驻。
   「优先级」「作用域」不再出现在书级（顺序是条目属性，归属在条目弹窗里）。 */
(() => {

  /* 两条导入路径的边界：
     ① 书级「从文件读取内容」= .txt / .md / .docx，只提纯文字，不解析条目；
     ② 「导入世界书库」= 仅 .json，按世界书导出格式解析整库（书 + 条目）。 */
  const BOOK_FILE_ACCEPT = '.txt,.md,.markdown,.docx';
  const LIB_FILE_ACCEPT = '.json';
  const ENTRY_FILE_ACCEPT = '.txt,.md,.markdown,.json';
  const stripExt = (name) => String(name || '').replace(/\.[^.\\/]+$/, '').trim();

  /* 读取本地文件为纯文本（仅本地解析，不上传）：
     - .docx 走项目内置 mammoth（lib/mammoth.browser.min.js）的 extractRawText，
       只取正文文字，表格结构与样式丢弃；失败时抛带 code 的错误，由调用方给固定中文提示；
     - 其它（.txt / .md / .json）按文本读。 */
  async function readLocalText(file) {
    const ext = String(file.name || '').split('.').pop().toLowerCase();
    if (ext === 'docx') return await VP.extractDocxText(file);
    if (ext === 'doc') throw new Error('不支持旧版 .doc，请另存为 .docx');
    return await file.text();
  }

  /* 从 JSON 里取出第一本书的信息（用于「读取文件」时直接填充书本字段） */
  function pickBookFromJson(obj) {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
    const first = Array.isArray(obj.books) && obj.books.length ? obj.books[0]
      : (obj.book && typeof obj.book === 'object' ? obj.book : null);
    if (first) {
      const entries = Array.isArray(first.entries) ? first.entries : [];
      return {
        title: first.title || '',
        intro: first.intro || '',
        content: first.content || entries.map(e => e && e.content).filter(Boolean).join('\n\n')
      };
    }
    if (Array.isArray(obj.rules) && obj.rules.length) {
      const r = obj.rules[0] || {};
      return { title: r.title || '', intro: r.intro || '', content: r.content != null ? r.content : (r.ruleText || '') };
    }
    if (obj.title || obj.content || obj.intro) return { title: obj.title || '', intro: obj.intro || '', content: obj.content || '' };
    return null;
  }

  /* 「从文件读取内容」：只提取文字，填进内容文本框；标题为空时用文件名补。
     .json 分支只在条目级弹窗（accept 含 json）才会用到，书级不接受 json。
     失败时只提示，不动已填的内容。 */
  function readFileInto(h, accept) {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = accept || BOOK_FILE_ACCEPT;
    inp.onchange = async () => {
      const file = inp.files && inp.files[0];
      const cleanup = () => { if (inp._cleanup) inp._cleanup(); };
      if (!file) { cleanup(); return; }
      /* 读取中：显示加载层并挡住重复点击（docx 尤其慢），结束后一定关闭 */
      VP.busy('正在读取 ' + (file.name || '文件') + VP.docxSizeHint(file) + '…');
      try {
        const fname = stripExt(file.name);
        let content = await readLocalText(file);
        if (/\.json$/i.test(file.name || '')) {
          const book = pickBookFromJson(JSON.parse(String(content)));
          if (book) {
            if (book.title) h.onTitle(book.title);
            if (book.intro) h.onIntro(book.intro);
            if (book.content) content = book.content;
          }
        }
        if (!String(content).trim()) throw new Error('没有可提取的文字，请检查文件内容');
        /* 标题：只在标题为空时用文件名补（调用方自己判断是否覆盖） */
        if (fname) h.onTitle(fname);
        h.onContent(content);
        VP.toast(`已读取 ${file.name || '文件'}（${content.length} 字，仅正文文字）`);
      } catch (e) {
        /* 解析失败不清空已有输入；docx 链路用固定中文提示，不抛原始异常 */
        const friendly = VP.docxErrorText(e);
        VP.toast(friendly || ('文件读取失败：' + ((e && e.message) || '无法解析该文件')), true);
      } finally {
        VP.busyEnd();
      }
      cleanup();
    };
    VP._mountAndClick(inp);
  }

  /* ============ 书级弹窗 ============ */
  async function openBookDialog(book) {
    const isNew = !book;
    const b = book || { title: '', intro: '', content: '', isGlobal: false, enable: true };
    VP.alert({
      title: isNew ? '新增世界书' : '编辑世界书',
      okText: isNew ? '创建' : '保存',
      html: `
        <div class="field" style="padding:4px 0 10px"><label>世界书标题（必填）</label>
          <input class="inp" id="bkTitle" maxlength="60" value="${VP.esc(b.title)}" placeholder="例如：雾港设定集"></div>
        <div class="field" style="padding:4px 0 10px"><label>简介</label>
          <input class="inp" id="bkIntro" maxlength="300" value="${VP.esc(b.intro)}" placeholder="选填，一句话说明这本书"></div>
        <div class="field" style="padding:4px 0 10px"><label>内容文本</label>
          <textarea class="inp" id="bkContent" style="min-height:104px" placeholder="这本书的整体设定，作为一段世界书内容注入">${VP.esc(b.content)}</textarea></div>
        <div class="btns" style="padding:0 0 4px"><button class="btn sm" id="bkFile">从文件读取内容</button></div>
        <p class="wt-tip" style="margin:0 0 10px">支持 txt、md、docx（旧版 .doc 不支持）。docx 仅提取正文文字，不保留表格与样式；读取结果填入上方文本框，可继续手动编辑，不解析条目结构。</p>
        <div class="field" style="padding:0"><div class="rowline"><label style="margin:0">设为全局世界书</label><button class="switch ${b.isGlobal ? 'on' : ''}" id="bkGlobal"></button></div>
          <p class="wt-tip">开启后所有 Char 默认读取这一本；单个 Char 可在编辑页取消勾选。</p></div>
        ${isNew ? '' : '<button class="btn danger sm" id="bkDel" style="margin-top:10px">删除这本世界书</button>'}`,
      onOk: async () => {
        const title = document.getElementById('bkTitle').value.trim();
        if (!title) { VP.toast('世界书标题不能为空', true); return false; }
        const data = {
          title,
          intro: document.getElementById('bkIntro').value.trim(),
          content: document.getElementById('bkContent').value,
          isGlobal: document.getElementById('bkGlobal').classList.contains('on'),
          enable: b.enable !== false
        };
        if (isNew) await VP.store.newBook(data);
        else await VP.store.saveBook({ ...book, ...data });
        VP.toast(isNew ? '世界书已创建' : '世界书已保存');
        VP.rerender();
      },
      onMount: (dlg) => {
        const okBtn = dlg.querySelector('[data-x="ok"]');
        const ti = dlg.querySelector('#bkTitle');
        /* 标题为空 → 创建 / 保存按钮置灰 */
        const sync = () => { if (okBtn) okBtn.disabled = !ti.value.trim(); };
        ti.addEventListener('input', sync);
        sync();
        dlg.querySelector('#bkGlobal').onclick = (e) => e.target.classList.toggle('on');
        dlg.querySelector('#bkFile').onclick = () => readFileInto({
          onTitle: (t) => { if (!ti.value.trim()) { ti.value = String(t).slice(0, 60); sync(); } },
          onIntro: (v) => { const el = dlg.querySelector('#bkIntro'); if (el && !el.value.trim()) el.value = v; },
          onContent: (v) => { dlg.querySelector('#bkContent').value = v; }
        });
        const del = dlg.querySelector('#bkDel');
        if (del) del.onclick = (e) => {
          e.stopPropagation();
          VP.confirmDanger('删除世界书', `删除「${VP.esc(book.title)}」及其全部条目？`, async () => {
            await VP.store.deleteBook(book.id);
            VP.toast('世界书已删除');
            const mask = document.getElementById('maskGeneric');
            if (mask) mask.classList.remove('show');
            VP.back();
          });
        };
      }
    });
  }

  /* ============ 条目级弹窗 ============ */
  async function openEntryDialog(entry, bookId) {
    const isNew = !entry;
    const e = entry || { name: '', content: '', position: 'afterRole', depth: 4, order: 50, keys: '', constant: false, enable: true };
    const posOpts = VP.store.ENTRY_POSITIONS
      .map(p => `<option value="${p.key}" ${e.position === p.key ? 'selected' : ''}>${p.label}</option>`).join('');
    VP.alert({
      title: isNew ? '新增条目' : '编辑条目',
      okText: isNew ? '创建' : '保存',
      html: `
        <div class="field" style="padding:4px 0 10px"><label>条目名称</label>
          <input class="inp" id="enName" maxlength="60" value="${VP.esc(e.name)}" placeholder="例如：雾港的雨"></div>
        <div class="field" style="padding:4px 0 10px"><label>内容文本</label>
          <textarea class="inp" id="enContent" style="min-height:96px" placeholder="命中的条目会按这个文本注入">${VP.esc(e.content)}</textarea></div>
        <div class="btns" style="padding:0 0 10px"><button class="btn sm" id="enFile">读取文件</button><span class="chip">txt</span><span class="chip">md</span><span class="chip">json</span></div>
        <p class="wt-tip" style="margin:0 0 10px">条目级读取支持 txt、md、json；docx 请到书级「从文件读取内容」，只会提取正文文字。</p>
        <div class="field" style="padding:0 0 10px"><label>挂载位置</label>
          <select class="inp" id="enPos">${posOpts}</select></div>
        <div class="field" id="enDepthField" style="padding:0 0 10px;${e.position === 'chatLog' ? '' : 'display:none'}"><label>深度（从对话末尾往前数）</label>
          <input class="inp" id="enDepth" type="number" min="0" max="99" value="${e.depth}" placeholder="4"></div>
        <div class="field" style="padding:0 0 10px"><label>顺序（数值越大越优先）</label>
          <input class="inp" id="enOrder" type="number" min="0" max="100" value="${e.order}" placeholder="50"></div>
        <div class="field" style="padding:0 0 10px"><label>触发词</label>
          <input class="inp" id="enKeys" value="${VP.esc(e.keys)}" placeholder="多个关键词用英文逗号分隔"></div>
        <div class="field" style="padding:0"><div class="rowline"><label style="margin:0">常驻</label><button class="switch ${e.constant ? 'on' : ''}" id="enConst"></button></div>
          <p class="wt-tip">开启后跳过触发词判断，直接生效。</p></div>
        ${isNew ? '' : '<button class="btn danger sm" id="enDel" style="margin-top:10px">删除这个条目</button>'}`,
      onOk: async () => {
        const content = document.getElementById('enContent').value;
        if (!content.trim()) { VP.toast('内容文本不能为空', true); return false; }
        const data = {
          name: document.getElementById('enName').value.trim(),
          content,
          position: document.getElementById('enPos').value,
          depth: document.getElementById('enDepth').value,
          order: document.getElementById('enOrder').value,
          keys: document.getElementById('enKeys').value.trim(),
          constant: document.getElementById('enConst').classList.contains('on'),
          enable: e.enable !== false
        };
        if (isNew) await VP.store.newEntry(bookId, data);
        else await VP.store.saveEntry({ ...entry, ...data });
        VP.toast(isNew ? '条目已创建' : '条目已保存');
        VP.rerender();
      },
      onMount: (dlg) => {
        const posSel = dlg.querySelector('#enPos');
        const depthField = dlg.querySelector('#enDepthField');
        posSel.onchange = () => { depthField.style.display = posSel.value === 'chatLog' ? '' : 'none'; };
        dlg.querySelector('#enConst').onclick = (ev) => ev.target.classList.toggle('on');
        dlg.querySelector('#enFile').onclick = () => readFileInto({
          onTitle: (t) => { const el = dlg.querySelector('#enName'); if (el && !el.value.trim()) el.value = String(t).slice(0, 60); },
          onIntro: () => {},
          onContent: (v) => { dlg.querySelector('#enContent').value = v; }
        }, ENTRY_FILE_ACCEPT);
        const del = dlg.querySelector('#enDel');
        if (del) del.onclick = (ev) => {
          ev.stopPropagation();
          VP.confirmDanger('删除条目', `删除条目「${VP.esc(entry.name)}」？`, async () => {
            await VP.store.deleteEntry(entry.id);
            VP.toast('条目已删除');
            const mask = document.getElementById('maskGeneric');
            if (mask) mask.classList.remove('show');
            VP.rerender();
          });
        };
      }
    });
  }

  /* ============ 批量导入（世界书库） ============
     只吃 JSON：books[] 内嵌 entries[] 的新格式、旧 rules[] 格式、单本对象都支持。
     「粘贴文本」那条路径也要求 JSON，避免与「从文件读取内容」的纯文本导入混淆。
     单个文件失败只记原因，不中断其他文件。 */
  async function importOneText(name, text) {
    const raw = String(text == null ? '' : text).trim();
    if (!raw) throw new Error('文件内容为空');
    let obj;
    try { obj = JSON.parse(raw); } catch (e) { throw new Error('不是合法 JSON（世界书库仅支持 json 格式）'); }
    if (!obj || typeof obj !== 'object') throw new Error('文件里没有世界书数据');

    const hasBooks = !Array.isArray(obj) && Array.isArray(obj.books);
    const hasRules = !Array.isArray(obj) && Array.isArray(obj.rules);
    if (hasBooks || hasRules) return await VP.store.importWorldTree(obj);

    /* 单本世界书对象（title / intro / content，可能带 entries）→ 包成 books[] 交给同一入口，
       条目一并落库，计数也统一 */
    const hasBody = !!(String(obj.title || '').trim() || String(obj.content || '').trim()
      || (Array.isArray(obj.entries) && obj.entries.length));
    if (!hasBody) throw new Error('文件里没有世界书数据');
    return await VP.store.importWorldTree({ books: [Object.assign({ title: stripExt(name) }, obj)] });
  }

  /* 导入结果汇总弹窗：总文件数 / 成功 / 失败 + 逐条明细与失败原因 */
  function showImportResult(ok, fail) {
    const total = ok.length + fail.length;
    const bookSum = ok.reduce((a, x) => a + (x.books || 0), 0);
    const entrySum = ok.reduce((a, x) => a + (x.entries || 0), 0);
    const row = (name, tag, bad) =>
      `<div class="imp-row"><span class="imp-nm">${VP.esc(name)}</span><span class="imp-tag ${bad ? 'bad' : 'ok'}">${VP.esc(tag)}</span></div>`;
    const okLines = ok.map(x => row(x.name, `+${x.books} 本${x.entries ? ` · ${x.entries} 条` : ''}`, false)).join('');
    const failLines = fail.map(x => row(x.name, x.reason, true)).join('');
    VP.alert({
      title: '导入结果',
      okText: '知道了',
      noCancel: true,
      html: `
        <div class="imp-sum">
          <div class="imp-cell"><b>${total}</b><span>文件总数</span></div>
          <div class="imp-cell ok"><b>${ok.length}</b><span>成功</span></div>
          <div class="imp-cell ${fail.length ? 'bad' : ''}"><b>${fail.length}</b><span>失败</span></div>
        </div>
        <p class="wt-tip" style="margin:2px 0 8px">成功导入 ${bookSum} 本世界书 · ${entrySum} 条条目。</p>
        ${okLines ? `<div class="imp-list">${okLines}</div>` : ''}
        ${failLines ? `<div class="sec-head" style="margin:12px 0 0">失败明细 · ${fail.length}</div><div class="imp-list">${failLines}</div>` : ''}`
    });
  }

  /* 逐条处理：成功的写入书库，失败的留文件名 + 原因 */
  async function importBatch(items) {
    const list = (items || []).filter(Boolean);
    if (!list.length) { VP.toast('没有选择文件'); return; }
    const ok = [], fail = [];
    for (const it of list) {
      const name = it.name || '未命名文件';
      if (it.error) { fail.push({ name, reason: it.error }); continue; }
      try {
        const r = await importOneText(name, it.text);
        ok.push({ name, books: (r && r.books) || 0, entries: (r && r.entries) || 0 });
      } catch (e) {
        fail.push({ name, reason: (e && e.message) || '解析失败' });
      }
    }
    if (ok.length) VP.rerender();
    showImportResult(ok, fail);
  }

  /* 导入入口：选择多个文件，或粘贴文本 */
  function openImportDialog() {
    const closeMask = () => {
      const mask = document.getElementById('maskGeneric');
      if (mask) mask.classList.remove('show');
    };
    VP.alert({
      title: '导入世界书库',
      okText: '导入粘贴文本',
      html: `
        <p class="wt-tip" style="margin:0 0 10px">只在本机解析，不联网、不上传。可一次选择多个文件，逐个导入后汇总成功与失败。</p>
        <button class="btn primary" id="impFileBtn" style="width:100%">选择文件（可多选）</button>
        <p class="wt-tip" style="margin:6px 0 0">仅支持 json 格式（世界书库导出文件）</p>
        <div class="field" style="padding:12px 0 0"><label>或粘贴文本</label>
          <textarea class="inp" id="impText" style="min-height:112px" placeholder="粘贴世界书 json 文本"></textarea></div>`,
      onOk: () => {
        const el = document.getElementById('impText');
        const text = el ? el.value : '';
        if (!text.trim()) { VP.toast('请选择文件，或粘贴文本', true); return false; }
        closeMask();
        importBatch([{ name: '粘贴文本', text }]);
        return false;
      },
      onMount: (dlg) => {
        dlg.querySelector('#impFileBtn').onclick = () => {
          closeMask();
          VP.pickTextFiles(LIB_FILE_ACCEPT, (files) => importBatch(files));
        };
      }
    });
  }

  /* ============ 世界书列表（书级） ============ */
  async function renderWorldTree() {
    const books = await VP.store.listBooksWithCount();

    const view = VP.h('view');
    view.innerHTML = `
      <div class="nav"><button class="back" data-back>←</button><div class="title">世界书</div><button class="act" id="addBtn">＋ 新增</button></div>
      <div class="body">
        <div class="note">系统不预置任何世界书。一本书装若干条目，条目按「挂载位置 + 顺序」注入；点书进入条目列表。</div>
        <div class="wb-list" id="bookList"></div>
        <div class="group-gap"></div>
        <div class="btns">
          <button class="btn" id="impBtn">导入世界书库</button>
          <button class="btn" id="expBtn">导出全部世界书</button>
          <button class="btn primary" id="previewBtn">预览注入效果</button>
        </div>
        <div class="note">注入顺序：先按挂载位置固定先后（角色设定前 → 角色设定后 → 示例对话 → 记忆 → 聊天记录）；同一位置内按顺序数值从大到小，数值相同按创建时间从早到晚。Char 编辑页可逐本取消全局书，或整体关闭世界书。</div>
      </div>`;

    const list = view.querySelector('#bookList');
    if (!books.length) {
      list.innerHTML = VP.empty({ icon: '📚', title: '还没有世界书', sub: '点右上角「＋ 新增」新建，或「导入世界书库」批量导入' }).replace('class="empty"', 'class="empty" style="padding:34px 20px"');
    } else {
      books.forEach(b => {
        const isG = VP.store.isGlobalBook(b);
        const card = VP.h('wb-card');
        card.innerHTML = `
          <div class="wb-main">
            <div class="wb-ti">${VP.esc(b.title)}${isG ? '<span class="g">全局</span>' : ''}${b.enable === false ? '<span class="chip">已停用</span>' : ''}</div>
            <p class="wb-in">${VP.esc(b.intro || '暂无简介')}</p>
            <div class="wb-meta"><span class="chip">${b.entryCount} 条条目</span>${b.content ? '<span class="chip">含书级内容</span>' : ''}</div>
          </div>
          <div class="rule-side">
            <div class="rs"><span>全局</span><button class="switch sm ${isG ? 'on' : ''}" data-g></button></div>
            <span class="wb-arw">›</span>
          </div>`;
        card.querySelector('[data-g]').onclick = async (e) => {
          e.stopPropagation();
          const on = e.target.classList.toggle('on');
          await VP.store.saveBook({ ...b, isGlobal: on });
          VP.toast(on ? '已设为全局，所有 Char 默认读取' : '已取消全局，仅勾选它的 Char 读取');
        };
        card.onclick = () => VP.go('worldbook', { bookId: b.id });
        list.appendChild(card);
      });
    }

    view.querySelector('#addBtn').onclick = () => openBookDialog(null);
    view.querySelector('#expBtn').onclick = async () => {
      const data = await VP.store.exportWorldTree();
      const count = (data.books || []).length;
      if (!count) { VP.toast('还没有世界书可导出', true); return; }
      const entries = data.books.reduce((a, b) => a + ((b.entries || []).length), 0);
      VP.download('worldbook.json', JSON.stringify(data, null, 2));
      VP.toast(`已导出全部 ${count} 本世界书 · ${entries} 条条目`);
    };
    view.querySelector('#impBtn').onclick = () => openImportDialog();
    view.querySelector('#previewBtn').onclick = () => VP.go('worldtreePreview');
    return view;
  }
  VP.registerView('worldtree', renderWorldTree);

  /* ============ 单本书的条目列表 ============ */
  async function renderBook(params) {
    const book = await VP.store.getBook(params && params.bookId);
    if (!book) {
      const v = VP.h('view');
      v.innerHTML = `<div class="nav"><button class="back" data-back>←</button><div class="title">世界书</div></div>
        <div class="body"><div class="empty">这本书不存在或已被删除</div></div>`;
      v.querySelector('[data-back]').onclick = () => VP.back();
      return v;
    }
    const entries = await VP.store.listEntries(book.id);
    const groups = {};
    VP.store.ENTRY_POSITIONS.forEach(p => groups[p.key] = []);
    entries.forEach(e => (groups[e.position] = groups[e.position] || []).push(e));

    const view = VP.h('view');
    view.innerHTML = `
      <div class="nav"><button class="back" data-back>←</button><div class="title">${VP.esc(book.title)}</div><button class="act" id="addEnt">＋ 条目</button></div>
      <div class="body">
        ${book.intro ? `<div class="note">${VP.esc(book.intro)}</div>` : ''}
        <div class="wb-meta" style="padding:0 14px 4px">
          <span class="chip">${entries.length} 条条目</span>
          ${VP.store.isGlobalBook(book) ? '<span class="chip green">全局书</span>' : ''}
          ${book.enable === false ? '<span class="chip amber">已停用</span>' : ''}
        </div>
        ${entries.length ? '' : VP.empty({ icon: '📝', title: '这本书还没有条目', sub: '点右上角「＋ 条目」新增第一条设定', cta: '新增条目', id: 'wtEmptyEntry' }).replace('class="empty"', 'class="empty" style="padding:30px 20px"')}
        <div id="entWrap"></div>
        <div class="group-gap"></div>
        <div class="btns">
          <button class="btn" id="editBook">编辑书本信息</button>
          <button class="btn" id="previewBtn">预览注入效果</button>
        </div>
        <div class="note">同一位置内按「顺序」数值从大到小注入，数值相同按创建时间从早到晚；不同位置之间不比较数值。</div>
      </div>`;

    const wrap = view.querySelector('#entWrap');
    VP.store.ENTRY_POSITIONS.forEach(p => {
      const arr = groups[p.key] || [];
      if (!arr.length) return;
      const head = VP.h('sec-head');
      head.textContent = `${p.label} · ${arr.length} 条`;
      wrap.appendChild(head);
      arr.forEach(e => {
        const row = VP.h('we-row');
        const tags = [`顺序 ${e.order}`];
        if (p.key === 'chatLog') tags.push(`深度 ${e.depth}`);
        if (e.constant) tags.push('常驻');
        else if (VP.store.splitKeys(e.keys).length) tags.push(`触发词 ${VP.store.splitKeys(e.keys).length} 个`);
        if (e.enable === false) tags.push('已停用');
        row.innerHTML = `
          <div class="we-hd"><div class="we-nm">${VP.esc(e.name)}</div><span class="wb-arw">›</span></div>
          <p class="we-cn">${VP.esc(e.content || '（空白条目）')}</p>
          <div class="we-tags">${tags.map(t => `<span class="chip">${VP.esc(t)}</span>`).join('')}</div>`;
        row.onclick = () => openEntryDialog(e, book.id);
        wrap.appendChild(row);
      });
    });

    view.querySelector('#addEnt').onclick = () => openEntryDialog(null, book.id);
    const wtEmptyEntry = view.querySelector('#wtEmptyEntry');
    if (wtEmptyEntry) wtEmptyEntry.onclick = () => openEntryDialog(null, book.id);
    view.querySelector('#editBook').onclick = () => openBookDialog(book);
    view.querySelector('#previewBtn').onclick = () => VP.go('worldtreePreview');
    return view;
  }
  VP.registerView('worldbook', renderBook);

  /* ============ Prompt 预览 ============ */
  async function renderPreview(params) {
    params = params || {};
    const roles = await VP.store.listRoles();
    if (!roles.length) {
      const v = VP.h('view');
      v.innerHTML = `<div class="nav"><button class="back" data-back>←</button><div class="title">注入效果预览</div></div>
        <div class="body">${VP.empty({ icon: '👤', title: '还没有 Char 角色', sub: '先去通讯录新增角色，再来预览世界书注入效果', cta: '新增 Char 角色', id: 'wtNewRole' })}</div>`;
      v.querySelector('[data-back]').onclick = () => VP.back();
      const b = v.querySelector('#wtNewRole'); if (b) b.onclick = () => VP.go('roleEdit', { mode: 'new' });
      return v;
    }
    let roleId = params.roleId || roles[0].id;

    const view = VP.h('view');
    view.innerHTML = `
      <div class="nav"><button class="back" data-back>←</button><div class="title">注入效果预览</div></div>
      <div class="body">
        <div class="note">以下为实际拼接结果：角色设定前的条目 → 人设 → 书级内容 → 角色设定后的条目 → 示例对话 → 记忆前后 → 长期记忆。触发词条目按当前无对话文本计算（只显示常驻 / 无触发词的条目）。</div>
        <div class="card">
          <div class="kv"><div class="k">选择角色</div><div class="v">
            <select class="inp" id="roleSel">${roles.map(r => `<option value="${r.id}" ${r.id === roleId ? 'selected' : ''}>${VP.esc(VP.store.displayName(r))}</option>`).join('')}</select>
          </div></div>
        </div>
        <div class="code">
          <div class="bar"><span id="promptTitle">拼接结果</span><span class="chip green" id="treeChip" style="margin-left:auto">世界书启用中</span></div>
          <pre id="promptBox"></pre>
        </div>
        <div class="btns">
          <button class="btn" data-back>返回修改世界书</button>
          <button class="btn" id="copyBtn">复制</button>
        </div>
      </div>`;

    async function draw() {
      const role = await VP.store.getRole(roleId);
      view.querySelector('#promptTitle').textContent = (role ? role.name : '') + ' · 拼接结果';
      const chip = view.querySelector('#treeChip');
      if (role && role.worldTreeEnabled === false) {
        chip.className = 'chip amber';
        chip.textContent = '世界书已关闭';
      } else {
        chip.className = 'chip green';
        chip.textContent = '启用中';
      }
      let text = await VP.flow.buildSystemPrompt(roleId) || '（人设、世界书与记忆均为空）';
      /* 「插入聊天记录」的条目不在 System Prompt 里，这里单独标注，避免误以为丢了 */
      try {
        const wb = await VP.store.effectiveEntryGroups(roleId, '');
        const chatLog = (wb && wb.groups && wb.groups.chatLog) || [];
        if (chatLog.length) {
          text += `\n\n【另有 ${chatLog.length} 条「插入聊天记录」条目】按深度插入对话历史，不在此处显示：\n`
            + chatLog.map(e => `· ${e.name}（深度 ${e.depth}，顺序 ${e.order}）`).join('\n');
        }
      } catch (e) { /* 预览容错：拿不到条目也不影响主体展示 */ }
      view.querySelector('#promptBox').textContent = text;
    }
    view.querySelector('#roleSel').onchange = (e) => { roleId = e.target.value; draw(); };
    view.querySelector('#copyBtn').onclick = () => {
      const text = view.querySelector('#promptBox').textContent;
      (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject())
        .then(() => VP.toast('已复制拼接结果'))
        .catch(() => VP.toast('复制失败，请长按文本手动复制', true));
    };
    view.querySelectorAll('[data-back]').forEach(b => b.onclick = () => VP.back());
    await draw();
    return view;
  }
  VP.registerView('worldtreePreview', renderPreview);
})();
