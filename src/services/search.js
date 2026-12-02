/**
 * 搜索服务（随地图源切换官方 API）
 * 统一返回 WGS84 坐标的地点数组:
 * { id, name, address, lng, lat, category }
 */
import { wgs84ToBd09, bd09ToWgs84, wgs84ToGcj02, gcj02ToWgs84 } from '../utils/coord.js';

/** 附近分类 → 各 API 关键词/标签 */
export const NEARBY_CATEGORIES = [
  { id: 'charging', label: '充电站', emoji: '⚡', photon: 'charging station', baidu: '充电桩', tencent: '充电桩', osm: '["amenity"="charging_station"]' },
  { id: 'food', label: '美食', emoji: '🍜', photon: 'restaurant', baidu: '美食', tencent: '美食', osm: '["amenity"="restaurant"]' },
  { id: 'shopping', label: '购物', emoji: '🛍️', photon: 'shopping mall', baidu: '购物中心', tencent: '商场', osm: '["shop"]' },
  { id: 'cafe', label: '咖啡厅', emoji: '☕', photon: 'cafe', baidu: '咖啡厅', tencent: '咖啡厅', osm: '["amenity"="cafe"]' },
  { id: 'subway', label: '地铁站', emoji: '🚇', photon: 'subway station', baidu: '地铁站', tencent: '地铁站', osm: '["station"="subway"]' },
  { id: 'fastfood', label: '快餐', emoji: '🍔', photon: 'fast food', baidu: '快餐', tencent: '快餐', osm: '["amenity"="fast_food"]' },
  { id: 'convenience', label: '便利店', emoji: '🏪', photon: 'convenience store', baidu: '便利店', tencent: '便利店', osm: '["shop"="convenience"]' },
  { id: 'netcafe', label: '网吧', emoji: '🖥️', photon: 'internet cafe', baidu: '网吧', tencent: '网吧', osm: '["amenity"="internet_cafe"]' },
];

/** 关键字搜索（地点 / 地址） */
export async function searchPlaces(query, provider, near) {
  const name = provider?.constructor?.name || '';
  try {
    if (name.includes('Baidu')) return searchBaidu(query, provider, near);
    if (name.includes('Tencent')) return searchTencent(query, provider, near);
    return searchPhoton(query, near);
  } catch (err) {
    console.warn('官方搜索失败，回退到 Photon', err);
    return searchPhoton(query, near);
  }
}

/** 附近分类搜索 */
export async function searchNearby(categoryId, provider, near, radius = 1500) {
  const cat = NEARBY_CATEGORIES.find((c) => c.id === categoryId) || NEARBY_CATEGORIES[1];
  const name = provider?.constructor?.name || '';
  try {
    if (name.includes('Baidu')) return searchBaidu(cat.baidu, provider, near, radius, true);
    if (name.includes('Tencent')) return searchTencent(cat.tencent, provider, near, radius, true);
    return searchOverpass(cat.osm, near, radius);
  } catch (err) {
    console.warn('官方附近搜索失败，回退 Overpass', err);
    return searchOverpass(cat.osm, near, radius);
  }
}

// ---------- Photon / Overpass (MapLibre) ----------
async function searchPhoton(query, near) {
  const url = new URL('https://photon.komoot.io/api/');
  url.searchParams.set('q', query);
  url.searchParams.set('limit', '12');
  url.searchParams.set('lang', 'zh');
  if (near) {
    url.searchParams.set('lon', near.lng);
    url.searchParams.set('lat', near.lat);
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Photon ${res.status}`);
  const data = await res.json();
  return (data.features || []).map((f, i) => {
    const p = f.properties || {};
    const parts = [p.name, p.street, p.housenumber, p.district, p.city, p.state, p.country].filter(Boolean);
    return {
      id: `photon_${p.osm_id || i}`,
      name: p.name || parts[0] || query,
      address: parts.slice(1).join(' ') || p.city || '',
      lng: f.geometry.coordinates[0],
      lat: f.geometry.coordinates[1],
      category: p.osm_value || p.type || '',
    };
  });
}

async function searchOverpass(filter, near, radius) {
  const query = `[out:json][timeout:20];(nwr${filter}(around:${radius},${near.lat},${near.lng}););out center 40;`;
  const endpoints = ['https://overpass.kumi.systems/api/interpreter', 'https://overpass-api.de/api/interpreter'];
  let data;
  for (const ep of endpoints) {
    try {
      const res = await fetch(ep, { method: 'POST', body: `data=${encodeURIComponent(query)}` });
      if (res.ok) { data = await res.json(); break; }
    } catch { /* 尝试下一个节点 */ }
  }
  if (!data) return [];
  return (data.elements || []).map((el, i) => {
    const lng = el.lon ?? el.center?.lng;
    const lat = el.lat ?? el.center?.lat;
    if (lng == null || lat == null) return null;
    const t = el.tags || {};
    return {
      id: `osm_${el.type}_${el.id || i}`,
      name: t.name || t['name:zh'] || t.brand || '未命名地点',
      address: [t['addr:street'], t['addr:city']].filter(Boolean).join(' ') || '',
      lng, lat, category: t.amenity || t.shop || t.station || '',
    };
  }).filter(Boolean);
}

// ---------- 百度 ----------
function searchBaidu(keyword, provider, near, radius, isNearby = false) {
  return new Promise((resolve) => {
    const BMapGL = window.BMapGL;
    const [bx, by] = wgs84ToBd09(near.lng, near.lat);
    const local = new BMapGL.LocalSearch(provider.map, {
      pageCapacity: 20,
      onSearchComplete: (results) => {
        const pois = results?.getCurrentNumPois?.() ? Array.from({ length: results.getCurrentNumPois() }, (_, i) => results.getPoi(i)) : [];
        resolve(pois.filter(Boolean).map((poi) => {
          const [lng, lat] = bd09ToWgs84(poi.location.lng, poi.location.lat);
          return { id: `baidu_${poi.uid || poi.location.lng}`, name: poi.title, address: poi.address || '', lng, lat, category: '' };
        }));
      },
    });
    if (isNearby) local.searchNearby(keyword, new BMapGL.Point(bx, by), radius);
    else local.search(keyword);
    setTimeout(() => resolve([]), 12000);
  });
}

// ---------- 腾讯 ----------
async function searchTencent(keyword, provider, near, radius, isNearby = false) {
  const TMap = window.TMap;
  const service = new TMap.service.Search({ pageSize: 20 });
  const [gx, gy] = wgs84ToGcj02(near.lng, near.lat);
  let res;
  if (isNearby) {
    res = await service.searchNearby({ keyword, center: new TMap.LatLng(gy, gx), radius });
  } else {
    res = await service.getSuggestion({ keyword, region: near.city || undefined, location: new TMap.LatLng(gy, gx) });
  }
  const list = res?.result?.data || res?.result || [];
  return list.map((poi, i) => {
    const loc = poi.location || poi.ad_info?.location;
    if (!loc) return null;
    const [lng, lat] = gcj02ToWgs84(loc.lng, loc.lat);
    return {
      id: `tencent_${poi.id || i}`,
      name: poi.title || poi.name,
      address: poi.address || '',
      lng, lat,
      category: poi.category || '',
    };
  }).filter(Boolean);
}

/** 逆向地理编码（坐标 → 地址） */
export async function reverseGeocode(lng, lat, provider) {
  const name = provider?.constructor?.name || '';
  try {
    if (name.includes('Baidu')) {
      return await new Promise((resolve) => {
        const BMapGL = window.BMapGL;
        const [x, y] = wgs84ToBd09(lng, lat);
        new BMapGL.Geocoder().getLocation(new BMapGL.Point(x, y), (r) => resolve(r?.address || '未知地址'));
        setTimeout(() => resolve('未知地址'), 8000);
      });
    }
    if (name.includes('Tencent')) {
      const TMap = window.TMap;
      const [x, y] = wgs84ToGcj02(lng, lat);
      const res = await new TMap.service.Geocoder().getAddress({ location: new TMap.LatLng(y, x) });
      return res?.result?.address || '未知地址';
    }
    const res = await fetch(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lng}&localityLanguage=zh`);
    const d = await res.json();
    return [d.locality, d.city, d.principalSubdivision, d.countryName].filter(Boolean).join(' ') || '未知地址';
  } catch {
    return '未知地址';
  }
}
