/**
 * MapLibre GL provider（默认免费源）
 * 底图：高德栅格瓦片（国内直连、中文标注、无外部 TileJSON 依赖）
 * 对外坐标统一 WGS84，内部按 GCJ02 与高德瓦片对齐
 * 加载失败自动降级到备用源，并通过 error 事件上报
 */
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { BaseProvider } from './base.js';
import { wgs84ToGcj02, gcj02ToWgs84 } from '../utils/coord.js';

const SUBS = ['01', '02', '03', '04'];
const streetTiles = () => SUBS.map((n) =>
  `https://webrd${n}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}`);
const satelliteTiles = () => SUBS.map((n) =>
  `https://webst${n}.is.autonavi.com/appmaptile?style=6&x={x}&y={y}&z={z}`);
const BACKUP_TILES = [
  'https://rt0.map.gtimg.com/tile?z={z}&x={x}&y={y}',
  'https://rt1.map.gtimg.com/tile?z={z}&x={x}&y={y}',
  'https://rt2.map.gtimg.com/tile?z={z}&x={x}&y={y}',
];

function rasterStyle(tiles, attribution) {
  return {
    version: 8,
    sources: {
      base: { type: 'raster', tiles, tileSize: 256, attribution },
    },
    layers: [
      { id: 'bg', type: 'background', paint: { 'background-color': '#23252b' } },
      { id: 'base', type: 'raster', source: 'base', paint: { 'raster-fade-duration': 120 } },
    ],
  };
}

export class MapLibreProvider extends BaseProvider {
  _style(mode, backup = false) {
    if (backup) return rasterStyle(BACKUP_TILES, '© 腾讯地图');
    const tiles = mode === 'satellite' ? satelliteTiles() : streetTiles();
    return rasterStyle(tiles, '© 高德地图 AutoNavi');
  }

  async init() {
    this._errors = 0;
    this._degraded = false;
    this._loaded = false;
    const [clng, clat] = wgs84ToGcj02(this.options.lng ?? 116.3974, this.options.lat ?? 39.9093);

    this.map = new maplibregl.Map({
      container: this.container,
      style: this._style(this.options.mode || 'explore'),
      center: [clng, clat],
      zoom: this.options.zoom ?? 12,
      pitch: this.options.buildings3d ? 45 : 0,
      bearing: 0,
      attributionControl: false,
    });
    this.map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');

    this.map.on('load', () => {
      this._loaded = true;
      this.restoreMarkers();
      this.emit('ready');
    });
    this.map.on('error', (e) => this._onError(e));
    this.map.on('move', () => this.emit('move', this.getView()));
    this.map.on('rotate', () => this.emit('bearing', this.getBearing()));
    this.map.on('click', (e) => {
      const [lng, lat] = gcj02ToWgs84(e.lngLat.lng, e.lngLat.lat);
      this.emit('click', { lng, lat });
    });

    // 首帧渲染最多等 9 秒，避免样式/瓦片失败时永久阻塞启动
    await new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (!this._loaded) this.emit('error', new Error('地图加载较慢，请检查网络连接'));
        resolve();
      }, 9000);
      this.map.once('load', () => { clearTimeout(timer); resolve(); });
    });
    return this;
  }

  _onError(e) {
    const msg = String(e?.error?.message || e?.message || '');
    console.warn('[DefaultMap] map error:', msg);
    this._errors += 1;
    // 连续瓦片错误时自动切换到备用源（腾讯），只切一次
    if (!this._degraded && this._errors >= 8) {
      this._degraded = true;
      try {
        this.map.setStyle(this._style(this.mode, true));
        this.map.once('styledata', () => this.restoreMarkers());
        this.emit('error', new Error('主地图源加载失败，已自动切换备用源'));
      } catch (_) { /* ignore */ }
    }
  }

  setView(lng, lat, zoom) {
    const [a, b] = wgs84ToGcj02(lng, lat);
    this.map.jumpTo({ center: [a, b], zoom });
  }

  getView() {
    const c = this.map.getCenter();
    const [lng, lat] = gcj02ToWgs84(c.lng, c.lat);
    return {
      lng, lat,
      zoom: this.map.getZoom(),
      bearing: this.map.getBearing(),
      pitch: this.map.getPitch(),
    };
  }

  flyTo(lng, lat, zoom = 15) {
    const [a, b] = wgs84ToGcj02(lng, lat);
    this.map.flyTo({ center: [a, b], zoom, essential: true, duration: 1400 });
  }

  setMode(mode) {
    const changed = this.mode !== mode;
    super.setMode(mode);
    if (!changed || !this.map) return;
    this._degraded = false;
    this.map.setStyle(this._style(mode));
    this.map.once('styledata', () => this.restoreMarkers());
  }

  setBearing(deg) { this.map.setBearing(deg); }
  getBearing() { return this.map.getBearing(); }
  setPitch(deg) { this.map.setPitch(deg); }

  addMarker(lng, lat, opts = {}) {
    const [a, b] = wgs84ToGcj02(lng, lat);
    const el = document.createElement('div');
    el.className = 'dm-marker';
    if (opts.color) el.style.setProperty('--marker-color', opts.color);
    el.innerHTML = opts.emoji ? `<span>${opts.emoji}</span>` : '<span class="dm-marker-dot"></span>';
    if (opts.title) el.title = opts.title;
    const marker = new maplibregl.Marker({ element: el, anchor: 'bottom' })
      .setLngLat([a, b])
      .addTo(this.map);
    if (opts.popup) marker.setPopup(new maplibregl.Popup({ offset: 26 }).setHTML(opts.popup));
    const id = opts.id || `m_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    this.markers.set(id, { marker, lng: a, lat: b, opts });
    return id;
  }

  restoreMarkers() {
    for (const { marker } of this.markers.values()) marker.addTo(this.map);
  }

  clearMarkers() {
    for (const { marker } of this.markers.values()) marker.remove();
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

  resize() { this.map?.resize(); }
  destroy() { this.clearMarkers(); this.map?.remove(); }
}
