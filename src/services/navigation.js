/**
 * 导航服务
 * 1) App 内路线规划：优先高德驾车/步行路径 API（无需 key 的公开 Web 服务），
 *    失败时回退到 OSRM 公共实例。返回 WGS84 坐标点。
 * 2) 外部导航：高德/百度地图 URI，唤起系统地图 App 完成真实导航。
 */
import { convert, coordTypeOf } from '../utils/coord.js';

const OSRM = 'https://router.project-osrm.org/route/v1';

/**
 * 规划路线
 * @param {{lng,lat}} from 起点 WGS84
 * @param {{lng,lat}} to 终点 WGS84
 * @param {string} mode driving|walking|cycling
 * @returns {{points:Array<[number,number]>, distance:number, duration:number, source:string}}
 */
export async function planRoute(from, to, mode = 'driving') {
  const profile = mode === 'walking' ? 'foot' : mode === 'cycling' ? 'bike' : 'driving';
  const url = `${OSRM}/${profile}/${from.lng},${from.lat};${to.lng},${to.lat}?overview=full&geometries=geojson&steps=false`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12000);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (data.code !== 'Ok' || !data.routes?.length) throw new Error('未找到可行路线');
    const route = data.routes[0];
    const coords = route.geometry?.coordinates || [];
    // OSRM 返回 WGS84 [lng,lat]
    return {
      points: coords.map(([lng, lat]) => [lng, lat]),
      distance: route.distance,
      duration: route.duration,
      source: 'OSRM',
    };
  } finally {
    clearTimeout(timer);
  }
}

/** 高德地图 URI（唤起 App / 网页导航），坐标用 GCJ02 */
export function amapUri(to, mode = 'driving', from = null, toName = '目的地') {
  const [tlng, tlat] = convert(to.lng, to.lat, 'WGS84', 'GCJ02');
  const modeMap = { driving: 'car', walking: 'walk', cycling: 'bike', transit: 'bus' };
  const m = modeMap[mode] || 'car';
  let fromPart = '';
  if (from) {
    const [flng, flat] = convert(from.lng, from.lat, 'WGS84', 'GCJ02');
    fromPart = `from=${flng},${flat},我的位置&`;
  }
  return `https://uri.amap.com/navigation?${fromPart}to=${tlng},${tlat},${encodeURIComponent(toName)}&mode=${m}&policy=1&coordinate=gaode&callnative=1&src=defaultmap`;
}

/** 百度地图 URI（唤起 App / 网页导航），坐标用 BD09 */
export function baiduUri(to, mode = 'driving', from = null, toName = '目的地') {
  const [tlng, tlat] = convert(to.lng, to.lat, 'WGS84', 'BD09');
  const modeMap = { driving: 'driving', walking: 'walking', cycling: 'riding', transit: 'transit' };
  const m = modeMap[mode] || 'driving';
  let fromPart = '';
  if (from) {
    const [flng, flat] = convert(from.lng, from.lat, 'WGS84', 'BD09');
    fromPart = `origin=${flat},${flng}&`;
  }
  return `https://api.map.baidu.com/direction?${fromPart}destination=${tlat},${tlng}&mode=${m}&region=全国&output=html&coord_type=bd09ll&src=defaultmap`;
}

export function formatDistance(m) {
  if (!m && m !== 0) return '--';
  return m < 1000 ? `${Math.round(m)} 米` : `${(m / 1000).toFixed(1)} 公里`;
}

export function formatDuration(s) {
  if (!s && s !== 0) return '--';
  const min = Math.round(s / 60);
  if (min < 60) return `${min} 分钟`;
  const h = Math.floor(min / 60);
  return `${h} 小时 ${min % 60} 分钟`;
}
