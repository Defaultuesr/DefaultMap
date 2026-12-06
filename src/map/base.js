/**
 * 地图源统一接口 (IMapProvider)
 * 所有 provider 对外统一使用 WGS84 坐标，内部各自转换
 * 事件: ready, move, click, bearing
 */

export class BaseProvider {
  constructor(container, options = {}) {
    this.container = container;
    this.options = options;
    this.listeners = {};
    this.markers = new Map();
    this.mode = 'explore';
  }

  on(event, cb) {
    (this.listeners[event] ||= []).push(cb);
    return this;
  }

  emit(event, data) {
    (this.listeners[event] || []).forEach((cb) => cb(data));
  }

  // 子类实现
  async init() { throw new Error('未实现 init'); }
  destroy() { throw new Error('未实现 destroy'); }
  setView(lng, lat, zoom) { throw new Error('未实现 setView'); }
  getView() { throw new Error('未实现 getView'); }
  flyTo(lng, lat, zoom) { throw new Error('未实现 flyTo'); }
  setMode(mode) { this.mode = mode; }
  setBearing(deg) { throw new Error('未实现 setBearing'); }
  getBearing() { throw new Error('未实现 getBearing'); }
  setPitch(deg) { throw new Error('未实现 setPitch'); }
  addMarker(lng, lat, opts = {}) { throw new Error('未实现 addMarker'); }
  clearMarkers() { throw new Error('未实现 clearMarkers'); }
  locate() { throw new Error('未实现 locate'); }
  setMyLocation() { /* 可选：显示我的位置圆点 */ }
  drawRoute() { /* 可选：绘制导航路线 */ }
  clearRoute() { /* 可选：清除路线 */ }
  resize() {}
}
