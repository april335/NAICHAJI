/* 语音 / 通话 / 权限设置 专项验收 */
const { launch, sleep } = require('./_cdp');

(async () => {
  const p = await launch({ w: 391, h: 824 });
  await p.send('Page.navigate', { url: 'http://127.0.0.1:8412/index.html?_=' + Date.now() });
  for (let i = 0; i < 80; i++) {
    if (await p.ev("!!(window.VP && VP.voice && VP.voicePerm && VP.voiceModels && VP.currentView)") === true) break;
    await sleep(200);
  }
  await sleep(500);

  const report = await p.ev(`(async()=>{
    const out = {};
    const err = (k, e) => { out[k] = { ok: false, error: String(e && e.stack || e).slice(0, 300) }; };
    try { out.db = { version: VP.db.dbVersion || 26, hasCallLogs: VP.db.tables.indexOf('callLogs') >= 0, backup: VP.db.backupVersion }; } catch (e) { err('db', e); }
    try { out.perm = await VP.voicePerm.get(); out.secure = VP.voicePerm.isSecure(); out.state = VP.voicePerm.state('mic'); } catch (e) { err('perm', e); }
    try { out.models = await VP.voiceModels.getConfig(); out.reg = { asr: VP.voiceModels.MODELS.asr.length, tts: VP.voiceModels.MODELS.tts.length, s2s: VP.voiceModels.MODELS.s2s.length }; } catch (e) { err('models', e); }
    try {
      out.tone = {
        calm: VP.voice.acousticTone({ avgRms: 0.02, peakRms: 0.05, loudnessTrend: 0, speechRate: '平稳', pauseRatio: 0.1, pitchTrend: '平稳' }).label,
        excited: VP.voice.acousticTone({ avgRms: 0.2, peakRms: 0.4, loudnessTrend: 0.1, speechRate: '急促', pauseRatio: 0.1, pitchTrend: '偏高' }).label,
        hesitant: VP.voice.acousticTone({ avgRms: 0.02, peakRms: 0.05, loudnessTrend: 0, speechRate: '缓慢', pauseRatio: 0.6, pitchTrend: '平稳' }).label
      };
      out.analyze = VP.voice.analyzeSamples([0.01, -0.02, 0.015, -0.01, 0.02, -0.015], 1.2);
    } catch (e) { err('tone', e); }
    try {
      const html = VP.voice.voiceBubbleHtml({
        id: 'm1', senderType: 'user', content: '今天过得怎么样？', kind: 'voice',
        voice: { mediaId: 'media:a123', durationSec: 6, transcript: '今天过得怎么样？',
          tone: { label: '温柔', intensity: '低', basis: 'fusion' }, asr: 'browser' }
      }, true);
      out.bubble = { hasPlay: html.indexOf('data-vplay') >= 0, hasTone: html.indexOf('温柔') >= 0, hasTrans: html.indexOf('今天过得怎么样') >= 0, hasSrc: html.indexOf('浏览器识别') >= 0 };
    } catch (e) { err('bubble', e); }
    /* 手补文字路径：不触达网络与真实消息表 */
    try {
      const origPrep = VP.flow.prepareUserMessage;
      const origSave = VP.media.saveAudio;
      VP.flow.prepareUserMessage = async (rid, text, opts) => ({
        ok: true, userMsg: { id: 'u_test', content: text, kind: opts.meta.kind, voice: opts.meta.voice },
        session: { id: 's_test', aiRoleId: rid, space: opts.space || 'main' }, role: { id: rid }
      });
      VP.media.saveAudio = async () => 'media:a_testhash';
      const prep = await VP.voice.prepareVoice('r_test', { size: 100, type: 'audio/webm' }, {
        overrideText: '手补的一句话', durationSec: 3, acoustic: { avgRms: 0.02 }, space: 'alt'
      });
      VP.flow.prepareUserMessage = origPrep; VP.media.saveAudio = origSave;
      out.manual = { ok: prep.ok, text: prep.userMsg && prep.userMsg.content, kind: prep.userMsg && prep.userMsg.kind,
        asr: prep.asr, hasToneHint: !!prep.toneHint, space: prep.session && prep.session.space };
    } catch (e) { err('manual', e); }
    /* 备份默认剥离音频 */
    try {
      const orig = VP.db.getAll;
      VP.db.getAll = async (t) => (t === 'mediaAssets'
        ? [{ id: 'a_img', kind: 'image', mime: 'image/jpeg', dataUrl: 'data:image/jpeg;base64,AAA' },
           { id: 'a_aud', kind: 'audio', mime: 'audio/webm', dataUrl: 'data:audio/webm;base64,BBB' }]
        : orig(t));
      const b1 = await VP.db.exportBackup({});
      const b2 = await VP.db.exportBackup({ includeVoice: true });
      VP.db.getAll = orig;
      out.backup = {
        defaultAudio: (b1.data.mediaAssets || []).filter(x => x.kind === 'audio').length,
        defaultImage: (b1.data.mediaAssets || []).filter(x => x.kind === 'image').length,
        withVoiceAudio: (b2.data.mediaAssets || []).filter(x => x.kind === 'audio').length,
        keyStripped: b1.keysIncluded === false, voiceFlag: b1.voiceIncluded === false
      };
    } catch (e) { err('backup', e); }
    return out;
  })()`);

  let pass = 0, fail = 0;
  const check = (name, ok, detail) => {
    ok ? pass++ : fail++;
    console.log(`${ok ? 'PASS' : 'FAIL'} ${name}` + (detail !== undefined ? '  ' + JSON.stringify(detail) : ''));
  };
  console.log('=== 语音/通话/权限 专项验收 ===');
  const db = report.db || {};
  check('DB v26 + callLogs + 2.2.0', db.version === 26 && db.hasCallLogs && db.backup === '2.2.0', db);
  const perm = report.perm || {};
  check('默认权限保守', perm.mic === 'ask' && perm.camera === 'off' && perm.speaker === true && perm.autoAnswer === false && perm.toneTag === true && perm.voiceInBackup === false, perm);
  const m = report.models || {};
  check('零 Key 默认模型链 + S2S 关闭', Array.isArray(m.asr) && m.asr[0] === 'browser/speech-recognition' && Array.isArray(m.tts) && m.tts[0] === 'browser/speech-synthesis' && m.s2s === 'off', m);
  check('模型注册表', report.reg && report.reg.asr >= 4 && report.reg.tts >= 4 && report.reg.s2s === 1, report.reg);
  const t = report.tone || {};
  check('声学语气映射', t.calm && t.excited === '激动' && t.hesitant === '犹豫', t);
  check('声学特征提取', report.analyze && typeof report.analyze.avgRms === 'number' && !!report.analyze.speechRate, report.analyze);
  check('语音气泡渲染', report.bubble && report.bubble.hasPlay && report.bubble.hasTone && report.bubble.hasTrans && report.bubble.hasSrc, report.bubble);
  check('手补文字两阶段入场', report.manual && report.manual.ok && report.manual.text === '手补的一句话' && report.manual.kind === 'voice' && report.manual.asr === 'manual' && report.manual.hasToneHint && report.manual.space === 'alt', report.manual);
  check('备份默认剥离音频、可选包含', report.backup && report.backup.defaultAudio === 0 && report.backup.defaultImage === 1 && report.backup.withVoiceAudio === 1 && report.backup.keyStripped && report.backup.voiceFlag, report.backup);

  /* 新视图渲染冒烟 */
  const views = ['voiceSettings', 'voiceModels', 'voiceVoice', 'voicePermStatus', 'callLogs', 'call'];
  for (const v of views) {
    const r = await p.ev(`(async()=>{ try { VP.registerView && null; const fn = (VP._views||{})[${JSON.stringify(v)}]; if (!fn) return 'NO_VIEW'; const el = await fn({}); return el && el.className ? 'OK' : 'BAD'; } catch(e) { return 'ERR:'+String(e&&e.message||e); } })()`);
    check('视图 ' + v, r === 'OK', r === 'OK' ? undefined : r);
  }
  const errs = (p.errors || []).filter(x => !/chrome-extension:\/\//.test(String(x)));
  check('控制台 0 项目错误', errs.length === 0, errs.slice(0, 3));
  console.log(`RESULT pass=${pass} fail=${fail}`);
  await p.close();
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
