/**
 * 本地存储服务
 * - 普通数据: localStorage
 * - 重要数据(标记/车辆/报告/API密钥): AES-GCM 加密后存储
 * - 支持 PIN 锁: 用 PIN 派生密钥二次加密主密钥
 */
import { generateKey, exportKey, importKey, deriveKeyFromPin, encrypt, decrypt, sha256 } from '../utils/crypto.js';

const NS = 'defaultmap.';
const K_MASTER = `${NS}masterKey`;
const K_PIN_SALT = `${NS}pinSalt`;
const K_PIN_HASH = `${NS}pinHash`;
const K_LOCKED_KEY = `${NS}lockedKey`;
const K_SECURE = `${NS}secure`;

class StorageService {
  constructor() {
    this.key = null;
    this.ready = false;
  }

  async init() {
    let master = localStorage.getItem(K_MASTER);
    if (!master) {
      const key = await generateKey();
      master = await exportKey(key);
      localStorage.setItem(K_MASTER, master);
    }

    // 若设置了 PIN 且主密钥被 PIN 包裹，则等待解锁
    const locked = localStorage.getItem(K_LOCKED_KEY);
    if (locked) {
      this.locked = true;
      this.lockedPayload = JSON.parse(locked);
    } else {
      this.key = await importKey(master);
      this.locked = false;
      this.ready = true;
    }
    return this;
  }

  get pinEnabled() {
    return !!localStorage.getItem(K_PIN_SALT);
  }

  get isLocked() {
    return this.locked;
  }

  async setPin(pin) {
    const { key, salt } = await deriveKeyFromPin(pin);
    localStorage.setItem(K_PIN_SALT, salt);
    localStorage.setItem(K_PIN_HASH, await sha256(pin));
    const master = localStorage.getItem(K_MASTER);
    const payload = await encrypt(master, key);
    localStorage.setItem(K_LOCKED_KEY, JSON.stringify(payload));
  }

  async unlock(pin) {
    const salt = localStorage.getItem(K_PIN_SALT);
    const hash = await sha256(pin);
    if (hash !== localStorage.getItem(K_PIN_HASH)) throw new Error('PIN 不正确');
    const { key } = await deriveKeyFromPin(pin, salt);
    const master = await decrypt(this.lockedPayload, key);
    localStorage.setItem(K_MASTER, master);
    localStorage.removeItem(K_LOCKED_KEY);
    this.key = await importKey(master);
    this.locked = false;
    this.ready = true;
  }

  disablePin() {
    localStorage.removeItem(K_PIN_SALT);
    localStorage.removeItem(K_PIN_HASH);
    localStorage.removeItem(K_LOCKED_KEY);
    this.locked = false;
  }

  // ---- 普通数据 ----
  get(name, fallback = null) {
    try {
      const raw = localStorage.getItem(`${NS}${name}`);
      return raw === null ? fallback : JSON.parse(raw);
    } catch {
      return fallback;
    }
  }

  set(name, value) {
    localStorage.setItem(`${NS}${name}`, JSON.stringify(value));
  }

  remove(name) {
    localStorage.removeItem(`${NS}${name}`);
  }

  // ---- 加密数据 ----
  async setSecure(name, value) {
    if (!this.ready) throw new Error('存储未解锁');
    const box = JSON.parse(localStorage.getItem(K_SECURE) || '{}');
    box[name] = await encrypt(JSON.stringify(value), this.key);
    localStorage.setItem(K_SECURE, JSON.stringify(box));
  }

  async getSecure(name, fallback = null) {
    if (!this.ready) return fallback;
    try {
      const box = JSON.parse(localStorage.getItem(K_SECURE) || '{}');
      if (!box[name]) return fallback;
      return JSON.parse(await decrypt(box[name], this.key));
    } catch {
      return fallback;
    }
  }

  async removeSecure(name) {
    const box = JSON.parse(localStorage.getItem(K_SECURE) || '{}');
    delete box[name];
    localStorage.setItem(K_SECURE, JSON.stringify(box));
  }

  async exportBackup() {
    const box = JSON.parse(localStorage.getItem(K_SECURE) || '{}');
    const decoded = {};
    for (const [k, v] of Object.entries(box)) {
      try { decoded[k] = JSON.parse(await decrypt(v, this.key)); } catch { decoded[k] = null; }
    }
    return {
      app: 'DefaultMap',
      version: 1,
      exportedAt: new Date().toISOString(),
      plain: Object.fromEntries(Object.keys(localStorage).filter((k) => k.startsWith(NS) && k !== K_SECURE).map((k) => [k, localStorage.getItem(k)])),
      secure: decoded,
    };
  }
}

export const storage = new StorageService();
