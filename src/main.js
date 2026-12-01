import './style.css';
import { detectCapabilities } from './capability.js';
import { createApp } from './app.js';

const env = detectCapabilities();
const app = createApp(env);
const container = document.getElementById('map');

async function loadEngine() {
  if (env.engine === 'gl') {
    try {
      const { createGlEngine } = await import('./engines/gl.js');
      return await createGlEngine(container, { ...env, callbacks: app.callbacks, startWithIntro: app.planStart().wantIntro });
    } catch (err) {
      console.warn('3D 地图初始化失败，改用 2D 简易地图', err);
      container.innerHTML = '';
      container.className = '';
    }
  }
  const { createLiteEngine } = await import('./engines/lite.js');
  return createLiteEngine(container, { ...env, callbacks: app.callbacks });
}

loadEngine().then((engine) => {
  if (import.meta.env.DEV) window.__engine = engine;
  return app.start(engine);
});
