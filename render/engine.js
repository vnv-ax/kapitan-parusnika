// RenderEngine: движок Babylon.js (WebGL 2, по желанию WebGPU), сцена, разрешение.
import { Engine, WebGPUEngine, Scene, Color4 } from '../vendor/babylon.js';

export async function createRenderEngine(canvas, opt) {
  let engine = null, backend = 'WebGL 2', fallback = '';
  if (opt.webgpu && navigator.gpu) {
    // отдельный холст: если WebGPU не поднимется, исходный останется пригоден для WebGL
    const gpuCanvas = canvas.cloneNode(false);
    try {
      if (!await WebGPUEngine.IsSupportedAsync) throw new Error('нет адаптера');
      canvas.replaceWith(gpuCanvas);
      engine = new WebGPUEngine(gpuCanvas, { antialias: opt.aa, powerPreference: 'high-performance' });
      // переводчики GLSL → WGSL Babylon загружает со своего CDN
      await Promise.race([engine.initAsync(), new Promise((_, no) => setTimeout(() => no(new Error('таймаут')), 15000))]);
      canvas = gpuCanvas; backend = 'WebGPU';
    } catch (e) {
      console.warn('WebGPU недоступен, остаёмся на WebGL 2:', e);
      fallback = String(e.message || e);
      if (gpuCanvas.isConnected) gpuCanvas.replaceWith(canvas);
      engine = null;
    }
  }
  if (!engine) {
    engine = new Engine(canvas, opt.aa, { powerPreference: 'high-performance', stencil: false, preserveDrawingBuffer: false }, false);
    if (engine.webGLVersion < 2) { engine.dispose(); throw new Error('нужен WebGL 2'); }
  }
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true; // координаты игры: +x — ост, +z — зюйд
  scene.clearColor = new Color4(0.5, 0.6, 0.7, 1);
  scene.skipPointerMovePicking = true;
  // сначала судно и берега, потом вода, небо последним: закрытые пиксели не считаются впустую
  const rank = sub => { const n = sub.getMesh().name; return n === 'sky' ? 3 : n === 'water' ? 2 : n === 'land' ? 1 : 0; };
  scene.setRenderingOrder(0, (a, b) => rank(a) - rank(b));

  let q = opt, dyn = 1;
  function resize() {
    const dpr = window.devicePixelRatio || 1;
    const ratio = Math.min(dpr, 2) * q.px * dyn / (dpr > 1.5 ? 1.25 : 1);
    engine.setHardwareScalingLevel(1 / Math.max(0.2, ratio));
    engine.resize();
  }
  return {
    engine, scene, canvas, backend, fallback,
    get dyn() { return dyn; },
    setQuality(next) { q = next; resize(); },
    setScale(k) { k = Math.max(0.3, Math.min(1, k)); if (Math.abs(k - dyn) < 0.002) return; dyn = k; resize(); },
    resize,
    render() { engine.beginFrame(); scene.render(); engine.endFrame(); }
  };
}
