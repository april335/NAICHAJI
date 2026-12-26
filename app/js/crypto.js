/* ===== crypto.js · 轻量本地编码（Base64 + 异或），零环境依赖 =====
 * 背景：window.crypto.subtle 只在安全上下文（HTTPS / localhost）可用；
 *      file://、WebView 自定义协议、http://局域网 IP 等环境下为 undefined，
 *      旧版 AES-GCM 会抛 "generateKey undefined"，导致 API Key 存不了也读不出。
 * 方案：纯 JS 实现 UTF-8 / Base64 / 异或，只调用 Math.random，不依赖任何 Web API。
 * 格式：vp1: + base64([k, ...xor(payload)])，payload = [0x56,0x50, ...utf8(plain)]
 * 注意：这是「避免 Key 明文直接落库」的混淆，不是密码学强度加密，
 *      请勿在公用设备上存放高价值 Key。
 * 兼容：旧版 "b64(iv).b64(cipher)" 仍可读取（需环境提供 subtle），启动时自动迁移为新格式。
 */
VP.crypto = (() => {
  const PREFIX = 'vp1:';
  const LEGACY_KEY_LS = 'VP_ENC_KEY';
  const MAGIC = [0x56, 0x50]; // "VP"，用于校验解码结果
  const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const MASK = (() => {
    const s = 'mianmianji.local.key.obfuscation.2026';
    const a = [];
    for (let i = 0; i < s.length; i++) a.push(s.charCodeAt(i) & 0xff);
    return a;
  })();

  /* ---------- 纯 JS Base64（不依赖 btoa / atob） ---------- */
  function b64(bytes) {
    let out = '';
    for (let i = 0; i < bytes.length; i += 3) {
      const a = bytes[i];
      const b = i + 1 < bytes.length ? bytes[i + 1] : null;
      const c = i + 2 < bytes.length ? bytes[i + 2] : null;
      out += B64[a >> 2];
      out += B64[((a & 3) << 4) | (b === null ? 0 : b >> 4)];
      out += b === null ? '=' : B64[((b & 15) << 2) | (c === null ? 0 : c >> 6)];
      out += c === null ? '=' : B64[c & 63];
    }
    return out;
  }
  function unb64(str) {
    const out = [];
    const s = String(str).replace(/[^A-Za-z0-9+/]/g, '');
    for (let i = 0; i < s.length; i += 4) {
      const a = B64.indexOf(s[i]);
      const b = B64.indexOf(s[i + 1]);
      const c = B64.indexOf(s[i + 2]);
      const d = B64.indexOf(s[i + 3]);
      if (a < 0 || b < 0) break;
      out.push(((a << 2) | (b >> 4)) & 0xff);
      if (c >= 0) out.push((((b & 15) << 4) | (c >> 2)) & 0xff);
      if (d >= 0) out.push((((c & 3) << 6) | d) & 0xff);
    }
    return out;
  }

  /* ---------- 纯 JS UTF-8（不依赖 TextEncoder / TextDecoder） ---------- */
  function utf8Encode(str) {
    const out = [];
    for (let i = 0; i < str.length; i++) {
      let c = str.charCodeAt(i);
      if (c >= 0xD800 && c <= 0xDBFF && i + 1 < str.length) {
        const c2 = str.charCodeAt(i + 1);
        if (c2 >= 0xDC00 && c2 <= 0xDFFF) {
          c = 0x10000 + ((c - 0xD800) << 10) + (c2 - 0xDC00);
          i++;
        }
      }
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xC0 | (c >> 6), 0x80 | (c & 63));
      else if (c < 0x10000) out.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
      else out.push(0xF0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    }
    return out;
  }
  function utf8Decode(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length;) {
      const b = bytes[i];
      let c, n;
      if (b < 0x80) { c = b; n = 1; }
      else if ((b & 0xE0) === 0xC0) { c = b & 0x1F; n = 2; }
      else if ((b & 0xF0) === 0xE0) { c = b & 0x0F; n = 3; }
      else if ((b & 0xF8) === 0xF0) { c = b & 0x07; n = 4; }
      else { i++; continue; }
      if (i + n > bytes.length) break;
      for (let j = 1; j < n; j++) c = (c << 6) | (bytes[i + j] & 0x3F);
      i += n;
      if (c > 0xFFFF) {
        c -= 0x10000;
        s += String.fromCharCode(0xD800 + (c >> 10), 0xDC00 + (c & 0x3FF));
      } else s += String.fromCharCode(c);
    }
    return s;
  }

  /* ---------- 异或混淆：每次随机一个 k，同一明文密文也不同 ---------- */
  function xorTransform(bytes, k) {
    const out = [];
    for (let i = 0; i < bytes.length; i++) {
      out.push((bytes[i] ^ MASK[i % MASK.length] ^ k ^ ((i * 7) & 0xff)) & 0xff);
    }
    return out;
  }

  function isCurrent(cipher) {
    return typeof cipher === 'string' && cipher.indexOf(PREFIX) === 0;
  }
  function isLegacy(cipher) {
    const parts = String(cipher).split('.');
    if (parts.length !== 2 || !parts[0] || !parts[1]) return false;
    return unb64(parts[0]).length === 12; // 旧版 AES-GCM 的 iv 固定 12 字节
  }

  /* ---------- 旧版 AES-GCM 密文读取（仅在环境支持时；不可读返回 null） ---------- */
  async function decryptLegacy(cipher) {
    try {
      const g = (typeof globalThis !== 'undefined') ? globalThis
        : (typeof window !== 'undefined' ? window : {});
      const sub = g.crypto && g.crypto.subtle;
      if (!sub || typeof sub.importKey !== 'function') return null;
      let saved = null;
      try { saved = g.localStorage && g.localStorage.getItem(LEGACY_KEY_LS); }
      catch (e) { return null; }
      if (!saved) return null;
      const parts = String(cipher).split('.');
      const key = await sub.importKey('raw', Uint8Array.from(unb64(saved)), 'AES-GCM', false, ['decrypt']);
      const dec = await sub.decrypt(
        { name: 'AES-GCM', iv: Uint8Array.from(unb64(parts[0])) },
        key, Uint8Array.from(unb64(parts[1]))
      );
      return utf8Decode(Array.prototype.slice.call(new Uint8Array(dec)));
    } catch (e) { return null; }
  }

  /* ---------- 对外接口：保持 async，兼容所有 await VP.crypto.* 调用点 ---------- */
  async function encrypt(plain) {
    if (plain == null || plain === '') return '';
    const payload = MAGIC.concat(utf8Encode(String(plain)));
    const k = Math.floor(Math.random() * 256);
    return PREFIX + b64([k].concat(xorTransform(payload, k)));
  }

  async function decrypt(cipher) {
    if (!cipher) return '';
    const s = String(cipher);
    if (isCurrent(s)) {
      try {
        const bytes = unb64(s.slice(PREFIX.length));
        if (bytes.length < 3) return null;
        const payload = xorTransform(bytes.slice(1), bytes[0]);
        if (payload[0] !== MAGIC[0] || payload[1] !== MAGIC[1]) return null;
        return utf8Decode(payload.slice(2));
      } catch (e) { return null; }
    }
    if (isLegacy(s)) return decryptLegacy(s);
    return s; // 兼容历史上直接存入的明文 Key，保证任何情况都读得出、不报错
  }

  /* 把任意可读密文统一转换为新格式（解不开则原样保留，交由上层提示重填） */
  async function normalize(cipher) {
    if (!cipher || isCurrent(cipher)) return cipher || '';
    const plain = await decrypt(cipher);
    if (plain === null || plain === '') return cipher;
    return encrypt(plain);
  }

  function mask(apiKey) {
    if (!apiKey) return '';
    const s = String(apiKey);
    if (s.length <= 10) return s.slice(0, 2) + '****';
    return s.slice(0, 5) + '****' + s.slice(-4);
  }

  return { encrypt, decrypt, normalize, isCurrent, isLegacy, mask };
})();
