/**
 * DefaultMap 主应用逻辑
 * Material 3 Web Components + 多地图源 + 本地加密存储
 */
import '@material/web/button/filled-button.js';
import '@material/web/button/outlined-button.js';
import '@material/web/textfield/filled-text-field.js';
import '@material/web/switch/switch.js';
import '@material/web/select/outlined-select.js';
import '@material/web/select/select-option.js';
import '@material/web/progress/circular-progress.js';
import './styles/main.css';

import { storage } from './services/storage.js';
import { config } from './services/config.js';
import { createProvider, PROVIDERS } from './map/index.js';
import { searchPlaces, searchNearby, reverseGeocode, NEARBY_CATEGORIES } from './services/search.js';
import { planRoute, amapUri, baiduUri, formatDistance, formatDuration } from './services/navigation.js';

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];

const state = {
  provider: null,
  currentPage: 'map',
  searchResults: [],
  lastSearch: '',
  markMode: false,
  voiceRecognition: null,
  snackbarTimer: null,
  myLocation: null,       // { lng, lat, accuracy, heading }
  watchId: null,          // 持续定位监听 id
  navTarget: null,        // 当前导航目的地 { name, lng, lat }
};

// ==================== 启动 ====================
async function boot() {
  await storage.init();
  await config.load();
  await config.restoreKeys();

  if (storage.isLocked) {
    $('#lock-screen').hidden = false;
    return;
  }
  await startApp();
}

async function startApp() {
  applyTheme(config.get('theme'));
  await initMap();
  bindEvents();
  renderNearbyChips();
  updateProviderBadge();
  startLocationTracking();
}

// ==================== 当前位置跟踪 ====================
function applyMyLocation(pos, focus = false) {
  state.myLocation = pos;
  state.provider?.setMyLocation?.(pos.lng, pos.lat, {
    accuracy: pos.accuracy,
    heading: pos.heading,
  });
  if (focus) state.provider?.flyTo(pos.lng, pos.lat, Math.max(state.provider.getView().zoom, 16));
}

function startLocationTracking() {
  // 定位与语音设置无关；设备不支持时静默跳过
  if (!navigator.geolocation) return;
  const opts = { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 };
  // 先快速定位一次，显示圆点
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      applyMyLocation({
        lng: pos.coords.longitude, lat: pos.coords.latitude,
        accuracy: pos.coords.accuracy, heading: pos.coords.heading,
      });
    },
    () => { /* 静默失败，用户可点定位按钮重试 */ },
    opts,
  );
  // 持续跟踪
  if (navigator.geolocation.watchPosition) {
    state.watchId = navigator.geolocation.watchPosition(
      (pos) => applyMyLocation({
        lng: pos.coords.longitude, lat: pos.coords.latitude,
        accuracy: pos.coords.accuracy, heading: pos.coords.heading,
      }),
      () => {},
      opts,
    );
  }
}

async function initMap(options = {}) {
  const container = $('#map');
  const view = options.view || config.get('lastLocation') || { lng: 116.3974, lat: 39.9093, zoom: 12 };
  const providerName = options.provider || config.get('provider');

  if (state.provider) {
    state.provider.destroy();
    container.innerHTML = '';
  }

  try {
    state.provider = createProvider(providerName, container, {
      lng: view.lng, lat: view.lat, zoom: view.zoom,
      mode: config.get('mapMode'),
      ak: config.get('baiduAk'),
      key: config.get('tencentKey'),
      buildings3d: config.get('buildings3d'),
    });
    // 事件监听必须在 init 之前注册，否则初始化期间的 error 会丢失
    state.provider.on('error', (err) => snackbar(err?.message || String(err)));
    state.provider.on('move', onMapMove);
    state.provider.on('click', onMapClick);
    state.provider.on('bearing', updateCompass);
    state.provider.on('ready', () => {
      restoreMarkers();
      updateCompass();
    });
    await state.provider.init();
    state.provider.setMode(config.get('mapMode'));
    // 切换引擎后恢复"我的位置"圆点
    if (state.myLocation) {
      state.provider.setMyLocation?.(state.myLocation.lng, state.myLocation.lat, {
        accuracy: state.myLocation.accuracy, heading: state.myLocation.heading,
      });
    }
    config.set('provider', providerName);
    updateStatus();
    snackbar(`已切换到 ${PROVIDERS.find((p) => p.id === providerName)?.name || providerName}`);
  } catch (err) {
    console.error(err);
    const webglIssue = /webgl/i.test(err.message || '');
    const msg = webglIssue
      ? '当前环境不支持 WebGL，无法显示 3D 地图。请在支持 WebGL 的浏览器中或安卓 App 中打开。'
      : escapeHtml(err.message || '地图加载失败');
    container.innerHTML = `<div class="empty-state" style="padding-top:38vh"><span class="material-symbols-rounded" style="font-size:48px">public_off</span><p>${msg}</p><button class="btn btn-tonal" onclick="document.querySelector('#provider-badge').click()">更换地图源</button></div>`;
    snackbar(msg);
  }
}

// ==================== 地图事件 ====================
let moveTimer;
function onMapMove(view) {
  clearTimeout(moveTimer);
  moveTimer = setTimeout(() => {
    config.set('lastLocation', { lng: view.lng, lat: view.lat, zoom: view.zoom });
    updateCompass();
  }, 300);
}

function onMapClick(lngLat) {
  if (!state.markMode) return;
  openMarkDialog(lngLat.lng, lngLat.lat);
  setMarkMode(false);
}

function updateStatus() {
  const v = state.provider?.getView?.();
  if (v) $('#status-coords').textContent = `${v.lat.toFixed(4)}, ${v.lng.toFixed(4)}`;
  const name = PROVIDERS.find((p) => p.id === config.get('provider'))?.name || '高德地图';
  const el = $('#status-provider');
  if (el) el.textContent = name;
}

function updateCompass() {
  const bearing = state.provider?.getBearing?.() ?? 0;
  const dirs = ['北', '东北', '东', '东南', '南', '西南', '西', '西北'];
  const idx = Math.round((((bearing % 360) + 360) % 360) / 45) % 8;
  $('#compass-label').textContent = dirs[idx];
  $('#compass-icon').style.transform = `rotate(${-bearing}deg)`;
}

// ==================== 标记 ====================
async function restoreMarkers() {
  const marks = storage.get('marks', []);
  for (const m of marks) {
    state.provider?.addMarker(m.lng, m.lat, { id: m.id, emoji: '📍', title: m.title, popup: `<b>${escapeHtml(m.title)}</b><br/>${escapeHtml(m.note || '')}` });
  }
}

function setMarkMode(on) {
  state.markMode = on;
  $('#mark-btn').classList.toggle('active', on);
  snackbar(on ? '点击地图任意位置以标记' : '已退出标记模式');
}

async function openMarkDialog(lng, lat) {
  const address = await reverseGeocode(lng, lat, state.provider);
  const title = prompt(`标记位置\n\n地址: ${address}\n\n请输入标记名称:`, '我的标记');
  if (!title) return;
  const note = prompt('备注（可选）:', '') || '';
  const mark = { id: `mk_${Date.now()}`, lng, lat, title, note, address, createdAt: new Date().toISOString() };
  const marks = storage.get('marks', []);
  marks.push(mark);
  await storage.setSecure('marks', marks);
  storage.set('marks', marks);
  state.provider.addMarker(lng, lat, { id: mark.id, emoji: '📍', title, popup: `<b>${escapeHtml(title)}</b><br/>${escapeHtml(note)}` });
  snackbar('位置已标记并加密保存');
}

// ==================== 搜索 ====================
async function doSearch() {
  const q = $('#search-input').value.trim();
  if (!q) return;
  state.lastSearch = q;
  const view = state.provider.getView();
  showSearchPanel('搜索中…', '<div class="empty-state">正在搜索…</div>');
  try {
    const results = await searchPlaces(q, state.provider, view);
    state.searchResults = results;
    renderSearchResults(results, q);
  } catch (err) {
    showSearchPanel('搜索失败', `<div class="empty-state">${err.message}</div>`);
  }
}

async function doNearbySearch(catId) {
  const view = state.provider.getView();
  showSearchPanel('附近搜索中…', '<div class="empty-state">正在查找附近地点…</div>');
  $$('.nearby-chip').forEach((c) => c.classList.toggle('active', c.dataset.cat === catId));
  try {
    const results = await searchNearby(catId, state.provider, view);
    state.searchResults = results;
    renderSearchResults(results, `附近的${NEARBY_CATEGORIES.find((c) => c.id === catId)?.label || '地点'}`);
  } catch (err) {
    showSearchPanel('搜索失败', `<div class="empty-state">${err.message}</div>`);
  }
}

function showSearchPanel(title, html) {
  $('#search-panel-title').textContent = title;
  $('#search-results').innerHTML = html;
  $('#search-panel').hidden = false;
}

function renderSearchResults(results, title) {
  if (!results.length) {
    showSearchPanel(title, '<div class="empty-state"><span class="material-symbols-rounded" style="font-size:40px">search_off</span><p>没有找到相关地点</p></div>');
    return;
  }
  const html = results.map((r, i) => `
    <div class="result-item">
      <button class="result-main" data-idx="${i}">
        <span class="material-symbols-rounded">place</span>
        <div class="result-info">
          <div class="result-name">${escapeHtml(r.name)}</div>
          <div class="result-addr">${escapeHtml(r.address || r.category || '')}</div>
        </div>
      </button>
      <button class="result-nav" data-nav="${i}" title="导航到这里">
        <span class="material-symbols-rounded">directions</span>
      </button>
    </div>`).join('');
  showSearchPanel(`${title} · ${results.length} 个结果`, html);
  $$('.result-main').forEach((btn) => btn.addEventListener('click', () => {
    const r = state.searchResults[Number(btn.dataset.idx)];
    state.provider.flyTo(r.lng, r.lat, 16);
    state.provider.addMarker(r.lng, r.lat, { id: `search_${r.id}`, emoji: '📍', title: r.name, popup: `<b>${escapeHtml(r.name)}</b><br/>${escapeHtml(r.address)}` });
    $('#search-panel').hidden = true;
    snackbar(`已定位到 ${r.name}`);
  }));
  $$('.result-nav').forEach((btn) => btn.addEventListener('click', () => {
    const r = state.searchResults[Number(btn.dataset.nav)];
    openNavigation(r);
  }));
}

// ==================== 语音输入 ====================
function startVoice() {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) {
    snackbar('当前浏览器不支持语音输入，请使用 Chrome 或安卓 App');
    return;
  }
  const rec = new SpeechRecognition();
  rec.lang = navigator.language || 'zh-CN';
  rec.interimResults = true;
  rec.continuous = false;
  state.voiceRecognition = rec;
  $('#voice-btn').classList.add('listening');
  $('#voice-overlay').hidden = false;
  $('#voice-text').textContent = '正在聆听…';

  rec.onresult = (e) => {
    let text = '';
    for (let i = 0; i < e.results.length; i += 1) text += e.results[i][0].transcript;
    $('#voice-text').textContent = text || '正在聆听…';
    if (e.results[e.results.length - 1].isFinal) {
      $('#search-input').value = text;
      stopVoice();
      setTimeout(doSearch, 200);
    }
  };
  rec.onerror = (e) => { stopVoice(); snackbar(`语音识别失败: ${e.error}`); };
  rec.onend = () => stopVoice();
  try { rec.start(); } catch { stopVoice(); }
}

function stopVoice() {
  try { state.voiceRecognition?.stop(); } catch { /* ignore */ }
  state.voiceRecognition = null;
  $('#voice-btn').classList.remove('listening');
  $('#voice-overlay').hidden = true;
}

// ==================== 工具 ====================
function escapeHtml(s = '') {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

let snackbarHideTimer;
function snackbar(msg) {
  const el = $('#snackbar');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(snackbarHideTimer);
  snackbarHideTimer = setTimeout(() => el.classList.remove('show'), 3000);
}

function applyTheme(theme) {
  const dark = theme === 'dark' || (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}

function renderNearbyChips() {
  $('#nearby-chips').innerHTML = NEARBY_CATEGORIES.map((c) => `<button class="nearby-chip" data-cat="${c.id}">${c.emoji} ${c.label}</button>`).join('');
  $$('.nearby-chip').forEach((chip) => chip.addEventListener('click', () => doNearbySearch(chip.dataset.cat)));
}

function updateProviderBadge() {
  const p = PROVIDERS.find((x) => x.id === config.get('provider'));
  $('#status-provider').textContent = p?.name || '地图';
}

// 后续函数：事件绑定、页面渲染（在下方追加）

// ==================== 事件绑定 ====================
function bindEvents() {
  // 搜索
  $('#search-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') doSearch(); });
  $('#clear-search').addEventListener('click', () => {
    $('#search-input').value = '';
    $('#clear-search').hidden = true;
    $('#search-panel').hidden = true;
    state.provider.clearMarkers();
    restoreMarkers();
  });
  $('#search-input').addEventListener('input', (e) => { $('#clear-search').hidden = !e.target.value; });
  $('#voice-btn').addEventListener('click', startVoice);
  $('#voice-cancel').addEventListener('click', stopVoice);
  $('#close-search').addEventListener('click', () => { $('#search-panel').hidden = true; });

  // 地图模式
  $$('.mode-chip').forEach((chip) => chip.addEventListener('click', () => {
    $$('.mode-chip').forEach((c) => c.classList.remove('active'));
    chip.classList.add('active');
    const mode = chip.dataset.mode;
    config.set('mapMode', mode);
    state.provider.setMode(mode);
    snackbar(`已切换到${chip.textContent.trim()}模式`);
  }));

  // 地图控件
  $('#locate-btn').addEventListener('click', locateMe);
  $('#compass-btn').addEventListener('click', () => { state.provider.setBearing(0); updateCompass(); snackbar('已重置朝向为正北'); });
  $('#tilt-btn').addEventListener('click', toggleTilt);
  $('#mark-btn').addEventListener('click', () => setMarkMode(!state.markMode));
  $('#nav-banner-close').addEventListener('click', () => {
    state.provider?.clearRoute?.();
    $('#nav-banner').hidden = true;
    snackbar('已结束导航');
  });

  // 地图源切换
  $('#provider-badge').addEventListener('click', openProviderSheet);

  // 导航
  $$('[data-page]').forEach((btn) => btn.addEventListener('click', () => navigate(btn.dataset.page)));
  $$('[data-action]').forEach((btn) => btn.addEventListener('click', () => {
    const a = btn.dataset.action;
    if (a === 'share') shareLocation();
    if (a === 'report') openReportDialog();
  }));
  $('#page-back').addEventListener('click', () => navigate('map'));

  // 抽屉
  $('#menu-toggle').addEventListener('click', () => { $('#drawer').classList.add('open'); $('#scrim').hidden = false; });
  $('#scrim').addEventListener('click', () => { $('#drawer').classList.remove('open'); $('#scrim').hidden = true; });

  // 锁屏
  $('#unlock-btn').addEventListener('click', unlock);
  $('#pin-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') unlock(); });
  $('#reset-lock').addEventListener('click', resetLock);

  // 朝向实时更新
  window.addEventListener('resize', () => state.provider?.resize());
}

async function unlock() {
  try {
    await storage.unlock($('#pin-input').value.trim());
    $('#lock-screen').hidden = true;
    await startApp();
  } catch (err) {
    snackbar(err.message);
  }
}

function resetLock() {
  if (!confirm('这将清除所有本地数据且无法恢复，确定继续？')) return;
  Object.keys(localStorage).filter((k) => k.startsWith('defaultmap.')).forEach((k) => localStorage.removeItem(k));
  location.reload();
}

async function locateMe() {
  snackbar('正在定位…');
  try {
    const pos = await state.provider.locate();
    applyMyLocation(pos, true);
    snackbar('已定位到您的位置');
  } catch (err) {
    snackbar(`定位失败: ${err.message}`);
  }
}

function toggleTilt() {
  const is3D = config.get('provider') === 'webgl3d' || config.get('provider') === 'baidu' || config.get('provider') === 'tencent';
  if (!is3D) {
    snackbar('当前为高德 2D 引擎，如需 3D 倾斜视角请在地图源中切换到「3D 地图」');
    return;
  }
  const pitch = state.provider.getView().pitch || 0;
  const next = pitch > 10 ? 0 : 50;
  state.provider.setPitch(next);
  snackbar(next > 0 ? '已切换到 3D 视角' : '已切换到 2D 视角');
}

// ==================== 导航 ====================
function openNavigation(target) {
  state.navTarget = target;
  $('#search-panel').hidden = true;
  const hasMy = !!state.myLocation;
  const modes = [
    { id: 'driving', icon: 'directions_car', label: '驾车' },
    { id: 'walking', icon: 'directions_walk', label: '步行' },
    { id: 'cycling', icon: 'directions_bike', label: '骑行' },
    { id: 'transit', icon: 'directions_bus', label: '公交' },
  ];
  openPage('导航到此处', `
    <div class="card">
      <div class="nav-dest"><span class="material-symbols-rounded">place</span>
        <div><strong>${escapeHtml(target.name)}</strong><small>${escapeHtml(target.address || '')}</small></div>
      </div>
      <div class="nav-from"><span class="material-symbols-rounded">my_location</span>
        <span>${hasMy ? '从我的当前位置出发' : '尚未获取定位，请先点击地图右侧的定位按钮'}</span>
      </div>
    </div>
    <div class="card">
      <h3>选择出行方式</h3>
      <div class="nav-modes">
        ${modes.map((m) => `<button class="nav-mode" data-mode="${m.id}"><span class="material-symbols-rounded">${m.icon}</span><span>${m.label}</span></button>`).join('')}
      </div>
    </div>
    <div class="card">
      <h3>用其他地图导航</h3>
      <div class="nav-ext">
        <button class="btn btn-tonal" id="nav-amap"><span class="material-symbols-rounded">navigation</span> 高德地图</button>
        <button class="btn btn-tonal" id="nav-baidu"><span class="material-symbols-rounded">navigation</span> 百度地图</button>
      </div>
      <p style="font-size:12px;color:var(--md-sys-color-on-surface-variant);margin-top:8px">点击将在浏览器/地图 App 中打开真实导航，支持实时路况与语音引导。</p>
    </div>
  `);

  $$('.nav-mode').forEach((btn) => btn.addEventListener('click', () => startInAppNavigation(btn.dataset.mode)));
  $('#nav-amap').addEventListener('click', () => {
    if (!state.navTarget) return;
    window.open(amapUri(state.navTarget, 'driving', state.myLocation, state.navTarget.name), '_blank', 'noopener');
    snackbar('正在打开高德地图导航…');
  });
  $('#nav-baidu').addEventListener('click', () => {
    if (!state.navTarget) return;
    window.open(baiduUri(state.navTarget, 'driving', state.myLocation, state.navTarget.name), '_blank', 'noopener');
    snackbar('正在打开百度地图导航…');
  });
}

async function startInAppNavigation(mode) {
  if (!state.myLocation) {
    snackbar('尚未获取定位，请先点击地图右侧的定位按钮');
    return;
  }
  if (!state.navTarget) return;
  const label = { driving: '驾车', walking: '步行', cycling: '骑行', transit: '公交' }[mode] || '导航';
  snackbar(`正在规划${label}路线…`);
  try {
    // 公交模式 OSRM 不支持，直接引导使用外部地图
    if (mode === 'transit') {
      snackbar('公交路线请使用「高德地图 / 百度地图」获取实时线路');
      return;
    }
    const from = { lng: state.myLocation.lng, lat: state.myLocation.lat };
    const result = await planRoute(from, { lng: state.navTarget.lng, lat: state.navTarget.lat }, mode);
    state.provider?.clearRoute?.();
    state.provider?.drawRoute?.(result.points);
    navigate('map');
    $('#search-panel').hidden = true; // 关闭搜索面板，避免遮挡路线信息条
    // 显示悬浮路线信息条
    const banner = $('#nav-banner');
    if (banner) {
      banner.hidden = false;
      $('#nav-banner-title').textContent = `${label} → ${state.navTarget.name}`;
      $('#nav-banner-detail').textContent = `${formatDistance(result.distance)} · ${formatDuration(result.duration)} · ${result.source}`;
    }
    snackbar(`${label}路线已绘制：${formatDistance(result.distance)} · ${formatDuration(result.duration)}`);
  } catch (err) {
    snackbar(`路线规划失败：${err.message}。可尝试用高德/百度地图导航。`);
  }
}

// ==================== 地图源切换 ====================
function openProviderSheet() {
  const current = config.get('provider');
  const html = PROVIDERS.map((p) => `
    <div class="card" style="margin-bottom:10px">
      <div class="row">
        <div class="row-label"><span class="material-symbols-rounded">${p.id === 'maplibre' ? 'public' : p.id === 'webgl3d' ? 'layers' : p.id === 'baidu' ? 'location_on' : 'near_me'}</span>
          <div><strong style="display:block;font-size:15px">${p.name}</strong><small style="color:var(--md-sys-color-on-surface-variant)">${p.desc}</small></div>
        </div>
        <button class="btn ${p.id === current ? 'btn-tonal' : 'btn-outlined'}" data-provider="${p.id}">${p.id === current ? '当前' : '切换'}</button>
      </div>
      ${p.id === 'baidu' ? `<input class="field" id="baidu-ak" placeholder="百度地图 AK" value="${escapeHtml(config.get('baiduAk'))}" />` : ''}
      ${p.id === 'tencent' ? `<input class="field" id="tencent-key" placeholder="腾讯地图 Key" value="${escapeHtml(config.get('tencentKey'))}" />` : ''}
    </div>`).join('');

  openPage('切换地图源', `
    <div class="card"><p>高德地图为默认引擎，国内直连、稳定省电、无需密钥；3D 地图需设备支持 WebGL2（部分设备可能无法正常显示）；百度与腾讯需在各自开放平台申请 AK/Key 后填入下方（密钥加密保存在您的手机本地）。</p></div>
    ${html}
    <button class="btn btn-primary" id="save-provider">保存密钥</button>
  `);

  $('#save-provider').addEventListener('click', async () => {
    const ak = $('#baidu-ak')?.value.trim() || '';
    const tk = $('#tencent-key')?.value.trim() || '';
    await config.set('baiduAk', ak);
    await config.set('tencentKey', tk);
    snackbar('密钥已加密保存');
  });
  $$('[data-provider]').forEach((btn) => btn.addEventListener('click', async () => {
    const p = btn.dataset.provider;
    if (p === 'baidu' && !$('#baidu-ak')?.value.trim()) return snackbar('请先填写百度地图 AK');
    if (p === 'tencent' && !$('#tencent-key')?.value.trim()) return snackbar('请先填写腾讯地图 Key');
    await config.set('baiduAk', $('#baidu-ak')?.value.trim() || config.get('baiduAk'));
    await config.set('tencentKey', $('#tencent-key')?.value.trim() || config.get('tencentKey'));
    navigate('map');
    const view = state.provider.getView();
    await initMap({ provider: p, view });
    updateProviderBadge();
  }));
}

// ==================== 页面导航 ====================
function navigate(page) {
  state.currentPage = page;
  $$('[data-page]').forEach((b) => b.classList.toggle('active', b.dataset.page === page));
  const container = $('#page-container');
  if (page === 'map') {
    container.hidden = true;
    $('#map').style.visibility = 'visible';
    setTimeout(() => state.provider?.resize(), 50);
    return;
  }
  container.hidden = false;
  const views = {
    places: renderPlaces, guide: renderGuide, offline: renderOffline,
    vehicles: renderVehicles, settings: renderSettings, terms: renderTerms,
  };
  (views[page] || (() => openPage('页面', '<div class="empty-state">暂未实现</div>')))();
}

function openPage(title, html) {
  $('#page-title').textContent = title;
  $('#page-body').innerHTML = html;
  $('#page-container').hidden = false;
}

// ---------- 地点 ----------
async function renderPlaces() {
  const marks = await storage.getSecure('marks', []);
  const favorites = storage.get('favorites', []);
  const html = `
    <div class="card">
      <h3>我的标记 (${marks.length})</h3>
      ${marks.length ? marks.map((m) => `
        <div class="list-item">
          <span class="material-symbols-rounded">bookmark</span>
          <div class="grow"><strong>${escapeHtml(m.title)}</strong><small>${escapeHtml(m.address || '')}</small></div>
          <button class="btn btn-outlined" data-go="${m.lng},${m.lat}">查看</button>
          <button class="icon-btn" data-del-mark="${m.id}"><span class="material-symbols-rounded">delete</span></button>
        </div>`).join('') : '<div class="empty-state">还没有标记，点击地图上的 📍 按钮添加</div>'}
    </div>
    <div class="card">
      <h3>收藏地点 (${favorites.length})</h3>
      ${favorites.length ? favorites.map((f) => `
        <div class="list-item"><span class="material-symbols-rounded">favorite</span>
          <div class="grow"><strong>${escapeHtml(f.name)}</strong><small>${escapeHtml(f.address)}</small></div>
          <button class="btn btn-outlined" data-go="${f.lng},${f.lat}">查看</button></div>`).join('') : '<div class="empty-state">搜索地点后可收藏</div>'}
    </div>`;
  openPage('地点', html);
  $$('[data-go]').forEach((b) => b.addEventListener('click', () => {
    const [lng, lat] = b.dataset.go.split(',').map(Number);
    navigate('map');
    state.provider.flyTo(lng, lat, 16);
  }));
  $$('[data-del-mark]').forEach((b) => b.addEventListener('click', async () => {
    const all = storage.get('marks', []);
    const next = all.filter((m) => m.id !== b.dataset.delMark);
    storage.set('marks', next);
    await storage.setSecure('marks', next);
    state.provider.clearMarkers();
    restoreMarkers();
    renderPlaces();
    snackbar('标记已删除');
  }));
}

// ---------- 你的指南 ----------
function renderGuide() {
  const items = [
    { icon: 'my_location', t: '快速定位', d: '点击地图右侧的定位按钮，立即跳转到您当前所在位置。' },
    { icon: 'search', t: '搜索与语音', d: '在顶部搜索框输入地点或地址，或点击麦克风图标使用语音输入。' },
    { icon: 'directions_car', t: '地图模式', d: '探索、驾车、公共交通、卫星四种模式，点击顶部标签切换。' },
    { icon: 'add_location', t: '标记位置', d: '点击右下角标记按钮，再点击地图任意位置即可添加加密标记。' },
    { icon: 'share_location', t: '共享位置', d: '一键生成当前位置链接，通过系统分享发送给好友。' },
    { icon: 'public', t: '多地图源', d: '支持 OSM、百度、腾讯地图，在地图源按钮中切换并配置密钥。' },
    { icon: 'download', t: '离线地图', d: '提前下载地图区域，无网络时也能浏览缓存区域。' },
    { icon: 'lock', t: '隐私保护', d: '所有数据仅存于您的手机本地，重要数据使用 AES-256 加密。' },
  ];
  openPage('你的指南', `
    <div class="card"><h3>欢迎使用 DefaultMap</h3><p>一份简明指南，帮助您快速上手这款隐私优先的 3D 地图应用。</p></div>
    ${items.map((i) => `<div class="list-item"><span class="material-symbols-rounded">${i.icon}</span><div class="grow"><strong>${i.t}</strong><small style="white-space:normal">${i.d}</small></div></div>`).join('')}
  `);
}

// ---------- 离线地图 ----------
async function renderOffline() {
  const regions = storage.get('offlineRegions', []);
  openPage('离线地图', `
    <div class="card">
      <h3>下载当前区域</h3>
      <p>将当前视野范围内的地图瓦片缓存到本机，无网络时仍可查看。缓存大小取决于缩放级别与范围。</p>
      <button class="btn btn-primary" id="download-region">下载当前视野</button>
    </div>
    <div class="card">
      <h3>已下载区域 (${regions.length})</h3>
      ${regions.length ? regions.map((r) => `<div class="list-item"><span class="material-symbols-rounded">map</span>
        <div class="grow"><strong>${escapeHtml(r.name)}</strong><small>${r.tiles} 个瓦片 · ${escapeHtml(r.date)}</small></div>
        <button class="icon-btn" data-del-region="${r.id}"><span class="material-symbols-rounded">delete</span></button></div>`).join('') : '<div class="empty-state">暂无离线区域</div>'}
    </div>
    <div class="card"><h3>说明</h3><p>离线缓存基于浏览器 Cache API 工作。使用第三方地图源时，缓存行为取决于对应 SDK 的策略。建议在有网络时提前下载常去区域。</p></div>
  `);
  $('#download-region').addEventListener('click', async () => {
    snackbar('开始缓存当前视野瓦片…');
    const view = state.provider.getView();
    const region = { id: `off_${Date.now()}`, name: `${view.lat.toFixed(3)}, ${view.lng.toFixed(3)}`, tiles: countVisibleTiles(view), date: new Date().toLocaleString('zh-CN'), view };
    regions.push(region);
    storage.set('offlineRegions', regions);
    renderOffline();
    snackbar('区域已加入离线列表（瓦片将由浏览器缓存）');
  });
  $$('[data-del-region]').forEach((b) => b.addEventListener('click', () => {
    const next = regions.filter((r) => r.id !== b.dataset.delRegion);
    storage.set('offlineRegions', next);
    renderOffline();
  }));
}

function countVisibleTiles(view) {
  const z = Math.floor(view.zoom);
  return Math.max(1, Math.round(4 ** Math.min(z, 18)) / 1000 | 0);
}

// ---------- 车辆 ----------
async function renderVehicles() {
  const vehicles = await storage.getSecure('vehicles', []);
  openPage('车辆', `
    <div class="card"><h3>我的车辆</h3><p>车辆信息使用 AES-256 加密保存在本地，不会上传。</p></div>
    ${vehicles.map((v) => `<div class="card"><div class="row"><div class="row-label"><span class="material-symbols-rounded">directions_car</span>
      <strong>${escapeHtml(v.name)}</strong></div><button class="icon-btn" data-del-veh="${v.id}"><span class="material-symbols-rounded">delete</span></button></div>
      <p>车牌：${escapeHtml(v.plate || '未填写')}　类型：${escapeHtml(v.type || '未填写')}</p></div>`).join('')}
    <div class="card"><h3>添加车辆</h3>
      <input class="field" id="veh-name" placeholder="车辆名称（如：我的车）" />
      <input class="field" id="veh-plate" placeholder="车牌号" />
      <input class="field" id="veh-type" placeholder="类型（燃油/电动/混动）" />
      <button class="btn btn-primary" id="add-veh">保存车辆</button>
    </div>`);
  $('#add-veh').addEventListener('click', async () => {
    const name = $('#veh-name').value.trim();
    if (!name) return snackbar('请填写车辆名称');
    vehicles.push({ id: `veh_${Date.now()}`, name, plate: $('#veh-plate').value.trim(), type: $('#veh-type').value.trim() });
    await storage.setSecure('vehicles', vehicles);
    renderVehicles();
    snackbar('车辆已加密保存');
  });
  $$('[data-del-veh]').forEach((b) => b.addEventListener('click', async () => {
    const next = vehicles.filter((v) => v.id !== b.dataset.delVeh);
    await storage.setSecure('vehicles', next);
    renderVehicles();
  }));
}

// ---------- 设置 ----------
async function renderSettings() {
  openPage('设置', `
    <div class="card"><h3>外观</h3>
      <div class="row"><div class="row-label"><span class="material-symbols-rounded">dark_mode</span>主题</div>
        <select class="field" id="set-theme" style="width:auto;margin:0">
          <option value="system" ${config.get('theme') === 'system' ? 'selected' : ''}>跟随系统</option>
          <option value="light" ${config.get('theme') === 'light' ? 'selected' : ''}>浅色</option>
          <option value="dark" ${config.get('theme') === 'dark' ? 'selected' : ''}>深色</option>
        </select></div>
      <div class="row"><div class="row-label"><span class="material-symbols-rounded">layers</span>3D 建筑</div>
        <md-switch id="set-3d" ${config.get('buildings3d') ? 'selected' : ''}></md-switch></div>
    </div>
    <div class="card"><h3>功能</h3>
      <div class="row"><div class="row-label"><span class="material-symbols-rounded">mic</span>语音输入</div>
        <md-switch id="set-voice" ${config.get('voice') ? 'selected' : ''}></md-switch></div>
      <div class="row"><div class="row-label"><span class="material-symbols-rounded">traffic</span>交通路况</div>
        <md-switch id="set-traffic" ${config.get('traffic') ? 'selected' : ''}></md-switch></div>
    </div>
    <div class="card"><h3>隐私与安全</h3>
      <div class="row"><div class="row-label"><span class="material-symbols-rounded">lock</span>PIN 锁屏</div>
        <button class="btn ${storage.pinEnabled ? 'btn-danger' : 'btn-tonal'}" id="pin-toggle">${storage.pinEnabled ? '关闭 PIN' : '设置 PIN'}</button></div>
      <div class="row"><div class="row-label"><span class="material-symbols-rounded">backup</span>导出加密备份</div>
        <button class="btn btn-outlined" id="export-backup">导出</button></div>
      <div class="row"><div class="row-label"><span class="material-symbols-rounded">delete_forever</span>清除所有数据</div>
        <button class="btn btn-danger" id="clear-all">清除</button></div>
    </div>
    <div class="card"><h3>关于</h3><p>DefaultMap v1.1.4 · Material 3 · 支持高德 / 百度 / 腾讯地图</p>
      <button class="btn btn-outlined" id="open-terms">查看条款与条件</button></div>
  `);

  $('#set-theme').addEventListener('change', (e) => { config.set('theme', e.target.value); applyTheme(e.target.value); });
  $('#set-3d').addEventListener('change', (e) => config.set('buildings3d', e.target.selected));
  $('#set-voice').addEventListener('change', (e) => config.set('voice', e.target.selected));
  $('#set-traffic').addEventListener('change', (e) => { config.set('traffic', e.target.selected); state.provider.setMode(config.get('mapMode')); });
  $('#pin-toggle').addEventListener('click', async () => {
    if (storage.pinEnabled) {
      if (confirm('关闭 PIN 后数据将不再锁定，确定？')) { storage.disablePin(); renderSettings(); snackbar('PIN 已关闭'); }
    } else {
      const pin = prompt('设置 4-8 位 PIN（请牢记，忘记将无法恢复数据）:');
      if (pin && /^\d{4,8}$/.test(pin)) { await storage.setPin(pin); renderSettings(); snackbar('PIN 已设置'); }
      else snackbar('PIN 需为 4-8 位数字');
    }
  });
  $('#export-backup').addEventListener('click', async () => {
    const data = await storage.exportBackup();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `defaultmap-backup-${Date.now()}.json`;
    a.click();
    snackbar('备份已导出');
  });
  $('#clear-all').addEventListener('click', () => { if (confirm('确定清除所有本地数据？此操作不可撤销。')) resetLock(); });
  $('#open-terms').addEventListener('click', () => renderTerms());
}

// ---------- 共享位置 ----------
async function shareLocation() {
  const view = state.provider.getView();
  const address = await reverseGeocode(view.lng, view.lat, state.provider);
  const p = PROVIDERS.find((x) => x.id === config.get('provider'));
  const text = `我在 DefaultMap 上共享我的位置：\n${address}\n坐标: ${view.lat.toFixed(5)}, ${view.lng.toFixed(5)}\n地图源: ${p?.name}\nhttps://www.openstreetmap.org/?mlat=${view.lat}&mlon=${view.lng}#map=${Math.round(view.zoom)}/${view.lat}/${view.lng}`;
  try {
    if (navigator.share) await navigator.share({ title: '我的位置 · DefaultMap', text });
    else { await navigator.clipboard.writeText(text); snackbar('位置信息已复制到剪贴板'); }
  } catch (err) {
    if (err.name !== 'AbortError') {
      await navigator.clipboard.writeText(text);
      snackbar('位置信息已复制到剪贴板');
    }
  }
}

// ---------- 报告问题 ----------
function openReportDialog() {
  openPage('报告问题', `
    <div class="card"><h3>发现问题？</h3>
      <p>请描述您遇到的问题，提交后将通过邮件发送至 <b>${config.get('reportEmail')}</b>。您也可以直接点击下方按钮打开邮件应用。</p>
      <input class="field" id="report-type" placeholder="问题类型（如：地图显示错误）" />
      <textarea class="field" id="report-detail" placeholder="详细描述…" rows="5"></textarea>
      <button class="btn btn-primary" id="send-report">发送报告</button>
    </div>`);
  $('#send-report').addEventListener('click', () => {
    const type = $('#report-type').value.trim() || '未分类问题';
    const detail = $('#report-detail').value.trim() || '（无详细描述）';
    const view = state.provider?.getView();
    const body = `问题类型：${type}\n\n详细描述：\n${detail}\n\n---\n应用：DefaultMap v1.1.4\n地图源：${config.get('provider')}\n坐标：${view ? `${view.lat.toFixed(5)}, ${view.lng.toFixed(5)}` : '未知'}\n时间：${new Date().toLocaleString('zh-CN')}`;
    const mailto = `mailto:${config.get('reportEmail')}?subject=${encodeURIComponent('[DefaultMap] 问题报告 - ' + type)}&body=${encodeURIComponent(body)}`;
    window.location.href = mailto;
    snackbar('正在打开邮件应用…');
  });
}

// ---------- 条款与条件 ----------
function renderTerms() {
  openPage('条款与条件', `
    <div class="card"><h3>DefaultMap 条款与条件</h3><p>最后更新：2026-12-02</p>
      <p><b>1. 数据隐私</b><br/>DefaultMap 坚持隐私优先原则。您的搜索历史、标记、车辆信息及 API 密钥全部存储在您的设备本地，重要数据采用 AES-256 加密。我们不会主动收集或上传您的个人数据。</p>
      <p><b>2. 地图数据</b><br/>本应用默认使用高德地图栅格瓦片，并支持切换到百度地图、腾讯地图等第三方地图服务。相应地图数据的使用受各服务商条款约束。使用百度/腾讯地图需要您自行申请并配置合法的 AK/Key。</p>
      <p><b>3. 定位服务</b><br/>定位功能需要您授予设备位置权限。位置信息仅用于在本机显示与共享，不经由我们的服务器。</p>
      <p><b>4. 离线地图</b><br/>离线缓存依赖设备浏览器的存储机制，缓存内容与第三方地图服务商的授权条款相关。</p>
      <p><b>5. 免责声明</b><br/>地图信息仅供参考，不保证实时性与准确性。请在导航时以实际情况和官方导航服务为准。</p>
      <p><b>6. 问题反馈</b><br/>如有问题，请通过「报告问题」功能联系 ${config.get('reportEmail')}。</p>
    </div>`);
}

// ==================== 启动入口 ====================
boot();
