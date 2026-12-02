/** 动态加载第三方地图 SDK，避免阻塞首屏，并支持按需切换 */

const loaded = new Map();

export function loadScript(src, globalName, timeout = 20000) {
  if (globalName && window[globalName]) return Promise.resolve(window[globalName]);
  if (loaded.has(src)) return loaded.get(src);

  const promise = new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${src}"]`);
    const timer = setTimeout(() => reject(new Error(`加载超时: ${src}`)), timeout);
    const cleanup = () => clearTimeout(timer);
    if (existing) {
      existing.addEventListener('load', () => { cleanup(); resolve(window[globalName]); }, { once: true });
      existing.addEventListener('error', () => { cleanup(); reject(new Error(`加载失败: ${src}`)); }, { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.onload = () => { cleanup(); resolve(window[globalName]); };
    script.onerror = () => { cleanup(); reject(new Error(`加载失败: ${src}`)); };
    document.head.appendChild(script);
  });
  loaded.set(src, promise);
  return promise;
}

export function loadCss(href) {
  if (document.querySelector(`link[href="${href}"]`)) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = href;
  document.head.appendChild(link);
}
