/* ===== forum.js · 论坛（独立 App） =====
   定位：虚拟小手机内的独立论坛应用，桌面「论坛」图标进入（图标顺序由 iconOrder 管理）。
   数据：帖子与评论走独立表，和 messages / offlineMessages / moments 完全隔离：
     forumPosts    : { id, authorType(user|chat|stranger), authorId, title, content,
                       createTime, viewCount, commentCount,
                       boardId / tagList / likeList / isAnonymous（旧论坛功能的兼容字段） }
     forumComments : { id, postId, parentCommentId, authorType, authorId, content,
                       createTime, isAnonymous（兼容字段） }
     配置仍存 forumConfig（单行 id='forum'）：只保留板块 / 筛选 / 草稿，不再存帖子与评论。
     旧版 forumConfig.postList / commentList 首次读取时幂等迁移到两张新表，迁移后清空旧数组。
     · 作者一律复用通讯联系人（aiRoles.id）；「我」读 userProfile；「路人」无账号。
     · 通讯删除联系人后帖子/评论保留，渲染时作者显示「作者已注销」。
  记忆规则（只读聚合，不改动任何模块的存储表）：
     · 路人：无持续记忆。每次刷新都是独立陌生人，不追踪过往发言，热点只作发帖灵感，路人之间没有连贯人设。
     · Chat：生成前读取长期记忆与各模块近期片段（线上单聊/群聊、线下邂逅、朋友圈、恋恋、论坛），维持连贯人设与活人感。
     · 边界：Chat 在论坛里不会主动发起线下邂逅、推名片、加好友这类流程，即使记得相关经历也不触发。
   API：getForumConfig / listPosts / getPost / createPost / editPost / deletePost /
        listComments / listAllComments / addComment / editComment / deleteComment /
        likePost / saveFilter / saveDraft / clearDraft
*/
(() => {
  const POSTS = 'forumPosts';
  const COMMENTS = 'forumComments';
  const TABLE = 'forumConfig';
  const ROW_ID = 'forum';
  const AUTHOR_KEY = 'vp.forum.authorId';   // 当前发帖身份（本机偏好，不进 forumConfig 结构）

  const BOARDS_DEFAULT = [
    { boardId: 'general', boardName: '综合', desc: '什么都能聊' },
    { boardId: 'daily', boardName: '日常', desc: '生活碎片' },
    { boardId: 'story', boardName: '故事', desc: '虚构与角色' },
    { boardId: 'help', boardName: '求助', desc: '有问题来问' }
  ];
  const MAX_TAGS = 5;
  const MAX_TAG_LEN = 10;
  const AUTHOR_TYPES = ['user', 'chat', 'stranger'];
  /* 主题池与红线：路人 / Chat 生成共用，避免内容跑偏到线下邂逅或名片剧情 */
  const TOPIC_POOL = '日常碎碎念、兴趣闲聊、轻松求助、好物风景分享、休闲提问';
  const FORBIDDEN = /(线下邂逅|邂逅|加好友|互推名片|名片|约会|见面)/;

  /* ---------- 通用小工具 ---------- */
  const clipLine = (v, max, dflt) => {
    const t = String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
    return Array.from(t).slice(0, max).join('') || (dflt || '');
  };
  const clipBody = (v, max) => Array.from(
    String(v == null ? '' : v).replace(/\r\n/g, '\n').replace(/^\n+|\n+$/g, '')
  ).slice(0, max).join('');
  function normTags(v) {
    const arr = Array.isArray(v) ? v : String(v == null ? '' : v).split(/[\s,，#＃、]+/);
    const out = [];
    arr.forEach((t) => {
      const s = clipLine(t, MAX_TAG_LEN, '');
      if (s && out.indexOf(s) < 0 && out.length < MAX_TAGS) out.push(s);
    });
    return out;
  }
  const normType = (v) => (AUTHOR_TYPES.indexOf(v) >= 0 ? v : 'chat');

  function normalizePost(p) {
    const o = p || {};
    return {
      id: String(o.id || VP.uuid()),
      authorType: normType(o.authorType),
      authorId: o.authorId ? String(o.authorId) : null,
      title: clipLine(o.title, 40, ''),
      content: clipBody(o.content, 2000),
      createTime: Number(o.createTime) || VP.now(),
      viewCount: Math.max(0, Math.floor(Number(o.viewCount) || 0)),
      commentCount: Math.max(0, Math.floor(Number(o.commentCount) || 0)),
      boardId: String(o.boardId || ''),
      tagList: normTags(o.tagList),
      likeList: Array.isArray(o.likeList) ? o.likeList.map(String) : [],
      isAnonymous: !!o.isAnonymous
    };
  }
  function normalizeComment(c) {
    const o = c || {};
    return {
      id: String(o.id || VP.uuid()),
      postId: String(o.postId || ''),
      parentCommentId: o.parentCommentId ? String(o.parentCommentId) : null,
      authorType: normType(o.authorType),
      authorId: o.authorId ? String(o.authorId) : null,
      content: clipBody(o.content, 500),
      createTime: Number(o.createTime) || VP.now(),
      isAnonymous: !!o.isAnonymous
    };
  }

  /* ================= 数据层 ================= */
  VP.forum = (() => {
    function blankConfig() {
      return {
        id: ROW_ID,
        boardList: BOARDS_DEFAULT.map(b => ({ boardId: b.boardId, boardName: b.boardName, desc: b.desc })),
        filter: { currentBoardId: 'all', searchText: '' },
        draftPost: null,
        updatedAt: VP.now()
      };
    }

    function normalizeBoard(b) {
      const o = b || {};
      return {
        boardId: String(o.boardId || VP.uuid()),
        boardName: clipLine(o.boardName, 12, '未命名'),
        desc: clipLine(o.desc, 40, '')
      };
    }

    function normalizeConfig(raw) {
      const cfg = raw && typeof raw === 'object' ? raw : {};
      let boardList = (Array.isArray(cfg.boardList) ? cfg.boardList : [])
        .map(normalizeBoard).filter(b => b.boardName);
      if (!boardList.length) boardList = BOARDS_DEFAULT.map(b => ({ boardId: b.boardId, boardName: b.boardName, desc: b.desc }));
      const boardIds = {};
      boardList.forEach(b => { boardIds[b.boardId] = 1; });
      const firstBoard = boardList[0].boardId;

      const f = cfg.filter || {};
      const cur = String(f.currentBoardId || 'all');
      const draft = cfg.draftPost && typeof cfg.draftPost === 'object' ? {
        boardId: boardIds[String(cfg.draftPost.boardId || '')] ? String(cfg.draftPost.boardId) : firstBoard,
        title: clipLine(cfg.draftPost.title, 40, ''),
        content: clipBody(cfg.draftPost.content, 2000),
        tagList: normTags(cfg.draftPost.tagList),
        isAnonymous: !!cfg.draftPost.isAnonymous,
        authorType: normType(cfg.draftPost.authorType),
        authorId: String(cfg.draftPost.authorId || ''),
        savedAt: Number(cfg.draftPost.savedAt) || VP.now()
      } : null;

      return {
        id: ROW_ID,
        boardList,
        filter: {
          currentBoardId: cur === 'all' || boardIds[cur] ? cur : 'all',
          searchText: clipLine(f.searchText, 30, '')
        },
        draftPost: draft,
        updatedAt: Number(cfg.updatedAt) || VP.now()
      };
    }

    /* 旧版帖子 / 评论迁移：只在 forumPosts 为空时执行一次，迁移后清空旧数组，幂等 */
    let migratePromise = null;
    async function migrateLegacy() {
      let rows = [];
      try { rows = await VP.db.getAll(POSTS); } catch (e) { return; }
      if (Array.isArray(rows) && rows.length) return;
      const raw = await VP.db.get(TABLE, ROW_ID).catch(() => null);
      if (!raw || !Array.isArray(raw.postList) || !raw.postList.length) return;
      const posts = [];
      raw.postList.forEach((p) => {
        if (!p || !p.postId) return;
        posts.push(normalizePost({
          id: p.postId,
          authorType: 'chat',
          authorId: p.authorId || null,
          title: p.title,
          content: p.content,
          createTime: p.createTime,
          viewCount: p.viewCount,
          boardId: p.boardId,
          tagList: p.tagList,
          likeList: p.likeList,
          isAnonymous: p.isAnonymous
        }));
      });
      const postIds = {};
      posts.forEach(p => { postIds[p.id] = 1; });
      const counts = {};
      const comments = [];
      (Array.isArray(raw.commentList) ? raw.commentList : []).forEach((c) => {
        if (!c || !c.commentId || !postIds[String(c.belongPostId)]) return;
        comments.push(normalizeComment({
          id: c.commentId,
          postId: c.belongPostId,
          parentCommentId: c.replyToCommentId || null,
          authorType: 'chat',
          authorId: c.authorId || null,
          content: c.content,
          createTime: c.createTime,
          isAnonymous: c.isAnonymous
        }));
        const pid = String(c.belongPostId);
        counts[pid] = (counts[pid] || 0) + 1;
      });
      posts.forEach(p => { p.commentCount = counts[p.id] || 0; });
      if (posts.length) await VP.db.bulkPut(POSTS, posts);
      if (comments.length) await VP.db.bulkPut(COMMENTS, comments);
      raw.postList = [];
      raw.commentList = [];
      await VP.db.put(TABLE, raw);
    }
    function ensureMigrated() {
      if (!migratePromise) {
        migratePromise = migrateLegacy().catch((e) => { migratePromise = null; throw e; });
      }
      return migratePromise;
    }

    async function persistConfig(cfg) {
      cfg.id = ROW_ID;
      cfg.updatedAt = VP.now();
      await VP.db.put(TABLE, cfg);
      return cfg;
    }

    async function getForumConfig() {
      await ensureMigrated();
      let row = null;
      try { row = await VP.db.get(TABLE, ROW_ID); } catch (e) { row = null; }
      const cfg = normalizeConfig(row);
      if (!row) { try { await persistConfig(cfg); } catch (e) { /* 首次写入失败不影响读取 */ } }
      return cfg;
    }

    function boardOf(cfg, boardId) {
      return cfg.boardList.some(b => b.boardId === boardId) ? boardId : cfg.boardList[0].boardId;
    }

    async function listPosts() {
      await ensureMigrated();
      let rows = [];
      try { rows = await VP.db.getAll(POSTS); } catch (e) { rows = []; }
      return (rows || []).map(normalizePost).sort((a, b) => b.createTime - a.createTime);
    }

    async function getPost(postId, opts) {
      await ensureMigrated();
      if (!postId) return null;
      let raw = null;
      try { raw = await VP.db.get(POSTS, postId); } catch (e) { raw = null; }
      if (!raw) return null;
      const post = normalizePost(raw);
      if (opts && opts.bumpView) {
        post.viewCount += 1;
        await VP.db.put(POSTS, post);
      }
      return post;
    }

    async function createPost(data) {
      await ensureMigrated();
      const cfg = await getForumConfig();
      const d = data || {};
      const authorType = normType(d.authorType);
      const authorId = authorType === 'chat' ? String(d.authorId || '') : null;
      if (authorType === 'chat' && !authorId) throw new Error('请先选择发帖 Chat');
      const title = clipLine(d.title, 40, '');
      const content = clipBody(d.content, 2000);
      if (!title && !content) throw new Error('标题和正文不能都为空');
      const post = normalizePost({
        id: VP.uuid(),
        authorType,
        authorId,
        boardId: boardOf(cfg, String(d.boardId || '')),
        title: title || clipLine(content, 40, '无标题'),
        content,
        createTime: VP.now(),
        viewCount: 0,
        commentCount: 0,
        tagList: d.tagList,
        likeList: [],
        isAnonymous: !!d.isAnonymous
      });
      await VP.db.put(POSTS, post);
      /* 记忆层：Chat 的帖子记进它自己的长期记忆（路人 / 用户发帖不写记忆） */
      try {
        if (authorType === 'chat' && authorId && VP.store.recordMemoryEvent) {
          await VP.store.recordMemoryEvent(authorId, 'forum',
            `我在论坛发帖《${clipLine(post.title, 20, '无标题')}》：${clipLine(post.content, 60, '')}`);
        }
      } catch (e) { /* 记忆写入失败不影响发帖 */ }
      return post;
    }

    async function editPost(postId, patch) {
      await ensureMigrated();
      const raw = await VP.db.get(POSTS, postId);
      if (!raw) throw new Error('帖子不存在');
      const cfg = await getForumConfig();
      const post = normalizePost(raw);
      const d = patch || {};
      if (d.title != null) post.title = clipLine(d.title, 40, '');
      if (d.content != null) post.content = clipBody(d.content, 2000);
      if (!post.title && !post.content) throw new Error('标题和正文不能都为空');
      if (!post.title) post.title = clipLine(post.content, 40, '无标题');
      if (d.tagList != null) post.tagList = normTags(d.tagList);
      if (d.isAnonymous != null) post.isAnonymous = !!d.isAnonymous;
      if (d.boardId) post.boardId = boardOf(cfg, String(d.boardId));
      if (d.authorType != null) {
        post.authorType = normType(d.authorType);
        post.authorId = post.authorType === 'chat' ? String(d.authorId || '') : null;
        if (post.authorType === 'chat' && !post.authorId) throw new Error('请先选择发帖 Chat');
      }
      await VP.db.put(POSTS, post);
      return post;
    }

    async function deletePost(postId) {
      await ensureMigrated();
      const raw = await VP.db.get(POSTS, postId);
      if (!raw) throw new Error('帖子不存在');
      const all = await VP.db.getAll(COMMENTS).catch(() => []);
      const mine = (all || []).filter(c => String(c.postId) === String(postId));
      for (const c of mine) {
        try { await VP.db.del(COMMENTS, c.id); } catch (e) { /* 单条删除失败不阻断 */ }
      }
      await VP.db.del(POSTS, postId);
      return true;
    }

    async function listComments(postId) {
      await ensureMigrated();
      const all = await VP.db.getAll(COMMENTS).catch(() => []);
      return (all || [])
        .filter(c => String(c.postId) === String(postId))
        .map(normalizeComment)
        .sort((a, b) => a.createTime - b.createTime);
    }

    async function listAllComments() {
      await ensureMigrated();
      const all = await VP.db.getAll(COMMENTS).catch(() => []);
      return (all || []).map(normalizeComment).sort((a, b) => b.createTime - a.createTime);
    }

    async function addComment(data) {
      await ensureMigrated();
      const d = data || {};
      const post = await getPost(d.postId);
      if (!post) throw new Error('帖子不存在');
      const authorType = normType(d.authorType);
      const authorId = authorType === 'chat' ? String(d.authorId || '') : null;
      if (authorType === 'chat' && !authorId) throw new Error('请先选择评论身份');
      const content = clipBody(d.content, 500);
      if (!content) throw new Error('评论内容不能为空');
      let parent = null;
      if (d.parentCommentId) {
        const pc = await VP.db.get(COMMENTS, d.parentCommentId).catch(() => null);
        if (pc && String(pc.postId) === String(post.id)) parent = normalizeComment(pc);
      }
      const comment = normalizeComment({
        id: VP.uuid(),
        postId: post.id,
        parentCommentId: parent ? parent.id : null,
        authorType,
        authorId,
        content,
        createTime: VP.now(),
        isAnonymous: !!d.isAnonymous
      });
      await VP.db.put(COMMENTS, comment);
      const rawPost = await VP.db.get(POSTS, post.id);
      if (rawPost) {
        rawPost.commentCount = Math.max(0, Math.floor(Number(rawPost.commentCount) || 0)) + 1;
        await VP.db.put(POSTS, rawPost);
      }
      /* 记忆层：只往各 Chat 自己的长期记忆里追加公开交互事件，forumComments / forumPosts 结构不变。
         规则：双方各自记录本次公开评论的原话，互不可见对方其余私密记忆。
         评论者记「我在谁的帖子下评论了什么」，帖子作者 / 被回复者记「谁在我的帖子下评论了什么」。 */
      try {
        if (VP.store && VP.store.recordMemoryEvent) {
          const title = clipLine(post.title, 20, '无标题');
          const rawText = clipBody(content, 500);   // 公开评论原文，不做摘要
          const nameOf = async (type, id) => {
            if (type === 'user') return '用户';
            if (type === 'stranger') return '一位路人网友';
            try {
              const r = id ? await VP.store.getRole(id) : null;
              if (r) return '「' + VP.store.displayName(r) + '」';
            } catch (e) { /* 角色已删除 */ }
            return '某角色';
          };
          const authorName = await nameOf(post.authorType, post.authorId);
          /* 评论者本人 */
          if (authorType === 'chat' && authorId) {
            const where = parent
              ? `我在${authorName}的帖子《${title}》下回复了${await nameOf(parent.authorType, parent.authorId)}的评论：${rawText}`
              : `我在${authorName}的帖子《${title}》下评论：${rawText}`;
            await VP.store.recordMemoryEvent(authorId, 'forum', where, { max: 500 });
          }
          const who = await nameOf(authorType, authorId);
          /* 帖子作者 */
          if (post.authorType === 'chat' && post.authorId && post.authorId !== authorId) {
            await VP.store.recordMemoryEvent(post.authorId, 'forum',
              `${who}在我的帖子《${title}》下评论：${rawText}`, { max: 500 });
          }
          /* 被回复的那条评论的作者（与帖子作者同一人时已记录，不重复） */
          if (parent && parent.authorType === 'chat' && parent.authorId &&
              parent.authorId !== authorId && parent.authorId !== post.authorId) {
            await VP.store.recordMemoryEvent(parent.authorId, 'forum',
              `${who}在${authorName}的帖子《${title}》下回复了我的评论：${rawText}`, { max: 500 });
          }
        }
      } catch (e) { /* 记忆写入失败不影响评论落库 */ }
      return comment;
    }

    async function editComment(commentId, content) {
      await ensureMigrated();
      const raw = await VP.db.get(COMMENTS, commentId);
      if (!raw) throw new Error('评论不存在');
      const text = clipBody(content, 500);
      if (!text) throw new Error('评论内容不能为空');
      const c = normalizeComment(raw);
      c.content = text;
      await VP.db.put(COMMENTS, c);
      return c;
    }

    /* 删除评论：连同其下所有楼中楼回复一起删（保留其他人的无关楼层） */
    async function deleteComment(commentId) {
      await ensureMigrated();
      const raw = await VP.db.get(COMMENTS, commentId);
      if (!raw) throw new Error('评论不存在');
      const all = await VP.db.getAll(COMMENTS).catch(() => []);
      const rows = (all || []).map(normalizeComment);
      const target = rows.find(c => c.id === commentId);
      if (!target) throw new Error('评论不存在');
      const kill = {};
      kill[commentId] = 1;
      let grew = true;
      while (grew) {
        grew = false;
        rows.forEach((c) => {
          if (!kill[c.id] && c.parentCommentId && kill[c.parentCommentId]) {
            kill[c.id] = 1;
            grew = true;
          }
        });
      }
      const killed = rows.filter(c => kill[c.id]);
      for (const c of killed) {
        try { await VP.db.del(COMMENTS, c.id); } catch (e) { /* 单条删除失败不阻断 */ }
      }
      const rawPost = await VP.db.get(POSTS, target.postId);
      if (rawPost) {
        rawPost.commentCount = Math.max(0, (Math.floor(Number(rawPost.commentCount) || 0)) - killed.length);
        await VP.db.put(POSTS, rawPost);
      }
      return true;
    }

    /* 点赞：likeList 存点赞人（联系人 id / 'me'），同一人再点即取消 */
    async function likePost(postId, actorId) {
      await ensureMigrated();
      const raw = await VP.db.get(POSTS, postId);
      if (!raw) throw new Error('帖子不存在');
      const uid = String(actorId || '');
      if (!uid) throw new Error('请先选择身份');
      const post = normalizePost(raw);
      const i = post.likeList.indexOf(uid);
      if (i >= 0) post.likeList.splice(i, 1);
      else post.likeList.push(uid);
      await VP.db.put(POSTS, post);
      return { liked: i < 0, count: post.likeList.length };
    }

    async function saveFilter(patch) {
      const cfg = await getForumConfig();
      const d = patch || {};
      if (d.currentBoardId != null) {
        const bid = String(d.currentBoardId);
        cfg.filter.currentBoardId = bid === 'all' || cfg.boardList.some(b => b.boardId === bid) ? bid : 'all';
      }
      if (d.searchText != null) cfg.filter.searchText = clipLine(d.searchText, 30, '');
      await persistConfig(cfg);
      return cfg.filter;
    }

    async function saveDraft(draft) {
      const cfg = await getForumConfig();
      const d = draft || {};
      const title = clipLine(d.title, 40, '');
      const content = clipBody(d.content, 2000);
      const tags = normTags(d.tagList);
      if (!title && !content && !tags.length) {
        cfg.draftPost = null;
        await persistConfig(cfg);
        return null;
      }
      cfg.draftPost = {
        boardId: boardOf(cfg, String(d.boardId || '')),
        title, content, tagList: tags,
        isAnonymous: !!d.isAnonymous,
        authorType: normType(d.authorType),
        authorId: String(d.authorId || ''),
        savedAt: VP.now()
      };
      await persistConfig(cfg);
      return cfg.draftPost;
    }

    async function clearDraft() {
      const cfg = await getForumConfig();
      if (!cfg.draftPost) return null;
      cfg.draftPost = null;
      await persistConfig(cfg);
      return null;
    }

    return {
      getForumConfig, listPosts, getPost, createPost, editPost, deletePost,
      listComments, listAllComments, addComment, editComment, deleteComment,
      likePost, saveFilter, saveDraft, clearDraft
    };
  })();

  /* ================= 视图公共部分 ================= */
  const ICO_HEART = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M12 20s-7-4.4-7-9a4 4 0 0 1 7-2.6A4 4 0 0 1 19 11c0 4.6-7 9-7 9z"/></svg>';
  const ICO_HEART_ON = '<svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor"><path d="M12 20s-7-4.4-7-9a4 4 0 0 1 7-2.6A4 4 0 0 1 19 11c0 4.6-7 9-7 9z"/></svg>';
  const ICO_CMT = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M20 12a7 7 0 0 1-7 7H8l-4 3v-4.4A7 7 0 0 1 8 5h5a7 7 0 0 1 7 7z"/></svg>';
  const ICO_EYE = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><path d="M2.5 12S6 6 12 6s9.5 6 9.5 6-3.5 6-9.5 6S2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.6"/></svg>';

  function readAuthorId() {
    try { return localStorage.getItem(AUTHOR_KEY) || ''; } catch (e) { return ''; }
  }
  function writeAuthorId(id) {
    try { localStorage.setItem(AUTHOR_KEY, String(id || '')); } catch (e) { /* 忽略 */ }
  }
  /* 当前点赞 / 评论身份：上次选择优先，失效则取第一个联系人 */
  function resolveAuthorId(roleMap, roles) {
    const saved = readAuthorId();
    if (saved && roleMap[saved]) return saved;
    return roles.length ? roles[0].id : '';
  }
  function roleMapOf(roles) {
    const map = {};
    roles.forEach(r => { map[r.id] = r; });
    return map;
  }
  async function loadMe() {
    let p = null;
    try { p = await VP.db.get('userProfile', 'me'); } catch (e) { p = null; }
    return p || null;
  }
  const meNameOf = (me) => ((me && me.nickname) ? String(me.nickname) : '我');

  /* 身份信息：标签固定 我 / Chat / 路人，老板块的匿名与已注销逻辑保留 */
  function authorInfo(st, authorType, authorId, isAnonymous) {
    const type = normType(authorType);
    let name = '';
    let role = null;
    let gone = false;
    if (type === 'user') name = st.meName || '我';
    else if (type === 'stranger') name = '路人';
    else {
      role = st.roleMap[authorId] || null;
      if (role) name = VP.store.displayName(role);
      else { name = '作者已注销'; gone = true; }
    }
    if (isAnonymous) name = '匿名';
    return {
      type,
      tag: type === 'user' ? '我' : (type === 'stranger' ? '路人' : 'Chat'),
      name, role, gone, anon: !!isAnonymous
    };
  }
  function avatarHtml(st, a, extra) {
    const cls = extra || 'sm';
    if (a.anon) return '<div class="avatar ' + cls + ' f-av-anon">匿</div>';
    if (a.type === 'user') {
      return VP.avatarHtml({ name: st.meName || '我', avatar: (st.meProfile && st.meProfile.avatar) || '' }, cls);
    }
    if (a.type === 'stranger') return '<div class="avatar ' + cls + ' f-av-anon">路</div>';
    if (a.role) return VP.avatarHtml(a.role, cls);
    return '<div class="avatar ' + cls + ' f-av-gone">已</div>';
  }
  const idTagHtml = (a) => '<span class="f-idtag">' + VP.esc(a.tag) + '</span>';

  function boardNameOf(cfg, boardId) {
    const b = cfg && cfg.boardList.find(x => x.boardId === boardId);
    return b ? b.boardName : '';
  }

  /* 选择发帖 / 评论身份：默认只用通讯联系人；allowMe 时额外提供「我」 */
  function pickAuthor(roles, currentId, onPick, opts) {
    const o = opts || {};
    const rows = [];
    if (o.allowMe) {
      rows.push('<div class="sel f-pick" data-aid="me">' +
        '<span class="f-pick-n">我</span>' +
        (currentId === 'me' ? '<span class="f-pick-c">✓</span>' : '') +
      '</div>');
    }
    roles.forEach((r) => {
      rows.push('<div class="sel f-pick" data-aid="' + VP.esc(r.id) + '">' +
        '<span class="f-pick-n">' + VP.esc(VP.store.displayName(r)) + '</span>' +
        (r.id === currentId ? '<span class="f-pick-c">✓</span>' : '') +
      '</div>');
    });
    if (!rows.length) { VP.toast('请先在通讯录添加联系人', true); return; }
    VP.alert({
      title: o.title || '选择发帖人',
      html: '<div class="f-pick-list">' + rows.join('') + '</div>',
      okText: '关闭',
      noCancel: true
    });
    const dlg = document.getElementById('dialogGeneric');
    if (!dlg) return;
    dlg.querySelectorAll('[data-aid]').forEach((row) => {
      row.onclick = () => {
        document.getElementById('maskGeneric').classList.remove('show');
        onPick(row.dataset.aid);
      };
    });
  }

  /* ================= AI 生成（路人 / Chat） ================= */
  function cleanAiText(v) {
    return String(v == null ? '' : v).trim()
      .replace(/^["'「『]+|["'」』]+$/g, '')
      .trim();
  }
  function hasForbidden(text) { return FORBIDDEN.test(String(text || '')); }
  function rolePersonaText(role) {
    if (!role) return '';
    const lines = [];
    lines.push(`姓名：${role.name || ''}`);
    const gender = VP.store.genderOf ? VP.store.genderOf(role) : (role.gender || '');
    if (gender && gender !== '未填写') lines.push(`性别：${gender}`);
    if (role.age) lines.push(`年龄：${role.age}`);
    if (role.appearance) lines.push(`外貌：${String(role.appearance).slice(0, 300)}`);
    if (role.intro) lines.push(`简介：${String(role.intro).slice(0, 300)}`);
    if (role.persona) lines.push(`人设：${String(role.persona).slice(0, 2000)}`);
    return lines.join('\n');
  }
  function forumCommonRules() {
    return '要求：贴合主题池（' + TOPIC_POOL + '）；简短生活化，口吻随机自然；只输出中文正文，不要引号、不要括号动作、不要解释；' +
      '不激烈负面、不敏感、不写长篇剧情；严禁涉及线下邂逅、见面、约会、加好友、互推名片等内容。';
  }
  async function callGlobalChat(messages) {
    const scheme = await VP.store.resolveScheme(null, 'chat');
    if (!scheme) throw new Error('请先在 API 配置中设置全局默认对话方案');
    return VP.ai.callChat({ scheme, messages, aiName: '路人', silentFail: true });
  }
  async function callRoleChat(role, messages) {
    const scheme = await VP.store.resolveScheme(role.id, 'chat');
    if (!scheme) throw new Error(`「${VP.store.displayName(role)}」未配置对话 API`);
    return VP.ai.callChat({
      scheme, messages,
      aiRoleId: role.id, aiName: VP.store.realName(role), silentFail: true
    });
  }
  function parsePostText(text) {
    const raw = String(text || '').trim();
    let title = '';
    let content = '';
    const mt = raw.match(/标题\s*[:：]\s*([^\n]+)/);
    const mb = raw.match(/正文\s*[:：]\s*([\s\S]+)/);
    if (mt) title = mt[1].trim();
    if (mb) content = mb[1].trim();
    if (!title || !content) {
      const lines = raw.split('\n').map(s => s.trim()).filter(Boolean);
      if (!title) title = (lines[0] || '').replace(/^#+\s*/, '');
      if (!content) content = lines.slice(1).join('\n') || lines[0] || '';
    }
    title = clipLine(title, 40, '');
    content = clipBody(content, 2000);
    return { title, content };
  }
  /* ===== 跨模块记忆读取层 =====
     统一走 VP.store.buildCrossModuleMemory（全模块共用的聚合读取函数）：
     同一个 Chat 在论坛发言前读取它自己的长期记忆、跨模块经历与各模块近期片段，
     以维持跨模块的连贯人设；只读业务表，不改变任何模块的存储结构。
     路人没有持久记忆，不经过这里。 */
  async function buildChatMemory(role) {
    try {
      return await VP.store.buildCrossModuleMemory(role, {
        skip: ['forum'], limit: 2200
      });
    } catch (e) { return ''; }
  }

  async function genStrangerPost() {
    const res = await callGlobalChat([
      { role: 'system', content: '你是虚拟论坛里一条全新的路人网友发言：每次出现都是独立陌生人，没有固定人设、没有过往记忆，也不认识论坛里的任何人；不要假装与用户或其他网友相识，不要延续此前任何发言或建立连贯人设。' + forumCommonRules() + '内容要贴近网上普通人的日常讨论，可以参考当下现实热点、日常热门话题找灵感，但热点只作发帖灵感，不编造具体数据或来源。' },
      { role: 'user', content: '请从主题池随机选一个主题，生成一条论坛帖子。输出格式（不要输出其他内容）：\n标题：...\n正文：...（1-3 句话，不超过 80 字）' }
    ]);
    if (!res.ok || !res.content) throw new Error('生成失败：' + ((res.log && res.log.errCategory) || '未知错误'));
    const parsed = parsePostText(res.content);
    if (!parsed.content) throw new Error('生成内容为空');
    if (hasForbidden(parsed.title + parsed.content)) throw new Error('生成内容不合规，请重试');
    return parsed;
  }
  async function genStrangerComment(post) {
    const res = await callGlobalChat([
      { role: 'system', content: '你是虚拟论坛里的一条路人网友评论：每次出现都是独立陌生人，没有固定人设、没有过往记忆，也不认识论坛里的任何人；不要假装与其他网友相识，不要引用或延续任何此前路人发言，路人之间没有连贯人设。' + forumCommonRules() + '内容要像网上普通人的随手评论，可以参考当下现实热点、日常热门话题找灵感，但热点只作灵感，不编造具体数据或来源。' },
      { role: 'user', content: `帖子标题：${post.title || '无标题'}\n帖子正文：${post.content || ''}\n请写一条 1-2 句的评论（不超过 60 字），只输出评论正文。` }
    ]);
    if (!res.ok || !res.content) throw new Error('生成失败：' + ((res.log && res.log.errCategory) || '未知错误'));
    const text = cleanAiText(res.content).split('\n').filter(Boolean)[0] || '';
    if (!text) throw new Error('生成内容为空');
    if (hasForbidden(text)) throw new Error('生成内容不合规，请重试');
    return text.slice(0, 500);
  }
  async function genChatComment(role, post, parent, meName) {
    const memory = await buildChatMemory(role);
    const sys = '你正在虚拟论坛中以「' + (role.name || '') + '」的身份发言，必须严格贴合该角色的人设、性格与说话语气。\n' +
      rolePersonaText(role) +
      (memory
        ? '\n\n【你的记忆（仅作背景，不要复述，也不要主动提及这些模块本身）】\n' + memory
        : '') +
      '\n\n' + (VP.store.MEMORY_PROMPT || '') +
      '\n\n' + forumCommonRules();
    const task = parent
      ? `帖子标题：${post.title || '无标题'}\n帖子正文：${post.content || ''}\n` +
        `用户「${meName || '我'}」的评论：${parent.content}\n` +
        '请针对这条评论写一条 1-2 句的回复（不超过 70 字），只输出回复正文。'
      : `帖子标题：${post.title || '无标题'}\n帖子正文：${post.content || ''}\n` +
        '请写一条 1-3 句的评论（不超过 80 字），只输出评论正文。';
    const res = await callRoleChat(role, [
      { role: 'system', content: sys },
      { role: 'user', content: task }
    ]);
    if (!res.ok || !res.content) throw new Error('生成失败：' + ((res.log && res.log.errCategory) || '未知错误'));
    const text = cleanAiText(res.content).split('\n').filter(Boolean)[0] || '';
    if (!text) throw new Error('生成内容为空');
    if (hasForbidden(text)) throw new Error('生成内容不合规，请重试');
    return text.slice(0, 500);
  }

  /* ================= 页面 1：论坛首页 ================= */
  function renderForum() {
    const view = VP.h('view');
    const st = {
      cfg: null, posts: [], roles: [], roleMap: {}, authorId: '',
      meProfile: null, meName: '我',
      boardId: 'all', q: '', search: '',
      refreshing: false
    };

    view.innerHTML =
      '<div class="nav f-nav">' +
        '<button class="back" data-back aria-label="返回">←</button>' +
        '<div class="title">论坛</div>' +
        '<button class="act f-new" id="fNew" aria-label="发帖">＋</button>' +
        '<button class="act f-more" id="fMore" aria-label="设置">···</button>' +
      '</div>' +
      '<div class="body f-body">' +
        '<div class="f-boards" id="fBoards"></div>' +
        '<div class="f-search">' +
          '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.6-3.6"/></svg>' +
          '<input id="fSearch" maxlength="30" placeholder="搜索帖子、作者、标签">' +
        '</div>' +
        '<div class="f-refresh-row">' +
          '<button class="f-refresh" id="fRefresh">刷新路人帖子</button>' +
        '</div>' +
        '<div class="f-list" id="fList"><div class="f-loading">加载中…</div></div>' +
      '</div>';

    const listEl = view.querySelector('#fList');
    listEl.addEventListener('click', (e) => { if (e.target.closest('#fEmptyNew')) openCompose(); });
    const boardsEl = view.querySelector('#fBoards');
    const searchEl = view.querySelector('#fSearch');
    const refreshBtn = view.querySelector('#fRefresh');

    /* ---------- 加载 ---------- */
    async function load() {
      st.cfg = await VP.forum.getForumConfig();
      st.roles = await VP.store.listRoles();
      st.roleMap = roleMapOf(st.roles);
      st.authorId = resolveAuthorId(st.roleMap, st.roles);
      st.meProfile = await loadMe();
      st.meName = meNameOf(st.meProfile);
      st.posts = await VP.forum.listPosts();
      st.boardId = st.cfg.filter.currentBoardId;
      st.search = st.cfg.filter.searchText || '';
      st.q = st.search;
    }

    /* ---------- 板块 Tab ---------- */
    function drawBoards() {
      const list = [{ boardId: 'all', boardName: '全部' }].concat(st.cfg.boardList);
      boardsEl.innerHTML = list.map(b =>
        '<button class="f-board' + (b.boardId === st.boardId ? ' on' : '') + '" data-b="' +
        VP.esc(b.boardId) + '">' + VP.esc(b.boardName) + '</button>').join('');
      boardsEl.querySelectorAll('[data-b]').forEach((el) => {
        el.onclick = () => {
          if (st.boardId === el.dataset.b) return;
          st.boardId = el.dataset.b;
          drawBoards();
          drawList();
          VP.forum.saveFilter({ currentBoardId: st.boardId }).catch(() => { });
        };
      });
    }

    /* ---------- 帖子卡片 ---------- */
    function cardHtml(p) {
      const a = authorInfo(st, p.authorType, p.authorId, p.isAnonymous);
      const liked = !!st.authorId && p.likeList.indexOf(st.authorId) >= 0;
      const board = boardNameOf(st.cfg, p.boardId);
      return '<div class="f-card" data-post="' + VP.esc(p.id) + '">' +
        '<div class="f-c-hd">' + avatarHtml(st, a) + idTagHtml(a) +
          (a.name !== a.tag ? '<span class="f-c-name">' + VP.esc(a.name) + '</span>' : '') +
          (board ? '<span class="f-c-board">' + VP.esc(board) + '</span>' : '') +
          '<span class="f-c-time">' + VP.esc(VP.fmtTime(p.createTime)) + '</span>' +
        '</div>' +
        (p.title ? '<div class="f-c-title">' + VP.esc(p.title) + '</div>' : '') +
        (p.content ? '<div class="f-c-ex">' + VP.esc(p.content) + '</div>' : '') +
        (p.tagList.length ? '<div class="f-c-tags">' + p.tagList.map(t => '<span class="f-tag">#' + VP.esc(t) + '</span>').join('') + '</div>' : '') +
        '<div class="f-c-ft">' +
          '<button class="f-like' + (liked ? ' on' : '') + '" data-like="' + VP.esc(p.id) + '">' +
            (liked ? ICO_HEART_ON : ICO_HEART) + '<span>' + p.likeList.length + '</span></button>' +
          '<span class="f-stat">' + ICO_CMT + p.commentCount + '</span>' +
          '<span class="f-stat">' + ICO_EYE + p.viewCount + '</span>' +
        '</div>' +
      '</div>';
    }

    function drawList() {
      if (!st.cfg) return;
      const q = st.q.toLowerCase();
      const posts = st.posts
        .filter(p => st.boardId === 'all' || p.boardId === st.boardId)
        .filter((p) => {
          if (!q) return true;
          const a = authorInfo(st, p.authorType, p.authorId, p.isAnonymous);
          const hay = (p.title + ' ' + p.content + ' ' + p.tagList.join(' ') + ' ' + a.name).toLowerCase();
          return hay.indexOf(q) >= 0;
        });

      if (!posts.length) {
        listEl.innerHTML = q
          ? '<div class="empty">没有匹配的帖子</div>'
          : VP.empty({ icon: '📝', title: '这个板块还没有帖子', sub: '点右上角 ＋ 发第一帖，或者换一个板块看看', cta: '发第一帖', id: 'fEmptyNew' });
        return;
      }
      listEl.innerHTML = posts.map(p => cardHtml(p)).join('');

      listEl.querySelectorAll('[data-post]').forEach((el) => {
        el.onclick = () => VP.go('forumPost', { postId: el.dataset.post });
      });
      listEl.querySelectorAll('[data-like]').forEach((el) => {
        el.onclick = async (ev) => {
          ev.stopPropagation();
          if (!st.authorId) { VP.toast('请先在通讯录添加联系人', true); return; }
          try {
            await VP.forum.likePost(el.dataset.like, st.authorId);
            st.posts = await VP.forum.listPosts();
            drawList();
          } catch (e) { VP.toast(e.message || '操作失败', true); }
        };
      });
    }

    async function refresh() {
      st.cfg = await VP.forum.getForumConfig();
      st.roles = await VP.store.listRoles();
      st.roleMap = roleMapOf(st.roles);
      st.authorId = resolveAuthorId(st.roleMap, st.roles);
      st.posts = await VP.forum.listPosts();
      drawList();
    }

    /* ---------- 刷新路人帖子 ---------- */
    refreshBtn.onclick = async () => {
      if (st.refreshing) return;
      st.refreshing = true;
      refreshBtn.disabled = true;
      refreshBtn.textContent = '生成中…';
      try {
        const parsed = await genStrangerPost();
        await VP.forum.createPost({
          authorType: 'stranger', authorId: null,
          title: parsed.title, content: parsed.content
        });
        await refresh();
        VP.toast('已刷新路人帖子');
      } catch (e) {
        VP.toast(e.message || '生成失败', true);
      } finally {
        st.refreshing = false;
        refreshBtn.disabled = false;
        refreshBtn.textContent = '刷新路人帖子';
      }
    };

    /* ---------- 右上角下拉菜单 ---------- */
    function closeMenu() {
      const m = view.querySelector('.f-pop-mask');
      if (m) m.remove();
    }
    function openMenu() {
      closeMenu();
      const mask = document.createElement('div');
      mask.className = 'f-pop-mask';
      mask.innerHTML = '<div class="f-pop">' +
        '<button class="f-pop-item" data-k="posts">我的帖子</button>' +
        '<button class="f-pop-item" data-k="comments">我的评论</button>' +
      '</div>';
      view.appendChild(mask);
      mask.onclick = (e) => {
        const b = e.target.closest('[data-k]');
        closeMenu();
        if (b) openMine(b.dataset.k);
      };
    }

    /* ---------- 我的帖子 / 我的评论 ---------- */
    async function openMine(kind) {
      if (!st.cfg) return;
      const isPosts = kind === 'posts';
      const items = isPosts ? st.posts.slice() : await VP.forum.listAllComments();

      const rows = items.map((it) => {
        if (isPosts) {
          const who = authorInfo(st, it.authorType, it.authorId, it.isAnonymous).name;
          return '<div class="f-mine-row">' +
            '<div class="f-mine-main">' +
              '<div class="f-mine-t">' + VP.esc(it.title || '无标题') + '</div>' +
              '<div class="f-mine-s">' + VP.esc(it.content || '') + '</div>' +
              '<div class="f-mine-meta">' + VP.esc(who) + ' · ' + VP.esc(boardNameOf(st.cfg, it.boardId)) + ' · ' + VP.esc(VP.fmtTime(it.createTime)) + '</div>' +
              '<div class="f-mine-ops">' +
                '<button class="f-mini" data-ep="' + VP.esc(it.id) + '">编辑</button>' +
                '<button class="f-mini danger" data-dp="' + VP.esc(it.id) + '">删除</button>' +
              '</div>' +
            '</div>' +
          '</div>';
        }
        const post = st.posts.find(p => p.id === it.postId);
        const cwho = authorInfo(st, it.authorType, it.authorId, it.isAnonymous).name;
        return '<div class="f-mine-row">' +
          '<div class="f-mine-main">' +
            '<div class="f-mine-s">' + VP.esc(it.content) + '</div>' +
            '<div class="f-mine-meta">' + VP.esc(cwho) + ' · 来自「' + VP.esc(post ? (post.title || '无标题') : '已删除的帖子') + '」· ' + VP.esc(VP.fmtTime(it.createTime)) + '</div>' +
            '<div class="f-mine-ops">' +
              '<button class="f-mini" data-ec="' + VP.esc(it.id) + '">编辑</button>' +
              '<button class="f-mini danger" data-dc="' + VP.esc(it.id) + '">删除</button>' +
            '</div>' +
          '</div>' +
        '</div>';
      }).join('');

      const mask = document.createElement('div');
      mask.className = 'f-mask';
      mask.innerHTML = '<div class="f-sheet">' +
        '<div class="f-sheet-hd"><span>' + (isPosts ? '我的帖子' : '我的评论') + '</span>' +
          '<button class="f-x" data-close aria-label="关闭">×</button></div>' +
        '<div class="f-sheet-bd">' + (rows || '<div class="empty" style="padding:34px 0">还没有内容</div>') + '</div>' +
      '</div>';
      view.appendChild(mask);

      const close = () => mask.remove();
      mask.onclick = (e) => {
        if (e.target === mask || e.target.closest('[data-close]')) close();
      };

      mask.querySelectorAll('[data-ep]').forEach((el) => {
        el.onclick = () => {
          const post = st.posts.find(p => p.id === el.dataset.ep);
          close();
          if (post) openCompose(post);
        };
      });
      mask.querySelectorAll('[data-dp]').forEach((el) => {
        el.onclick = () => {
          const id = el.dataset.dp;
          VP.confirmDanger('删除帖子', '帖子及其下全部评论会一起删除，不可恢复。', async () => {
            try {
              await VP.forum.deletePost(id);
              close();
              await refresh();
              VP.toast('帖子已删除');
            } catch (e) { VP.toast(e.message || '删除失败', true); }
          });
        };
      });
      mask.querySelectorAll('[data-ec]').forEach((el) => {
        el.onclick = async () => {
          const list = await VP.forum.listAllComments();
          const c = list.find(x => x.id === el.dataset.ec);
          if (!c) return;
          close();
          openEditComment(c, async () => { await refresh(); });
        };
      });
      mask.querySelectorAll('[data-dc]').forEach((el) => {
        el.onclick = () => {
          const id = el.dataset.dc;
          VP.confirmDanger('删除评论', '这条评论下的回复会一并删除，不可恢复。', async () => {
            try {
              await VP.forum.deleteComment(id);
              close();
              await refresh();
              VP.toast('评论已删除');
            } catch (e) { VP.toast(e.message || '删除失败', true); }
          });
        };
      });
    }

    /* ---------- 编辑评论（我的评论 → 编辑） ---------- */
    function openEditComment(c, done) {
      VP.alert({
        title: '编辑评论',
        html: '<textarea class="inp" id="fEditCmt" maxlength="500">' + VP.esc(c.content) + '</textarea>',
        okText: '保存',
        onOk: async () => {
          const el = document.getElementById('fEditCmt');
          const text = el ? el.value : '';
          try {
            await VP.forum.editComment(c.id, text);
            VP.toast('评论已更新');
            if (done) await done();
          } catch (e) { VP.toast(e.message || '保存失败', true); }
        }
      });
    }

    /* ---------- 发帖 / 编辑帖子弹窗 ---------- */
    function openCompose(edit) {
      if (!st.cfg) return;
      const draft = !edit ? st.cfg.draftPost : null;
      const firstBoard = st.boardId === 'all' ? st.cfg.boardList[0].boardId : st.boardId;
      const init = edit ? {
        boardId: edit.boardId, title: edit.title, content: edit.content,
        tagList: edit.tagList.slice(), isAnonymous: edit.isAnonymous,
        authorType: edit.authorType, authorId: edit.authorId
      } : draft ? {
        boardId: draft.boardId, title: draft.title, content: draft.content,
        tagList: draft.tagList.slice(), isAnonymous: draft.isAnonymous,
        authorType: draft.authorType, authorId: draft.authorId
      } : {
        boardId: firstBoard, title: '', content: '', tagList: [], isAnonymous: false,
        authorType: 'user', authorId: st.authorId
      };

      let boardId = st.cfg.boardList.some(b => b.boardId === init.boardId) ? init.boardId : firstBoard;
      let anon = !!init.isAnonymous;
      let authorType = init.authorType === 'chat' ? 'chat' : 'user';
      let authorId = st.roleMap[init.authorId] ? init.authorId : (st.roles.length ? st.roles[0].id : '');

      const mask = document.createElement('div');
      mask.className = 'f-mask';
      mask.innerHTML = '<div class="f-sheet f-compose">' +
        '<div class="f-sheet-hd"><span>' + (edit ? '编辑帖子' : '发帖') + '</span>' +
          '<button class="f-x" data-close aria-label="关闭">×</button></div>' +
        '<div class="f-sheet-bd">' +
          '<div class="f-lb">发帖身份</div>' +
          '<div class="f-radio-row">' +
            '<button class="f-radio' + (authorType === 'user' ? ' on' : '') + '" data-at="user">我自己发帖</button>' +
            '<button class="f-radio' + (authorType === 'chat' ? ' on' : '') + '" data-at="chat">指定Chat发帖</button>' +
          '</div>' +
          '<div class="f-lb">板块</div>' +
          '<div class="f-chips" id="fsBoards">' + st.cfg.boardList.map(b =>
            '<button class="f-board' + (b.boardId === boardId ? ' on' : '') + '" data-bb="' + VP.esc(b.boardId) + '">' + VP.esc(b.boardName) + '</button>'
          ).join('') + '</div>' +
          '<div class="f-lb">标题</div>' +
          '<input class="inp" id="fsTitle" maxlength="40" placeholder="给帖子起个标题">' +
          '<div class="f-lb">正文</div>' +
          '<textarea class="inp f-ta" id="fsBody" maxlength="2000" placeholder="写点什么…"></textarea>' +
          '<div class="f-lb">标签<span class="f-lb-tip">空格或逗号分隔，最多 5 个</span></div>' +
          '<input class="inp" id="fsTags" maxlength="60" placeholder="例如：日常 吐槽">' +
          '<div class="f-row">' +
            '<button class="f-id-btn" id="fsAuthor">发帖人<b></b> ›</button>' +
            '<button class="f-anon" id="fsAnon">匿名</button>' +
          '</div>' +
        '</div>' +
        '<div class="f-sheet-ft">' +
          '<button class="f-btn" data-close>取消</button>' +
          (edit ? '' : '<button class="f-btn" id="fsDraft">存草稿</button>') +
          '<button class="f-btn primary" id="fsPost">' + (edit ? '保存' : '发布') + '</button>' +
        '</div>' +
      '</div>';
      view.appendChild(mask);

      const titleEl = mask.querySelector('#fsTitle');
      const bodyEl = mask.querySelector('#fsBody');
      const tagsEl = mask.querySelector('#fsTags');
      const authorEl = mask.querySelector('#fsAuthor');
      const anonEl = mask.querySelector('#fsAnon');
      const radioEls = mask.querySelectorAll('[data-at]');

      titleEl.value = init.title || '';
      bodyEl.value = init.content || '';
      tagsEl.value = (init.tagList || []).join(' ');
      const syncAnon = () => { anonEl.classList.toggle('on', anon); anonEl.textContent = anon ? '匿名中' : '匿名'; };
      const syncAuthor = () => {
        if (authorType === 'user') {
          authorEl.innerHTML = '发帖人<b>我</b>';
          authorEl.disabled = true;
          return;
        }
        authorEl.disabled = false;
        const nm = st.roleMap[authorId] ? VP.store.displayName(st.roleMap[authorId]) : '未选择';
        authorEl.innerHTML = '发帖人<b>' + VP.esc(nm) + '</b> ›';
      };
      const syncRadios = () => {
        radioEls.forEach(x => x.classList.toggle('on', x.dataset.at === authorType));
        syncAuthor();
      };
      syncAnon();
      syncRadios();
      if (draft) VP.toast('已载入上次保存的草稿');

      const readForm = () => ({
        boardId,
        title: titleEl.value,
        content: bodyEl.value,
        tagList: normTags(tagsEl.value),
        isAnonymous: anon,
        authorType,
        authorId: authorType === 'chat' ? authorId : null
      });
      const isDirty = () => {
        const f = readForm();
        return f.boardId !== init.boardId || f.title.trim() !== (init.title || '').trim() ||
          f.content.trim() !== (init.content || '').trim() ||
          f.tagList.join('|') !== (init.tagList || []).join('|') || f.isAnonymous !== init.isAnonymous ||
          f.authorType !== (init.authorType === 'chat' ? 'chat' : 'user');
      };
      const close = () => mask.remove();
      const requestClose = () => {
        if (!isDirty()) { close(); return; }
        VP.confirm('放弃编辑？', '当前填写的内容不会保存（可用「存草稿」保留）。', close);
      };

      mask.querySelectorAll('[data-close]').forEach(el => { el.onclick = requestClose; });
      mask.onclick = (e) => { if (e.target === mask) requestClose(); };

      mask.querySelectorAll('[data-bb]').forEach((el) => {
        el.onclick = () => {
          boardId = el.dataset.bb;
          mask.querySelectorAll('[data-bb]').forEach(x => x.classList.toggle('on', x.dataset.bb === boardId));
        };
      });
      radioEls.forEach((el) => {
        el.onclick = () => {
          authorType = el.dataset.at === 'chat' ? 'chat' : 'user';
          if (authorType === 'chat' && !authorId && st.roles.length) authorId = st.roles[0].id;
          syncRadios();
        };
      });
      authorEl.onclick = () => {
        if (authorType === 'user') { VP.toast('当前为「我自己发帖」'); return; }
        if (!st.roles.length) { VP.toast('请先在通讯录添加联系人', true); return; }
        pickAuthor(st.roles, authorId, (id) => {
          authorId = id;
          writeAuthorId(id);
          syncAuthor();
        });
      };
      anonEl.onclick = () => { anon = !anon; syncAnon(); };

      const draftBtn = mask.querySelector('#fsDraft');
      if (draftBtn) {
        draftBtn.onclick = async () => {
          try {
            const saved = await VP.forum.saveDraft(readForm());
            if (!saved) { VP.toast('还没有可保存的内容', true); return; }
            close();
            VP.toast('草稿已保存');
          } catch (e) { VP.toast(e.message || '保存失败', true); }
        };
      }
      mask.querySelector('#fsPost').onclick = async (ev) => {
        const btn = ev.currentTarget;
        if (btn.disabled) return;
        const form = readForm();
        if (!form.title.trim() && !form.content.trim()) { VP.toast('标题和正文不能都为空', true); return; }
        if (form.authorType === 'chat' && !form.authorId) { VP.toast('请选择发帖 Chat', true); return; }
        btn.disabled = true;
        try {
          if (edit) {
            await VP.forum.editPost(edit.id, form);
            VP.toast('帖子已更新');
          } else {
            await VP.forum.createPost(form);
            await VP.forum.clearDraft();
            VP.toast('发布成功');
          }
          close();
          await refresh();
        } catch (e) {
          VP.toast(e.message || '操作失败', true);
        } finally {
          btn.disabled = false;
        }
      };
    }

    /* ---------- 绑定 ---------- */
    view.querySelector('#fNew').onclick = () => openCompose(null);
    view.querySelector('#fMore').onclick = (e) => { e.stopPropagation(); openMenu(); };

    VP.viewLife.on(view, searchEl, 'input', () => {
      st.q = searchEl.value.trim();
      drawList();
      VP.viewLife.timer(view, () => {
        st.search = searchEl.value.trim();
        VP.forum.saveFilter({ searchText: st.search }).catch(() => { });
      }, 400);
    });

    VP.viewLife.defer(view, async (ctx) => {
      try {
        await load();
      } catch (e) {
        listEl.innerHTML = '<div class="empty">论坛数据读取失败<br>请返回重试</div>';
        return;
      }
      if (ctx && ctx.cancelled) return;
      drawBoards();
      searchEl.value = st.search;
      drawList();
    }, 'forum.load');

    return view;
  }

  /* ================= 页面 2：帖子详情 ================= */
  function renderForumPost(params) {
    const view = VP.h('view');
    const st = {
      postId: (params && params.postId) || '',
      cfg: null, roleMap: {}, roles: [], authorId: '',
      meProfile: null, meName: '我',
      post: null, comments: [], anon: false, reply: null, commentAs: 'me',
      aiBusy: false
    };

    view.innerHTML =
      '<div class="nav f-nav">' +
        '<button class="back" data-back aria-label="返回">←</button>' +
        '<div class="title">帖子详情</div>' +
      '</div>' +
      '<div class="body f-body f-detail" id="fdBody"><div class="f-loading">加载中…</div></div>' +
      '<div class="f-cmt-bar" id="fdBar">' +
        '<div class="f-ai-row">' +
          '<button class="f-ai-btn" id="fdStrangerCmt">刷新路人评论</button>' +
          '<select class="f-ai-sel" id="fdChatSel" aria-label="Chat回复选项">' +
            '<option value="">Chat回复选项</option>' +
            '<option value="random">随机Chat回复本帖</option>' +
            '<option value="pick">指定Chat回复本帖</option>' +
          '</select>' +
        '</div>' +
        '<div class="f-reply-bar" id="fdReply" hidden></div>' +
        '<div class="f-cmt-id">' +
          '<button class="f-id-chip" id="fdId">身份</button>' +
          '<button class="f-anon-chip" id="fdAnon">匿名</button>' +
        '</div>' +
        '<div class="f-cmt-row">' +
          '<input class="inp f-cmt-inp" id="fdInput" maxlength="500" placeholder="写评论…">' +
          '<button class="f-send" id="fdSend">发送</button>' +
        '</div>' +
      '</div>';

    const body = view.querySelector('#fdBody');
    const input = view.querySelector('#fdInput');
    const sendBtn = view.querySelector('#fdSend');
    const idChip = view.querySelector('#fdId');
    const anonChip = view.querySelector('#fdAnon');
    const replyBar = view.querySelector('#fdReply');
    const strangerBtn = view.querySelector('#fdStrangerCmt');
    const chatSel = view.querySelector('#fdChatSel');

    function syncIdChip() {
      if (st.commentAs === 'me') { idChip.innerHTML = '以<b>我</b>评论'; return; }
      const r = st.roleMap[st.commentAs];
      idChip.innerHTML = r ? '以<b>' + VP.esc(VP.store.displayName(r)) + '</b>评论' : '选择身份';
    }
    function syncAnon() {
      anonChip.classList.toggle('on', st.anon);
      anonChip.textContent = st.anon ? '匿名中' : '匿名';
    }
    function setReply(target) {
      st.reply = target || null;
      if (!st.reply) {
        replyBar.hidden = true;
        replyBar.innerHTML = '';
        return;
      }
      replyBar.hidden = false;
      replyBar.innerHTML = '<span>回复 @' + VP.esc(st.reply.name) + '</span>' +
        '<button class="f-reply-x" id="fdReplyX" aria-label="取消回复">×</button>';
      replyBar.querySelector('#fdReplyX').onclick = () => setReply(null);
      try { input.focus(); } catch (e) { /* 忽略 */ }
    }
    function setBusy(on) {
      st.aiBusy = on;
      strangerBtn.disabled = on;
      chatSel.disabled = on;
      body.querySelectorAll('[data-ai]').forEach((b) => { b.disabled = on; });
    }

    function draw() {
      if (!st.post) {
        body.innerHTML = '<div class="empty">帖子不存在或已被删除<br>请返回论坛</div>';
        view.querySelector('#fdBar').hidden = true;
        return;
      }
      const p = st.post;
      const a = authorInfo(st, p.authorType, p.authorId, p.isAnonymous);
      const liked = !!st.authorId && p.likeList.indexOf(st.authorId) >= 0;
      const board = boardNameOf(st.cfg, p.boardId);
      body.innerHTML = '<div class="f-post">' +
          '<div class="f-c-hd">' + avatarHtml(st, a) + idTagHtml(a) +
            '<div class="f-c-meta">' +
              (a.name !== a.tag ? '<div class="f-c-name">' + VP.esc(a.name) + '</div>' : '') +
              '<div class="f-c-sub">' + (board ? VP.esc(board) + ' · ' : '') + VP.esc(VP.fmtFull(p.createTime)) + '</div>' +
            '</div>' +
          '</div>' +
          (p.title ? '<h2 class="f-post-title">' + VP.esc(p.title) + '</h2>' : '') +
          (p.content ? '<div class="f-post-body">' + VP.esc(p.content) + '</div>' : '') +
          (p.tagList.length ? '<div class="f-c-tags">' + p.tagList.map(t => '<span class="f-tag">#' + VP.esc(t) + '</span>').join('') + '</div>' : '') +
          '<div class="f-c-ft">' +
            '<button class="f-like' + (liked ? ' on' : '') + '" id="fdLike">' +
              (liked ? ICO_HEART_ON : ICO_HEART) + '<span>' + p.likeList.length + '</span></button>' +
            '<span class="f-stat">' + ICO_CMT + st.comments.length + '</span>' +
            '<span class="f-stat">' + ICO_EYE + p.viewCount + '</span>' +
          '</div>' +
        '</div>' +
        '<div class="f-cmt-sec">评论</div>' +
        '<div id="fdCmtList"></div>';
      view.querySelector('#fdLike').onclick = toggleLike;
      drawComments();
    }

    function drawComments() {
      const box = view.querySelector('#fdCmtList');
      if (!box) return;
      if (!st.comments.length) {
        box.innerHTML = '<div class="f-cmt-empty">还没有评论，来说两句</div>';
        return;
      }
      const byId = {};
      st.comments.forEach(c => { byId[c.id] = c; });
      const kids = {};
      const roots = [];
      st.comments.forEach((c) => {
        if (c.parentCommentId && byId[c.parentCommentId]) {
          (kids[c.parentCommentId] = kids[c.parentCommentId] || []).push(c);
        } else {
          roots.push(c);
        }
      });

      const item = (c, depth) => {
        const a = authorInfo(st, c.authorType, c.authorId, c.isAnonymous);
        const parent = c.parentCommentId && byId[c.parentCommentId] ? byId[c.parentCommentId] : null;
        const toName = parent ? authorInfo(st, parent.authorType, parent.authorId, parent.isAnonymous).name : '';
        const mine = c.authorType === 'user' || (c.authorType === 'chat' && c.authorId === st.commentAs);
        const childHtml = (kids[c.id] || []).map(x => item(x, Math.min(depth + 1, 2))).join('');
        const aiBtn = c.authorType === 'user'
          ? '<div class="f-cmt-ai"><button class="f-cmt-op ai" data-ai="' + VP.esc(c.id) + '"' + (st.aiBusy ? ' disabled' : '') + '>刷新AI回复此评论</button></div>'
          : '';
        return '<div class="f-cmt' + (depth ? ' d' + depth : '') + '">' +
          '<div class="f-cmt-hd">' + avatarHtml(st, a, 'f-av-xs') + idTagHtml(a) +
            (a.name !== a.tag ? '<span class="f-cmt-name">' + VP.esc(a.name) + '</span>' : '') +
            '<span class="f-cmt-time">' + VP.esc(VP.fmtTime(c.createTime)) + '</span>' +
          '</div>' +
          '<div class="f-cmt-tx">' + (toName ? '<span class="f-cmt-to">回复 @' + VP.esc(toName) + '：</span>' : '') + VP.esc(c.content) + '</div>' +
          '<div class="f-cmt-ops">' +
            '<button class="f-cmt-op" data-reply="' + VP.esc(c.id) + '">回复</button>' +
            (mine ? '<button class="f-cmt-op" data-edit="' + VP.esc(c.id) + '">编辑</button>' +
              '<button class="f-cmt-op danger" data-del="' + VP.esc(c.id) + '">删除</button>' : '') +
          '</div>' +
          aiBtn +
          childHtml +
        '</div>';
      };

      box.innerHTML = roots.map(c => item(c, 0)).join('');

      box.querySelectorAll('[data-reply]').forEach((el) => {
        el.onclick = () => {
          const c = byId[el.dataset.reply];
          if (!c) return;
          setReply({ id: c.id, name: authorInfo(st, c.authorType, c.authorId, c.isAnonymous).name });
        };
      });
      box.querySelectorAll('[data-edit]').forEach((el) => {
        el.onclick = () => {
          const c = byId[el.dataset.edit];
          if (!c) return;
          VP.alert({
            title: '编辑评论',
            html: '<textarea class="inp" maxlength="500" id="fdEditCmt">' + VP.esc(c.content) + '</textarea>',
            okText: '保存',
            onOk: async () => {
              const t = document.getElementById('fdEditCmt');
              try {
                await VP.forum.editComment(c.id, t ? t.value : '');
                await refreshComments();
                VP.toast('评论已更新');
              } catch (e) { VP.toast(e.message || '保存失败', true); }
            }
          });
        };
      });
      box.querySelectorAll('[data-del]').forEach((el) => {
        el.onclick = () => {
          const id = el.dataset.del;
          VP.confirmDanger('删除评论', '这条评论下的回复会一并删除，不可恢复。', async () => {
            try {
              await VP.forum.deleteComment(id);
              await refreshComments();
              VP.toast('评论已删除');
            } catch (e) { VP.toast(e.message || '删除失败', true); }
          });
        };
      });
      box.querySelectorAll('[data-ai]').forEach((el) => {
        el.onclick = () => {
          const c = byId[el.dataset.ai];
          if (c) openAiReplyOptions(c);
        };
      });
    }

    async function refreshComments() {
      st.comments = await VP.forum.listComments(st.postId);
      const p = await VP.forum.getPost(st.postId);
      if (p) st.post = p;
      draw();
    }

    async function toggleLike() {
      if (!st.authorId) { VP.toast('请先在通讯录添加联系人', true); return; }
      try {
        await VP.forum.likePost(st.postId, st.authorId);
        const p = await VP.forum.getPost(st.postId);
        if (p) st.post = p;
        draw();
      } catch (e) { VP.toast(e.message || '操作失败', true); }
    }

    /* ---------- 随机 / 指定 Chat 生成评论 ---------- */
    function randomRole() {
      if (!st.roles.length) return null;
      return st.roles[Math.floor(Math.random() * st.roles.length)];
    }
    async function aiChatComment(role, parent) {
      if (st.aiBusy) return;
      if (!role) { VP.toast('暂无可用 Chat', true); return; }
      if (!st.post) return;
      setBusy(true);
      VP.toast('正在生成评论…');
      try {
        const text = await genChatComment(role, st.post, parent, st.meName);
        await VP.forum.addComment({
          postId: st.postId,
          parentCommentId: parent ? parent.id : null,
          authorType: 'chat',
          authorId: role.id,
          content: text
        });
        await refreshComments();
        body.scrollTop = body.scrollHeight;
        VP.toast('已发布');
      } catch (e) {
        VP.toast(e.message || '生成失败', true);
      } finally {
        setBusy(false);
      }
    }
    function pickChatThen(cb) {
      if (!st.roles.length) { VP.toast('请先在通讯录添加联系人', true); return; }
      pickAuthor(st.roles, '', (id) => {
        const role = st.roleMap[id];
        if (role) cb(role);
      }, { title: '选择 Chat' });
    }

    /* ---------- 单条我的评论：刷新AI回复 ---------- */
    function openAiReplyOptions(comment) {
      const mask = document.createElement('div');
      mask.className = 'f-mask';
      mask.innerHTML = '<div class="f-sheet f-ai-sheet">' +
        '<div class="f-sheet-hd"><span>AI 回复此评论</span>' +
          '<button class="f-x" data-close aria-label="关闭">×</button></div>' +
        '<div class="f-sheet-bd">' +
          '<button class="f-pop-item" data-k="random">随机Chat</button>' +
          '<button class="f-pop-item" data-k="pick">指定Chat</button>' +
        '</div>' +
        '<div class="f-sheet-ft"><button class="f-btn" data-close>取消</button></div>' +
      '</div>';
      view.appendChild(mask);
      const close = () => mask.remove();
      mask.onclick = (e) => {
        if (e.target === mask || e.target.closest('[data-close]')) close();
      };
      mask.querySelectorAll('[data-k]').forEach((el) => {
        el.onclick = () => {
          const k = el.dataset.k;
          close();
          if (k === 'random') {
            aiChatComment(randomRole(), comment);
          } else {
            pickChatThen((role) => aiChatComment(role, comment));
          }
        };
      });
    }

    /* ---------- 刷新路人评论 ---------- */
    strangerBtn.onclick = async () => {
      if (st.aiBusy || !st.post) return;
      setBusy(true);
      VP.toast('正在生成路人评论…');
      try {
        const text = await genStrangerComment(st.post);
        await VP.forum.addComment({
          postId: st.postId,
          parentCommentId: null,
          authorType: 'stranger',
          authorId: null,
          content: text
        });
        await refreshComments();
        body.scrollTop = body.scrollHeight;
        VP.toast('已刷新路人评论');
      } catch (e) {
        VP.toast(e.message || '生成失败', true);
      } finally {
        setBusy(false);
      }
    };

    /* ---------- Chat 回复选项 ---------- */
    chatSel.onchange = () => {
      const v = chatSel.value;
      chatSel.value = '';
      if (!v) return;
      if (v === 'random') {
        aiChatComment(randomRole(), null);
      } else if (v === 'pick') {
        pickChatThen((role) => aiChatComment(role, null));
      }
    };

    async function send() {
      if (!st.post) return;
      const text = input.value.trim();
      if (!text) { VP.toast('请先写点内容', true); return; }
      if (sendBtn.disabled) return;
      sendBtn.disabled = true;
      try {
        await VP.forum.addComment({
          postId: st.postId,
          parentCommentId: st.reply ? st.reply.id : null,
          authorType: st.commentAs === 'me' ? 'user' : 'chat',
          authorId: st.commentAs === 'me' ? null : st.commentAs,
          content: text,
          isAnonymous: st.anon
        });
        input.value = '';
        setReply(null);
        await refreshComments();
        body.scrollTop = body.scrollHeight;
        VP.toast('评论已发布');
      } catch (e) {
        VP.toast(e.message || '发布失败', true);
      } finally {
        sendBtn.disabled = false;
      }
    }

    sendBtn.onclick = send;
    VP.viewLife.on(view, input, 'keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
    });
    idChip.onclick = () => {
      pickAuthor(st.roles, st.commentAs, (id) => {
        st.commentAs = id;
        syncIdChip();
        drawComments();
      }, { allowMe: true, title: '选择评论身份' });
    };
    anonChip.onclick = () => { st.anon = !st.anon; syncAnon(); };

    VP.viewLife.defer(view, async (ctx) => {
      try {
        st.cfg = await VP.forum.getForumConfig();
        st.roles = await VP.store.listRoles();
        st.roleMap = roleMapOf(st.roles);
        st.authorId = resolveAuthorId(st.roleMap, st.roles);
        st.meProfile = await loadMe();
        st.meName = meNameOf(st.meProfile);
        st.post = await VP.forum.getPost(st.postId, { bumpView: true });
        st.comments = st.post ? await VP.forum.listComments(st.postId) : [];
      } catch (e) {
        body.innerHTML = '<div class="empty">帖子读取失败<br>请返回重试</div>';
        return;
      }
      if (ctx && ctx.cancelled) return;
      syncIdChip();
      syncAnon();
      draw();
    }, 'forumPost.load');

    return view;
  }

  VP.registerView('forum', renderForum);
  VP.registerView('forumPost', renderForumPost);
})();
