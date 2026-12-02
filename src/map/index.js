/** 地图源工厂：根据配置创建对应 provider */
import { MapLibreProvider } from './maplibre-provider.js';
import { BaiduProvider } from './baidu-provider.js';
import { TencentProvider } from './tencent-provider.js';

export const PROVIDERS = [
  { id: 'maplibre', name: 'OpenStreetMap', desc: '免费开源 · 无需密钥 · 全球覆盖' },
  { id: 'baidu', name: '百度地图', desc: '中国境内 POI 丰富 · 需填写 AK' },
  { id: 'tencent', name: '腾讯地图', desc: '中国境内数据精准 · 需填写 Key' },
];

export function createProvider(name, container, options) {
  switch (name) {
    case 'baidu': return new BaiduProvider(container, options);
    case 'tencent': return new TencentProvider(container, options);
    case 'maplibre':
    default: return new MapLibreProvider(container, options);
  }
}
