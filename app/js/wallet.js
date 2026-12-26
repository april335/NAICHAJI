/* ===== wallet.js · 双钱包（Chat 收益余额 + 自有余额） =====
   两套独立资金池，互不互通、与恋恋金币 loveCoin / loveCoinLog 完全隔离：
   - chatWalletAccount：仅角色发红包/转账、用户领取时入账（walletSource='chatWallet'）
   - selfWalletAccount：仅用户在「钱包」页「设置余额」调整（walletSource='selfWallet'）
   - walletLogs：两池共用一张流水表，按 walletSource 区分；只追加不修改，支持软删除隐藏（deletedAt）但不物理删除
   流水枚举：direction = 收入/支出/调整；type = redpacket/transfer/gift/manual/other；amount 恒为正数。
   沙盒角色（role.sandbox）的钱款卡片仍正常显示，但不入正式钱包、不写流水（收支两侧均隔离）。
   不涉及任何充值/提现真实渠道；不允许余额变负（支出前置余额校验）。 */
VP.wallet = (() => {
  const CHAT_ID = 'chatWallet';
  const SELF_ID = 'selfWallet';

  /* ---- 账户读写（降级由 VP.db 统一处理） ---- */
  async function getAccount(table, id) {
    let row = await VP.db.get(table, id);
    if (!row) {
      row = { id, balance: 0, updateTime: VP.now() };
      await VP.db.put(table, row);
    }
    return row;
  }
  async function getChat() { return getAccount('chatWalletAccount', CHAT_ID); }
  async function getSelf() { return getAccount('selfWalletAccount', SELF_ID); }

  async function getBalances() {
    const [c, s] = await Promise.all([getChat(), getSelf()]);
    return { chatWallet: Number(c.balance) || 0, selfWallet: Number(s.balance) || 0 };
  }

  async function writeBalance(table, id, balance) {
    const now = VP.now();
    await VP.db.put(table, { id, balance, updateTime: now });
    return balance;
  }

  async function appendLog(entry) {
    const now = VP.now();
    const log = Object.assign({ id: VP.uuid(), time: now, createTime: now }, entry);
    await VP.db.put('walletLogs', log);
    return log;
  }

  /* 角色名快照：按 charId 取当前名；失败回退空串（改名不影响历史流水里的快照） */
  async function charSnapshot(charId) {
    if (!charId) return { charId: '', charName: '' };
    try {
      const r = await VP.store.getRole(charId);
      return { charId, charName: r && r.name ? String(r.name) : '' };
    } catch (e) { return { charId, charName: '' }; }
  }

  /* ---- 角色入账（用户领取角色发的红包/转账） ---- */
  async function addIncome(opts) {
    const amount = Number(opts.amount) > 0 ? Number(opts.amount) : 0;
    if (amount <= 0) return null;
    if (opts.charId) {
      const r = await VP.store.getRole(opts.charId).catch(() => null);
      if (r && r.sandbox) return null;            // 沙盒不入正式钱包
    }
    const acc = await getChat();
    const bal = Number(acc.balance) || 0;
    const newBal = bal + amount;
    await writeBalance('chatWalletAccount', CHAT_ID, newBal);
    const snap = await charSnapshot(opts.charId);
    return appendLog({
      direction: '收入', amount, type: opts.type || 'other',
      walletSource: 'chatWallet',
      charId: snap.charId, charName: snap.charName,
      refId: String(opts.refId || ''),
      note: String(opts.note || ''),
      balanceAfter: newBal
    });
  }

  /* ---- 用户调整自有余额（设置余额）：direction='调整'，amount 记变动绝对值 ---- */
  async function setSelfBalance(newBalance, note) {
    newBalance = Number(newBalance);
    if (!isFinite(newBalance) || newBalance < 0) throw new Error('余额不能为负');
    const acc = await getSelf();
    const old = Number(acc.balance) || 0;
    const diff = Math.round((newBalance - old) * 100) / 100;
    await writeBalance('selfWalletAccount', SELF_ID, newBalance);
    if (diff === 0) return null;                       // 余额未变：amount 须为正数，不生成流水
    const fmt = (n) => '¥' + (Number(n) || 0).toFixed(2);
    return appendLog({
      direction: '调整', amount: Math.abs(diff),
      type: 'manual',
      walletSource: 'selfWallet',
      charId: '', charName: '',
      refId: '',
      note: String(note || '设置余额') + `（${fmt(old)} → ${fmt(newBalance)}）`,
      balanceAfter: newBalance
    });
  }

  /* ---- 用户消费（发红包/转账/礼物）：从指定资金池扣减 ---- */
  async function spend(opts) {
    const amount = Number(opts.amount) > 0 ? Number(opts.amount) : 0;
    if (amount <= 0) return null;
    const source = opts.source === 'selfWallet' ? 'selfWallet' : 'chatWallet';
    const table = source === 'selfWallet' ? 'selfWalletAccount' : 'chatWalletAccount';
    const id = source === 'selfWallet' ? SELF_ID : CHAT_ID;
    const acc = await getAccount(table, id);
    const bal = Number(acc.balance) || 0;
    if (bal < amount) throw new Error('该资金池余额不足，请更换来源或调整金额');
    const newBal = bal - amount;
    await writeBalance(table, id, newBal);
    const snap = await charSnapshot(opts.charId);
    return appendLog({
      direction: '支出', amount, type: opts.type || 'other',
      walletSource: source,
      charId: snap.charId, charName: snap.charName,
      refId: String(opts.refId || ''),
      note: String(opts.note || ''),
      balanceAfter: newBal
    });
  }

  /* ---- 资金选择弹窗：提交红包/转账/礼物前调用，校验余额 ≥ 金额 ---- */
  function pickSource(opts) {
    return new Promise((resolve, reject) => {
      if (typeof document === 'undefined' || !document.body) { reject(new Error('无法显示选择框')); return; }
      const amount = Number(opts.amount) > 0 ? Number(opts.amount) : 0;
      if (amount <= 0) { resolve('selfWallet'); return; }   // 金额为 0 无需选择
      const balP = getBalances();
      balP.then(bals => {
        if (document.getElementById('walletPickMask')) { reject(new Error('已打开')); return; }
        let chosen = 'chatWallet';
        const fmt = (n) => '¥' + (Number(n) || 0).toFixed(2);
        const mask = document.createElement('div');
        mask.className = 'wallet-pick-mask';
        mask.id = 'walletPickMask';

        const close = () => {
          document.removeEventListener('keydown', onKey, true);
          if (mask.parentNode) mask.parentNode.removeChild(mask);
        };
        const onKey = (e) => { if (e && (e.key === 'Escape' || e.keyCode === 27)) { close(); reject(new Error('已取消')); } };

        const build = () => {
          mask.innerHTML =
            `<div class="wallet-pick">` +
            `<div class="wp-hd">${VP.esc(opts.title || '选择支付方式')}</div>` +
            `<div class="wp-amt">需支付 ${fmt(amount)}</div>` +
            `<label class="wp-opt${chosen === 'chatWallet' ? ' is-on' : ''}" data-src="chatWallet">` +
              `<span class="wp-radio"></span>` +
              `<span class="wp-name">Chat 收益余额 <i class="wp-tag">Chat收益</i></span>` +
              `<span class="wp-bal">${fmt(bals.chatWallet)}</span>` +
            `</label>` +
            `<label class="wp-opt${chosen === 'selfWallet' ? ' is-on' : ''}" data-src="selfWallet">` +
              `<span class="wp-radio"></span>` +
              `<span class="wp-name">自有余额 <i class="wp-tag">自有资金</i></span>` +
              `<span class="wp-bal">${fmt(bals.selfWallet)}</span>` +
            `</label>` +
            `<div class="wp-err" id="wpErr"></div>` +
            `<div class="wp-actions">` +
              `<button type="button" class="wp-cancel" id="wpCancel">取消</button>` +
              `<button type="button" class="wp-ok" id="wpOk">确认支付</button>` +
            `</div>` +
            `</div>`;
          mask.querySelectorAll('.wp-opt').forEach(l => {
            l.onclick = () => {
              chosen = l.dataset.src;
              mask.querySelectorAll('.wp-opt').forEach(x => x.classList.toggle('is-on', x.dataset.src === chosen));
              const err = mask.querySelector('#wpErr'); if (err) err.textContent = '';
            };
          });
          mask.querySelector('#wpCancel').onclick = () => { close(); reject(new Error('已取消')); };
          mask.querySelector('#wpOk').onclick = () => {
            const bal = chosen === 'chatWallet' ? bals.chatWallet : bals.selfWallet;
            if (Number(bal) < amount) {
              const err = mask.querySelector('#wpErr');
              if (err) err.textContent = '该资金池余额不足，请更换来源或调整金额';
              return;
            }
            close();
            resolve(chosen);
          };
        };

        mask.addEventListener('click', (e) => { if (e.target === mask) { close(); reject(new Error('已取消')); } });
        build();
        document.addEventListener('keydown', onKey, true);
        document.body.appendChild(mask);
      }).catch(reject);
    });
  }

  /* ---- 流水查询 ---- */
  async function listLogs(filter) {
    let rows = await VP.db.getAll('walletLogs');
    if (!Array.isArray(rows)) rows = [];
    if (filter === 'chatWallet' || filter === 'selfWallet') rows = rows.filter(r => r.walletSource === filter);
    rows = rows.filter(r => !r.deletedAt);          // 软删除隐藏，不物理删除
    rows.sort((a, b) => (b.time || 0) - (a.time || 0));
    return rows;
  }
  async function getLog(id) { return VP.db.get('walletLogs', id); }
  async function softDelete(id) {
    const row = await VP.db.get('walletLogs', id);
    if (!row) return;
    row.deletedAt = VP.now();
    await VP.db.put('walletLogs', row);
  }

  const TYPE_LABEL = {
    redpacket: '红包', transfer: '转账', gift: '礼物', manual: '余额调整', other: '其他'
  };
  return {
    getBalances, addIncome, setSelfBalance, spend, pickSource,
    listLogs, getLog, softDelete,
    SOURCE_LABEL: { chatWallet: 'Chat 收益', selfWallet: '自有资金' },
    TYPE_LABEL
  };
})();
