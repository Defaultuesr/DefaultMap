/**
 * Leaflet provider（默认稳定引擎）
 * 纯 DOM 渲染栅格瓦片，不依赖 WebGL / Worker，兼容 iOS WKWebView
 * 底图：高德栅格瓦片（国内直连、中文标注），内部坐标 GCJ02，对外统一 WGS84
 */
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { BaseProvider } from './base.js';
import { wgs84ToGcj02, gcj02ToWgs84 } from '../utils/coord.js';

const SUBS = ['01', '02', '03', '04'];

function tileConfig(mode) {
  if (mode === 'satellite') {
    return {
      url: 'https://webst{s}.is.autonavi.com/appmaptile?style=6&x={x}&y={y}&z={z}',
      attribution: '© 高德地图 · 卫星影像',
    };
  }
  return {
    url: 'https://webrd{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}',
    attribution: '© 高德地图 AutoNavi',
  };
}

export class LeafletProvider extends BaseProvider {
  async init() {
    this._bearing = 0;
    const [clng, clat] = wgs84ToGcj02(this.options.lng ?? 116.3974, this.options.lat ?? 39.9093);
    // Leaflet 坐标顺序为 [lat, lng]
    this.map = L.map(this.container, {
      center: [clat, clng],
      zoom: this.options.zoom ?? 12,
      minZoom: 3,
      maxZoom: 19,
      zoomControl: false,
      attributionControl: true,
      preferCanvas: true,
      zoomSnap: 0.5,
    });
    const cfg = tileConfig(this.options.mode || 'explore');
    this.layer = L.tileLayer(cfg.url, {
      subdomains: SUBS,
      maxZoom: 19,
      attribution: cfg.attribution,
      crossOrigin: true,
      keepBuffer: 4,
    }).addTo(this.map);

    this.map.on('moveend', () => this.emit('move', this.getView()));
    this.map.on('zoomend', () => this.emit('move', this.getView()));
    this.map.on('click', (e) => {
      const [lng, lat] = gcj02ToWgs84(e.latlng.lng, e.latlng.lat);
      this.emit('click', { lng, lat });
    });

    this.restoreMarkers();
    this.emit('ready');
    return this;
  }

  setView(lng, lat, zoom) {
    const [a, b] = wgs84ToGcj02(lng, lat);
    this.map.setView([b, a], zoom, { animate: false });
  }

  getView() {
    const c = this.map.getCenter();
    const [lng, lat] = gcj02ToWgs84(c.lng, c.lat);
    return {
      lng, lat,
      zoom: this.map.getZoom(),
      bearing: this._bearing,
      pitch: 0,
    };
  }

  flyTo(lng, lat, zoom = 15) {
    const [a, b] = wgs84ToGcj02(lng, lat);
    this.map.flyTo([b, a], zoom, { duration: 1.2 });
  }

  setMode(mode) {
    const changed = this.mode !== mode;
    super.setMode(mode);
    if (!changed || !this.map) return;
    const cfg = tileConfig(mode);
    if (this.layer) this.map.removeLayer(this.layer);
    this.layer = L.tileLayer(cfg.url, {
      subdomains: SUBS,
      maxZoom: 19,
      attribution: cfg.attribution,
      crossOrigin: true,
      keepBuffer: 4,
    }).addTo(this.map);
    this.layer.bringToBack();
  }

  setBearing(deg) {
    this._bearing = deg;
    // Leaflet 不支持地图旋转，仅更新指南针朝向
    this.emit('bearing', deg);
  }

  getBearing() { return this._bearing; }
  setPitch() { /* Leaflet 为 2D 引擎，不支持倾斜 */ }

  addMarker(lng, lat, opts = {}) {
    const [a, b] = wgs84ToGcj02(lng, lat);
    const inner = opts.emoji
      ? `<span>${opts.emoji}</span>`
      : '<span class="dm-marker-dot"></span>';
    const icon = L.divIcon({
      className: 'dm-marker-icon',
      html: `<div class="dm-marker"${opts.color ? ` style="--marker-color:${opts.color}"` : ''}>${inner}</div>`,
      iconSize: [34, 34],
      iconAnchor: [17, 34],
      popupAnchor: [0, -30],
    });
    const marker = L.marker([b, a], { icon }).addTo(this.map);
    if (opts.title) marker.bindTooltip(opts.title, { direction: 'top' });
    if (opts.popup) marker.bindPopup(opts.popup);
    const id = opts.id || `m_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    this.markers.set(id, { marker, lng, lat, opts });
    return id;
  }

  restoreMarkers() {
    for (const { marker, lng, lat } of this.markers.values()) {
      const [a, b] = wgs84ToGcj02(lng, lat);
      marker.setLatLng([b, a]);
      if (!this.map.hasLayer(marker)) marker.addTo(this.map);
    }
  }

  clearMarkers() {
    for (const { marker } of this.markers.values()) this.map.removeLayer(marker);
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

  resize() { this.map?.invalidateSize(); }
  destroy() { this.clearMarkers(); this.map?.remove(); }
}
