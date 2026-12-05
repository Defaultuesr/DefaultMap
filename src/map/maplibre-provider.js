/**
 * MapLibre GL provider（默认免费源，基于 OpenFreeMap / Esri 影像）
 * 坐标: WGS84
 */
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { BaseProvider } from './base.js';

const STYLES = {
  explore: 'https://tiles.openfreemap.org/styles/liberty',
  driving: 'https://tiles.openfreemap.org/styles/bright',
  transit: 'https://tiles.openfreemap.org/styles/positron',
};

const SATELLITE_STYLE = {
  version: 8,
  sources: {
    satellite: {
      type: 'raster',
      tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
      tileSize: 256,
      attribution: 'Esri, Maxar, Earthstar Geographics',
    },
  },
  layers: [{ id: 'satellite-layer', type: 'raster', source: 'satellite' }],
};

export class MapLibreProvider extends BaseProvider {
  async init() {
    this.map = new maplibregl.Map({
      container: this.container,
      style: STYLES[this.options.mode] || STYLES.explore,
      center: [this.options.lng ?? 116.3974, this.options.lat ?? 39.9093],
      zoom: this.options.zoom ?? 12,
      pitch: this.options.buildings3d ? 45 : 0,
      bearing: 0,
      attributionControl: false,
    });
    this.map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');
    this.map.on('load', () => {
      this.restoreMarkers();
      this.emit('ready');
    });
    this.map.on('move', () => this.emit('move', this.getView()));
    this.map.on('rotate', () => this.emit('bearing', this.getBearing()));
    this.map.on('click', (e) => this.emit('click', { lng: e.lngLat.lng, lat: e.lngLat.lat }));
    return this;
  }

  setView(lng, lat, zoom) {
    this.map.jumpTo({ center: [lng, lat], zoom });
  }

  getView() {
    const c = this.map.getCenter();
    return {
      lng: c.lng, lat: c.lat,
      zoom: this.map.getZoom(),
      bearing: this.map.getBearing(),
      pitch: this.map.getPitch(),
    };
  }

  flyTo(lng, lat, zoom = 15) {
    this.map.flyTo({ center: [lng, lat], zoom, essential: true, duration: 1400 });
  }

  setMode(mode) {
    const changed = this.mode !== mode;
    super.setMode(mode);
    if (!changed || !this.map) return;
    if (mode === 'satellite') this.map.setStyle(SATELLITE_STYLE);
    else this.map.setStyle(STYLES[mode] || STYLES.explore);
    this.map.once('styledata', () => this.restoreMarkers());
  }

  setBearing(deg) { this.map.setBearing(deg); }
  getBearing() { return this.map.getBearing(); }
  setPitch(deg) { this.map.setPitch(deg); }

  addMarker(lng, lat, opts = {}) {
    const el = document.createElement('div');
    el.className = 'dm-marker';
    if (opts.color) el.style.setProperty('--marker-color', opts.color);
    el.innerHTML = opts.emoji ? `<span>${opts.emoji}</span>` : '<span class="dm-marker-dot"></span>';
    if (opts.title) el.title = opts.title;
    const marker = new maplibregl.Marker({ element: el, anchor: 'bottom' })
      .setLngLat([lng, lat])
      .addTo(this.map);
    if (opts.popup) marker.setPopup(new maplibregl.Popup({ offset: 26 }).setHTML(opts.popup));
    const id = opts.id || `m_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    this.markers.set(id, { marker, lng, lat, opts });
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
