/**
 * 腾讯地图 provider (TMap GL)
 * 依赖: https://map.qq.com/api/gljs?v=1.exp&key=KEY&libraries=service
 * 对外 WGS84，内部腾讯坐标 GCJ02
 */
import { loadScript } from '../utils/loader.js';
import { wgs84ToGcj02, gcj02ToWgs84 } from '../utils/coord.js';
import { BaseProvider } from './base.js';

function pinSvg(color = '#00639b', emoji = '') {
  const text = emoji ? `<text x="12" y="17" font-size="13" text-anchor="middle">${emoji}</text>` : '';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="34" viewBox="0 0 24 34"><path d="M12 0C5.4 0 0 5.4 0 12c0 9 12 22 12 22s12-13 12-22C24 5.4 18.6 0 12 0z" fill="${color}"/><circle cx="12" cy="12" r="4.5" fill="#fff"/>${text}</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export class TencentProvider extends BaseProvider {
  async init() {
    if (!this.options.key) throw new Error('请先在设置中填写腾讯地图 Key');
    await loadScript(
      `https://map.qq.com/api/gljs?v=1.exp&key=${encodeURIComponent(this.options.key)}&libraries=service`,
      'TMap',
    );
    const TMap = window.TMap;
    this.TMap = TMap;
    const [gLng, gLat] = wgs84ToGcj02(this.options.lng ?? 116.3974, this.options.lat ?? 39.9093);
    this.map = new TMap.Map(this.container, {
      center: new TMap.LatLng(gLat, gLng),
      zoom: this.options.zoom ?? 12,
      pitch: this.options.buildings3d ? 45 : 0,
      rotation: 0,
      viewMode: '3D',
      showControl: false,
      baseMap: { type: 'vector', features: ['base', 'building3d', 'point', 'label'] },
    });
    this.map.on('panend', () => this.emit('move', this.getView()));
    this.map.on('rotationend', () => this.emit('bearing', this.getBearing()));
    this.map.on('click', (e) => {
      const [lng, lat] = gcj02ToWgs84(e.latLng.lng, e.latLng.lat);
      this.emit('click', { lng, lat });
    });
    setTimeout(() => this.emit('ready'), 400);
    return this;
  }

  setView(lng, lat, zoom) {
    const [gLng, gLat] = wgs84ToGcj02(lng, lat);
    this.map.setCenter(new this.TMap.LatLng(gLat, gLng));
    if (zoom) this.map.setZoom(zoom);
  }

  getView() {
    const c = this.map.getCenter();
    const [lng, lat] = gcj02ToWgs84(c.lng, c.lat);
    return { lng, lat, zoom: this.map.getZoom(), bearing: this.getBearing(), pitch: this.map.getPitch() };
  }

  flyTo(lng, lat, zoom = 15) {
    const [gLng, gLat] = wgs84ToGcj02(lng, lat);
    this.map.easeTo({ center: new this.TMap.LatLng(gLat, gLng), zoom, duration: 1200 });
  }

  setMode(mode) {
    super.setMode(mode);
    const TMap = this.TMap;
    try {
      this.map.setBaseMap(new TMap.BaseMap({
        type: mode === 'satellite' ? 'satellite' : 'vector',
        features: ['base', 'building3d', 'point', 'label'],
      }));
    } catch (e) {
      console.warn('腾讯地图底图切换失败', e);
    }
    this.restoreMarkers();
  }

  setBearing(deg) { this.map.setRotation(deg); }
  getBearing() { return this.map.getRotation() || 0; }
  setPitch(deg) { this.map.setPitch(deg); }

  addMarker(lng, lat, opts = {}) {
    const [gLng, gLat] = wgs84ToGcj02(lng, lat);
    const TMap = this.TMap;
    const styleId = `style_${Math.random().toString(36).slice(2, 8)}`;
    const styles = {
      [styleId]: new TMap.MarkerStyle({
        width: 24, height: 34, anchor: { x: 12, y: 34 },
        src: pinSvg(opts.color || '#00639b', opts.emoji || ''),
      }),
    };
    const id = opts.id || `m_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const marker = new TMap.MultiMarker({
      map: this.map,
      styles,
      geometries: [{ id, styleId, position: new TMap.LatLng(gLat, gLng) }],
    });
    if (opts.popup) {
      marker.on('click', (e) => {
        const info = new TMap.InfoWindow({
          map: this.map, position: e.geometry.position,
          content: opts.popup, offset: { x: 0, y: -28 },
        });
        info.open();
      });
    }
    this.markers.set(id, { marker, lng, lat, opts });
    return id;
  }

  restoreMarkers() {
    for (const { marker } of this.markers.values()) marker.setMap(this.map);
  }

  clearMarkers() {
    for (const { marker } of this.markers.values()) marker.setMap(null);
    this.markers.clear();
  }

  locate() {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) return reject(new Error('设备不支持定位'));
      navigator.geolocation.getCurrentPosition(
        (pos) => resolve({ lng: pos.coords.longitude, lat: pos.coords.latitude }),
        (err) => reject(err),
        { enableHighAccuracy: true, timeout: 15000 },
      );
    });
  }

  resize() {}
  destroy() { this.clearMarkers(); this.map?.destroy?.(); }
}
