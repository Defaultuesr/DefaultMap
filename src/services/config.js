import { storage } from './storage.js';

const DEFAULTS = {
  provider: 'maplibre',      // maplibre | baidu | tencent
  baiduAk: '',
  tencentKey: '',
  mapMode: 'explore',        // explore | driving | transit | satellite
  theme: 'system',           // light | dark | system
  voice: true,
  traffic: false,
  buildings3d: true,
  units: 'metric',
  reportEmail: '3805278668@qq.com',
  lastLocation: null,        // {lng, lat, zoom}
  onboarded: false,
};

class Config {
  constructor() {
    this.values = { ...DEFAULTS };
  }

  async load() {
    const saved = storage.get('config', {});
    this.values = { ...DEFAULTS, ...saved };
    return this.values;
  }

  async save() {
    storage.set('config', this.values);
    // API 密钥属于重要数据，额外加密保存一份
    await storage.setSecure('apiKeys', {
      baiduAk: this.values.baiduAk,
      tencentKey: this.values.tencentKey,
    });
  }

  get(key) {
    return this.values[key];
  }

  async set(key, value) {
    this.values[key] = value;
    await this.save();
  }

  /** 启动时从加密存储恢复密钥 */
  async restoreKeys() {
    const keys = await storage.getSecure('apiKeys');
    if (keys) {
      if (keys.baiduAk) this.values.baiduAk = keys.baiduAk;
      if (keys.tencentKey) this.values.tencentKey = keys.tencentKey;
    }
  }
}

export const config = new Config();
