import * as THREE from 'three';
import { resolveQuality } from '../core/quality.mjs';
import { normalizeObject, seededRandom, disposeHierarchy } from '../core/geometry.mjs';
import { assertAdapterHandle, validateParams } from '../core/contract.mjs';
import { LookPipeline } from './look-pipeline.mjs';
import { CameraDirector } from './camera-director.mjs';

const SAFE_ID = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;
const SAFE_ADAPTER = /^[a-z][a-z0-9-]{1,63}$/;

export class StageRunner {
  constructor({ canvas, forceSoftware = false } = {}) {
    this.canvas = canvas || document.createElement('canvas');
    if (!this.canvas.parentElement) document.body.appendChild(this.canvas);
    this.forceSoftware = forceSoftware;
    this.modules = [];
    this.objects = new Map();
    this.elapsed = 0;
    this.frame = 0;
    this.contextErrors = [];
    this.disposed = false;
  }

  async init(spec, { quality = spec.quality || 'balanced', fast = false } = {}) {
    if (!spec || !Array.isArray(spec.modules)) throw new Error('scene.json requires a modules array.');
    this.spec = spec;
    this.fps = spec.fps ?? 24;
    if (this.fps !== 24) throw new Error('Only the deterministic cinematic 24 FPS clock is supported.');
    const requested = resolveQuality({ quality, fast, software: this.forceSoftware });
    if (spec.mode === 'verify') requested.shadowMap = 0; // Isolate adapter-owned GPU resources, not shared shadow targets.
    const aspect = spec.aspect || '9:16';
    if (aspect === '16:9') [requested.width, requested.height] = [requested.height, requested.width];
    else if (aspect !== '9:16') throw new Error("Scene aspect must be '9:16' or '16:9'.");
    this.quality = Object.freeze(requested);
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas, antialias: !this.quality.simplifiedShaders,
      preserveDrawingBuffer: true, powerPreference: 'high-performance',
      alpha: false, precision: this.quality.softwareFallback ? 'mediump' : 'highp',
    });
    const gl = this.renderer.getContext();
    const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
    const rendererName = debugInfo ? gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    this.device = {
      vendor: debugInfo ? gl.getParameter(debugInfo.UNMASKED_VENDOR_WEBGL) : 'unknown',
      renderer: rendererName,
      webgl: gl.getParameter(gl.VERSION),
      software: this.forceSoftware || /swiftshader|llvmpipe|software|basic render|lavapipe/i.test(rendererName),
    };
    if (this.device.software) {
      this.device.mode = 'software';
      if (!this.forceSoftware) {
        this.quality = Object.freeze({ ...this.quality,
          shadowMap: Math.min(this.quality.shadowMap,1024),
          particles: Math.min(this.quality.particles,900),
          post: 'off', simplifiedShaders: true,
          preferSoftware: true, softwareFallback: true,
        });
        this.renderer.setPixelRatio(1);
        this.renderer.setSize(this.quality.width, this.quality.height, false);
      }
    }
    else this.device.mode = 'hardware_webgl2';
    this.renderer.setPixelRatio(this.quality.pixelRatio);
    this.renderer.setSize(this.quality.width, this.quality.height, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1;
    this.renderer.shadowMap.enabled = this.quality.shadowMap > 0;
    this.renderer.shadowMap.type = this.quality.simplifiedShaders ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
    this.renderer.debug.checkShaderErrors = true;
    if (spec.mode === 'verify') this.installTextureTracer();
    this.renderer.debug.onShaderError = (context, program, vertex, fragment) => {
      console.error('STAGE_SHADER_ERROR', context.getProgramInfoLog(program), context.getShaderInfoLog(vertex), context.getShaderInfoLog(fragment));
    };
    // An external repository may update objects, but cannot start another render loop.
    this.renderer.setAnimationLoop = callback => {
      if (callback) throw new Error('External render loops are forbidden. Use update(dt, elapsed).');
    };
    this.canvas.addEventListener('webglcontextlost', () => { this.contextErrors.push('webglcontextlost'); });
    this.scene = new THREE.Scene();
    this.scene.name = spec.name || 'stage-scene';
    this.camera = spec.camera?.projection === 'orthographic'
      ? new THREE.OrthographicCamera(-4, 4, 2, -2, .01, 600)
      : new THREE.PerspectiveCamera(spec.camera?.fov || 43, this.quality.width / this.quality.height, 0.05, 600);
    this.camera.aspect = this.quality.width / this.quality.height;
    if (this.camera.isOrthographicCamera) this.camera.userData.viewHeightMeters = Number(spec.camera?.frustumHeightMeters ?? 3);
    this.camera.position.set(5, 3.2, 7);
    this.camera.lookAt(0, 0.6, 0);
    let terrainHeight = () => 0;
    this.ctx = {
      scene: this.scene, camera: this.camera, renderer: this.renderer, quality: this.quality,
      getTerrainHeight: (x, z) => terrainHeight(x, z),
      setTerrainHeight: fn => { terrainHeight = fn; },
      seededRandom,
      getObject: id => this.objects.get(id)?.root,
      addObject: (object, id, options = {}) => this.addObject(object, id, options),
      environment: Object.freeze({
        get lightning() { return 0; },
        get preset() { return 'realistic_day'; },
      }),
      sceneSeed: spec.seed ?? 71023,
      mode: spec.mode || 'production',
    };
    this.look = new LookPipeline(this.ctx, spec.look || 'realistic_day', spec.lookOptions || {});
    if (spec.lookOptions?.envUrl) await this.look.loadCustomEnvironment();
    this.ctx.environment = this.look.environment;
    if (spec.mode === 'verify') {
      // Warm renderer-owned PBR/BRDF resources as well as the sky. Otherwise
      // first-use shared shader resources would be misreported as actor leaks.
      const warm = new THREE.Mesh(
        new THREE.SphereGeometry(.1, 8, 6),
        new THREE.MeshStandardMaterial({ roughness: .5, metalness: .5 }),
      );
      this.scene.add(warm);
      this.renderer.render(this.scene, this.camera);
      this.scene.remove(warm);
      warm.geometry.dispose(); warm.material.dispose();
      this.renderer.render(this.scene, this.camera);
      this.baselineMemory = {
        geometries: this.renderer.info.memory.geometries,
        textures: this.renderer.info.memory.textures,
      };
    }
    this.registry = await (await fetch('/registry.json')).json();
    const ordered = this.sortModules(spec.modules);
    for (const state of ordered) await this.mountModule(state);
    this.director = new CameraDirector(spec.shots || [], this.objects, { aspect: this.camera.aspect, projection: spec.camera?.projection || 'perspective', frustumHeight: this.camera.userData.viewHeightMeters || 3 });
    this.director.apply(this.camera, 0);
    this.look.setTransition(this.director.transitionState);
    this._updateModules(0, 0);
    this.renderer.render(this.scene, this.camera);
    return this;
  }

  installTextureTracer() {
    this.textureTrace = [];
    const memory = this.renderer.info.memory;
    let current = memory.textures;
    Object.defineProperty(memory, 'textures', {
      configurable: true,
      get: () => current,
      set: value => {
        const delta = value - current;
        if (delta !== 0 && this.textureTrace.length < 80) this.textureTrace.push({ delta, stack: new Error().stack });
        current = value;
      },
    });
    this.textureUploads = [];
    const gl = this.renderer.getContext();
    for (const kind of ['texImage2D','texStorage2D']) {
      const original = gl[kind]?.bind(gl);
      if (!original) continue;
      gl[kind] = (...args) => {
        const source = args.at(-1);
        if (this.textureUploads.length < 160) this.textureUploads.push({ kind, count: args.length,
          sourceType: source?.constructor?.name || typeof source,
          sourceWidth: source?.width, sourceHeight: source?.height, sourceBytes: source?.byteLength,
          args: args.slice(0, -1).filter(x => typeof x !== 'object'),
        });
        return original(...args);
      };
    }
  }

  sortModules(bindings) {
    for (const binding of bindings) {
      if (!SAFE_ADAPTER.test(binding.adapter || '')) throw new Error(`Unsafe or invalid adapter id '${binding.adapter}'.`);
      if (!SAFE_ID.test(binding.id || '')) throw new Error(`Object id '${binding.id}' must be unique and safe.`);
      if (!this.registry.adapters[binding.adapter]) throw new Error(`Unknown adapter '${binding.adapter}' in registry.json.`);
    }
    const ids = new Set(bindings.map(x => x.id));
    if (ids.size !== bindings.length) throw new Error('Every mounted object requires a unique id.');
    const pending = new Map(bindings.map(binding => [binding.id, binding]));
    const visited = new Set(), ordered = [];
    const visit = binding => {
      if (visited.has(binding.id)) return;
      visited.add(binding.id);
      const definition = this.registry.adapters[binding.adapter];
      for (const required of definition.requires || []) {
        const source = bindings.find(x => x.adapter === required);
        if (!source) throw new Error(`${binding.adapter} requires adapter '${required}'.`);
        visit(source);
      }
      ordered.push({ binding, definition });
    };
    [...bindings].sort((a, b) => {
      const pri = id => ({ terrain: 0, 'glb-actor': 10, weather: 20 })[id] ?? 50;
      return pri(a.adapter) - pri(b.adapter);
    }).forEach(visit);
    return ordered;
  }

  async mountModule({ binding, definition }) {
    const moduleUrl = definition.module;
    if (typeof moduleUrl !== 'string' || !moduleUrl.startsWith('/adapters/')) {
      throw new Error(`Unsafe module path '${moduleUrl}' in registry.`);
    }
    const library = await import(moduleUrl);
    if (typeof library.default?.mount !== 'function') throw new Error(`${binding.adapter}: StageModule.mount(ctx, params) is required.`);
    const params = validateParams(library.paramsSchema || definition.paramsSchema, { ...(binding.params || {}), id: binding.id });
    const state = { binding, definition, params, mounted: null, normalized: null };
    this.modules.push(state);
    state.mounted = assertAdapterHandle(await library.default.mount(this.ctx, params), binding.id);
    if (!state.normalized) throw new Error(`${binding.id}: mounted root did not pass ctx.addObject() and normalizeObject().`);
    return state;
  }

  addObject(root, id, options = {}) {
    if (!SAFE_ID.test(id || '') || this.objects.has(id)) throw new Error(`Unsafe or duplicate mounted object id '${id}'.`);
    const normalized = normalizeObject(root, options);
    normalized.name = id;
    this.scene.add(normalized);
    this.objects.set(id, { root: normalized, bounds: normalized.userData.stageBounds.clone() });
    this.modules[this.modules.length - 1].normalized = normalized;
    return normalized;
  }

  getObject(id) { return this.objects.get(id)?.root; }

  _updateModules(dt, elapsed) {
    this.look.update(dt, elapsed);
    for (const module of this.modules) module.mounted.update(dt, elapsed);
    this.director?.apply(this.camera, elapsed);
    this.look?.setTransition(this.director?.transitionState);
    this.look?.updateFocus(this.camera);
  }

  step(dt = 1 / this.fps) {
    if (this.disposed) throw new Error('StageRunner is already disposed.');
    if (Math.abs(dt - 1 / this.fps) > 1e-10) throw new Error(`Export step must be exactly 1/${this.fps}s, received ${dt}.`);
    this.elapsed += dt;
    this.frame++;
    this._updateModules(dt, this.elapsed);
  }

  /** Deterministic random-access preview. Repos with seek use it; others replay 1/24s updates. */
  async seek(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) throw new RangeError('seek seconds must be finite and nonnegative.');
    const frames = Math.round(seconds * this.fps);
    if (Math.abs(frames / this.fps - seconds) > 1e-7) throw new RangeError('Seek time must fall on a 24 FPS frame boundary.');
    this.elapsed = 0; this.frame = 0;
    for (let index = this.modules.length - 1; index >= 0; index--) {
      const module = this.modules[index];
      if (module.mounted.seek) module.mounted.seek(0);
      else {
        const snapshot = { binding: module.binding, definition: module.definition };
        await this.disposeModule(module);
        const replacementIndex = this.modules.indexOf(module);
        if (replacementIndex >= 0) this.modules.splice(replacementIndex, 1);
        this.modules.splice(index, 0, await this.mountModule(snapshot));
      }
    }
    for (let frame = 0; frame < frames; frame++) this.step();
    if (!frames) this._updateModules(0, 0);
  }

  renderFrame() {
    if (this.disposed) throw new Error('StageRunner is already disposed.');
    if (this.quality.post !== 'off' && this.look.composer) this.look.composer.render();
    else this.renderer.render(this.scene, this.camera);
    const glError = this.renderer.getContext().getError();
    if (glError !== this.renderer.getContext().NO_ERROR) throw new Error(`WebGL error ${glError}`);
    if (this.contextErrors.length) throw new Error(this.contextErrors.join('; '));
  }

  memory() {
    return {
      geometries: this.renderer.info.memory.geometries,
      textures: this.renderer.info.memory.textures,
      objects: this.scene.children.length,
      frame: this.frame, elapsed: this.elapsed,
    };
  }

  pixelDigest(sampleSize = 96) {
    const gl = this.renderer.getContext();
    const width = this.quality.width, height = this.quality.height;
    const pixels = new Uint8Array(width * height * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    const digest = [];
    // Compare averaged native-pixel blocks across the entire frame.
    // Sparse samples miss small actors, gear markers and text.
    const columns = 12, rows = Math.max(1, Math.ceil(sampleSize / columns));
    for (let row = 0; row < rows; row++) {
      const y0 = Math.floor(row * height / rows), y1 = Math.floor((row + 1) * height / rows);
      for (let col = 0; col < columns; col++) {
        const x0 = Math.floor(col * width / columns), x1 = Math.floor((col + 1) * width / columns);
        let r = 0, g = 0, b = 0, count = 0;
        for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
          const offset = (y * width + x) * 4;
          r += pixels[offset]; g += pixels[offset+1]; b += pixels[offset+2]; count++;
        }
        if (count) digest.push(r/count,g/count,b/count);
      }
    }
    return digest;
  }

  async capture(type = 'png', quality = 0.92) {
    const blob = await new Promise(resolve => this.canvas.toBlob(resolve, `image/${type}`, quality));
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = '';
    for (let offset = 0; offset < bytes.length; offset += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
    }
    return btoa(binary);
  }

  async disposeModule(module) {
    if (!module.mounted) return;
    if (this.ctx.mode === 'verify') module.disposedHandle = module.mounted;
    module.mounted.dispose();
    if (module.normalized && module.normalized.userData.ownsResources !== false) disposeHierarchy(module.normalized, { scene: this.scene });
    for (const [key, value] of this.objects) {
      if (value.root === module.normalized) this.objects.delete(key);
    }
    module.mounted = null;
  }

  async disposeModules() {
    for (let i = this.modules.length - 1; i >= 0; i--) await this.disposeModule(this.modules[i]);
    this.modules.length = 0;
    this.objects.clear();
    if (this.ctx.mode === 'verify') this.look?.resetTransientResources();
    if (this.ctx) this.ctx.setTerrainHeight(() => 0);
  }

  async dispose() {
    if (this.disposed) return;
    this.disposed = true;
    await this.disposeModules();
    this.look?.dispose();
    this.look = null;
    if (this.ctx) this.ctx.setTerrainHeight(() => 0);
    this.renderer.info.reset();
    this.renderer.dispose();
  }
}
