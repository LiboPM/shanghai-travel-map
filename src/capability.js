// 选择地图引擎与特效档位
// - gl：MapLibre GL（3D 建筑、地球开场、无人机游览、夜景光轨）
// - lite：Leaflet 2D（无 WebGL、或 WebGL 只有软件渲染时的兜底）
// URL 参数可强制指定：?engine=gl|lite  ?fx=high|low  ?theme=day|night  ?intro=1

const params = new URLSearchParams(location.search);

function storageGet(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function storageSet(key, value) {
  try {
    if (value == null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* 隐私模式等情况下忽略 */
  }
}

function probeWebGL() {
  const canvas = document.createElement('canvas');
  const release = (gl) => gl?.getExtension('WEBGL_lose_context')?.loseContext();
  try {
    const strict = { failIfMajorPerformanceCaveat: true };
    let gl = canvas.getContext('webgl2', strict) || canvas.getContext('webgl', strict);
    if (gl) {
      release(gl);
      return { ok: true, caveat: false };
    }
    const canvas2 = document.createElement('canvas');
    gl = canvas2.getContext('webgl2') || canvas2.getContext('webgl');
    if (gl) {
      release(gl);
      return { ok: true, caveat: true };
    }
  } catch {
    /* 视为不支持 */
  }
  return { ok: false, caveat: false };
}

function autoFx() {
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const mem = navigator.deviceMemory;
  if (reduced || (mem && mem <= 2)) return 'low';
  return 'high';
}

export function detectCapabilities() {
  const forcedEngine = params.get('engine') || storageGet('engine');
  const probe = probeWebGL();
  let engine = 'gl';
  let reason = '';
  if (forcedEngine === 'lite') {
    engine = 'lite';
    reason = 'user';
  } else if (!probe.ok) {
    engine = 'lite';
    reason = 'no-webgl';
  } else if (probe.caveat && forcedEngine !== 'gl') {
    // 只有软件渲染（GPU 被禁用或不受支持），3D 会很卡，默认改用 2D
    engine = 'lite';
    reason = 'software-webgl';
  }
  const chosenFx = params.get('fx') || storageGet('fx');
  const fx = chosenFx || autoFx();
  const theme = params.get('theme') || storageGet('theme') || 'night';
  const forceIntro = params.get('intro') === '1';
  const noIntro = params.get('intro') === '0';
  return { engine, reason, fx, fxAuto: !chosenFx, theme, forceIntro, noIntro, webgl: probe.ok };
}
