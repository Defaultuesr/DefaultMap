/**
 * 百度地图 provider (BMapGL)
 * 依赖: https://api.map.baidu.com/api?type=webgl&v=1.0&ak=YOUR_AK
 * 对外 WGS84，内部百度坐标 BD09
 */
import { loadScript } from '../utils/loader.js';
import { wgs84ToBd09, bd09ToWgs84 } from '../utils/coord.js';
import { BaseProvider } from './base.js';

export class BaiduProvider extends BaseProvider {
  async init() {
    if (!this.options.ak) throw new Error('请先在设置中填写百度地图 AK');
    await loadScript(
      `https://api.map.baidu.com/api?type=webgl&v=1.0&ak=${encodeURIComponent(this.options.ak)}`,
      'BMapGL',
    );
    const BMapGL = window.BMapGL;
    const [lng, lat] = wgs84ToBd09(this.options.lng ?? 116.3974, this.options.lat ?? 39.9093);
    this.BMapGL = BMapGL;
    this.map = new BMapGL.Map(this.container, { enableDisDoubleClickZoom: false });
    this.map.centerAndZoom(new BMapGL.Point(lng, lat), this.options.zoom ?? 12);
    this.map.enableScrollWheelZoom(true);
    if (this.options.buildings3d) this.map.setTilt(45);
    this.map.addEventListener('moveend', () => this.emit('move', this.getView()));
    this.map.addEventListener('click', (e) => {
      const [wLng, wLat] = bd09ToWgs84(e.point.lng, e.point.lat);
      this.emit('click', { lng: wLng, lat: wLat });
    });
    this.map.addEventListener('rotationend', () => this.emit('bearing', this.getBearing()));
    setTimeout(() => this.emit('ready'), 400);
    return this;
  }

  setView(lng, lat, zoom) {
    const [x, y] = wgs84ToBd09(lng, lat);
    this.map.centerAndZoom(new this.BMapGL.Point(x, y), zoom ?? this.map.getZoom());
  }

  getView() {
    const c = this.map.getCenter();
    const [lng, lat] = bd09ToWgs84(c.lng, c.lat);
    return { lng, lat, zoom: this.map.getZoom(), bearing: this.getBearing(), pitch: this.map.getTilt?.() ?? 0 };
  }

  flyTo(lng, lat, zoom = 15) {
    const [x, y] = wgs84ToBd09(lng, lat);
    this.map.flyTo({ center: new this.BMapGL.Point(x, y), zoom, duration: 1400 });
  }

  setMode(mode) {
    super.setMode(mode);
    const BMapGL = this.BMapGL;
    if (mode === 'satellite') this.map.setMapType(BMapGL.BMAP_EARTH_MAP);
    else this.map.setMapType(BMapGL.BMAP_NORMAL_MAP);
    if (mode === 'driving') this.map.setTrafficOn?.();
    else this.map.setTrafficOff?.();
    this.restoreMarkers();
  }

  setBearing(deg) { this.map.setHeading(deg); }
  getBearing() { return this.map.getHeading?.() ?? 0; }
  setPitch(deg) { this.map.setTilt?.(deg); }

  addMarker(lng, lat, opts = {}) {
    const [x, y] = wgs84ToBd09(lng, lat);
    const marker = new this.BMapGL.Marker(new this.BMapGL.Point(x, y), { offset: { x: 0, y: -8 } });
    this.map.addOverlay(marker);
    const label = new this.BMapGL.Label(opts.emoji || opts.title || '', { offset: { x: 0, y: -22 } });
    label.setStyle({ color: opts.color || '#00639b', fontSize: '20px', border: 'none', background: 'transparent' });
    marker.setLabel(label);
    if (opts.popup) {
      marker.addEventListener('click', () => {
        const info = new this.BMapGL.InfoWindow(opts.popup, { width: 240 });
        this.map.openInfoWindow(info, new this.BMapGL.Point(x, y));
      });
    }
    const id = opts.id || `m_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    this.markers.set(id, { marker, lng, lat, x, y, opts });
    return id;
  }

  restoreMarkers() {
    for (const { marker } of this.markers.values()) this.map.addOverlay(marker);
  }

  clearMarkers() {
    for (const { marker } of this.markers.values()) this.map.removeOverlay(marker);
    this.markers.clear();
  }

  locate() {
    return new Promise((resolve, reject) => {
      const geo = new this.BMapGL.Geolocation();
      geo.getCurrentPosition((result) => {
        if (this.BMapGL.STATUS_COMPLETED === result.status) {
          const [lng, lat] = bd09ToWgs84(result.point.lng, result.point.lat);
          resolve({ lng, lat });
        } else {
          reject(new Error(`定位失败: ${result.status}`));
        }
      }, { enableHighAccuracy: true, timeout: 15000 });
    });
  }

  resize() { this.map?.resize?.(); }
  destroy() { this.clearMarkers(); this.map?.destroy?.(); }
}
