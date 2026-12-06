/** 地图源工厂：根据配置创建对应 provider */
import { LeafletProvider } from './leaflet-provider.js';
import { MapLibreProvider } from './maplibre-provider.js';
import { BaiduProvider } from './baidu-provider.js';
import { TencentProvider } from './tencent-provider.js';

export const PROVIDERS = [
  { id: 'maplibre', name: '高德地图', desc: '国内直连 · 稳定省电 · 无需密钥' },
  { id: 'webgl3d', name: '3D 地图 (WebGL)', desc: '支持倾斜 3D · 需设备 WebGL2 支持' },
  { id: 'baidu', name: '百度地图', desc: '中国境内 POI 丰富 · 需填写 AK' },
  { id: 'tencent', name: '腾讯地图', desc: '中国境内数据精准 · 需填写 Key' },
];

export function createProvider(name, container, options) {
  switch (name) {
    case 'webgl3d': return new MapLibreProvider(container, options);
    case 'baidu': return new BaiduProvider(container, options);
    case 'tencent': return new TencentProvider(container, options);
    case 'maplibre':
    default: return new LeafletProvider(container, options);
  }
}
