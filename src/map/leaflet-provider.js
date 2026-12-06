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

  /** 显示"我的位置"蓝色圆点（带脉冲与精度圈），返回状态对象 */
  setMyLocation(lng, lat, opts = {}) {
    if (!this.map) return;
    const [a, b] = wgs84ToGcj02(lng, lat);
    const accuracy = opts.accuracy || 0;
    const html = `
      <div class="dm-location-dot${opts.heading != null ? ' has-heading' : ''}">
        <div class="loc-pulse"></div>
        <div class="loc-heading"${opts.heading != null ? ` style="transform:rotate(${opts.heading}deg)"` : ''}></div>
        <div class="loc-core"></div>
      </div>`;
    const icon = L.divIcon({
      className: 'dm-location-icon',
      html,
      iconSize: [40, 40],
      iconAnchor: [20, 20],
    });
    if (!this._myDot) {
      this._myDot = L.marker([b, a], { icon, interactive: false, zIndexOffset: 1000 }).addTo(this.map);
      this._accuracyCircle = L.circle([b, a], {
        radius: Math.max(accuracy, 20), color: '#1a73e8', weight: 1,
        fillColor: '#1a73e8', fillOpacity: 0.12, interactive: false,
      }).addTo(this.map);
    } else {
      this._myDot.setLatLng([b, a]);
      this._myDot.setIcon(icon);
      this._accuracyCircle.setLatLng([b, a]);
      this._accuracyCircle.setRadius(Math.max(accuracy, 20));
    }
    return { lng, lat, accuracy };
  }

  /** 在地图上绘制导航路线（坐标 WGS84），并自适应视野 */
  drawRoute(points) {
    if (!this.map || !points?.length) return;
    if (this._routeLayer) this.map.removeLayer(this._routeLayer);
    const latlngs = points.map(([lng, lat]) => {
      const [a, b] = wgs84ToGcj02(lng, lat);
      return [b, a];
    });
    this._routeLayer = L.polyline(latlngs, {
      color: '#1a73e8', weight: 6, opacity: 0.9, lineCap: 'round', lineJoin: 'round',
    }).addTo(this.map);
    // 起点/终点圆点
    if (this._routeEnds) this._routeEnds.forEach((m) => this.map.removeLayer(m));
    this._routeEnds = [
      L.circleMarker(latlngs[0], { radius: 7, color: '#fff', weight: 3, fillColor: '#34a853', fillOpacity: 1 }).addTo(this.map),
      L.circleMarker(latlngs[latlngs.length - 1], { radius: 7, color: '#fff', weight: 3, fillColor: '#ea4335', fillOpacity: 1 }).addTo(this.map),
    ];
    try { this.map.fitBounds(this._routeLayer.getBounds(), { padding: [60, 60] }); } catch (_) {}
  }

  clearRoute() {
    if (this._routeLayer) { this.map.removeLayer(this._routeLayer); this._routeLayer = null; }
    if (this._routeEnds) { this._routeEnds.forEach((m) => this.map.removeLayer(m)); this._routeEnds = null; }
  }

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
  destroy() { this.clearMarkers(); this.clearRoute(); this._myDot = null; this._accuracyCircle = null; this.map?.remove(); }
}
