import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';

export function stormPulse(seconds) {
  if (!Number.isFinite(seconds)) return 0;
  for (const [base, strength] of [[2, 1], [2.2, 0.76], [4, 0.9], [4.18, 0.46]]) {
    if (seconds >= base && seconds < base + 0.09) return strength;
  }
  return 0;
}

const PRESETS = {
  realistic_day: {
    skyTop: 0x396db1, skyBottom: 0xd2dfee, fog: 0xabc5d7, density: 0.007,
    hemi: 1.65, sun: 3.1, sunColor: 0xffedc2, fill: 0.45, exposure: 1.04, post: 0.055,
    vignette: 0.14, warmth: 0.02,
  },
  realistic_storm: {
    skyTop: 0x101b32, skyBottom: 0x607082, fog: 0x526477, density: 0.022,
    hemi: 0.72, sun: 0.7, sunColor: 0xb0c6ea, fill: 0.24, exposure: 0.88, post: 0.09,
    vignette: 0.26, warmth: -0.05,
  },
  anime_cinematic: {
    skyTop: 0x212e6c, skyBottom: 0xda8f99, fog: 0x645382, density: 0.009,
    hemi: 1.08, sun: 2.15, sunColor: 0xffc581, fill: 0.9, exposure: 1.12, post: 0.2,
    vignette: 0.2, warmth: 0.05,
  },
  realistic_kitchen: {
    skyTop: 0x0e1217, skyBottom: 0x221e1a, fog: 0x16191e, density: 0.065,
    hemi: 0.28, sun: 1.65, sunColor: 0xffe8c2, fill: 0.36, exposure: 0.78, post: 0.12,
    ibl: true, tightShadow: true, envIntensity: 0.58, rimColor: 0xffcb8c,
    vignette: 0.18, warmth: 0.03,
  },
  studio_product: {
    skyTop: 0x1c2430, skyBottom: 0x2f3947, fog: 0x232b36, density: 0.018,
    hemi: 0.55, sun: 2.25, sunColor: 0xfff6ea, fill: 0.85, exposure: 0.95, post: 0.08,
    ibl: true, tightShadow: true, envIntensity: 0.72, rimColor: 0x99d4ff,
    vignette: 0.16, warmth: 0.0,
  },
  golden_hour: {
    skyTop: 0x2b3e72, skyBottom: 0xf4b07c, fog: 0xcf8f6c, density: 0.011,
    hemi: 0.85, sun: 3.3, sunColor: 0xffb870, fill: 0.42, exposure: 0.98, post: 0.16,
    ibl: true, envIntensity: 0.42, rimColor: 0x8ea8e6,
    vignette: 0.22, warmth: 0.08,
  },
};

const CINEMATIC_GRADE_SHADER = {
  uniforms: {
    tDiffuse: { value: null },
    vignette: { value: 0.16 },
    warmth: { value: 0.0 },
    contrast: { value: 1.04 },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float vignette;
    uniform float warmth;
    uniform float contrast;
    varying vec2 vUv;
    void main(){
      vec4 tex = texture2D(tDiffuse, vUv);
      vec3 col = tex.rgb;
      col.r += warmth * 0.06;
      col.b -= warmth * 0.06;
      col = (col - 0.5) * contrast + 0.5;
      float d = distance(vUv, vec2(0.5));
      float vig = smoothstep(0.42, 0.92, d);
      col *= 1.0 - vig * vignette;
      gl_FragColor = vec4(clamp(col, 0.0, 1.0), tex.a);
    }
  `,
};

export class LookPipeline {
  constructor(ctx, preset, options = {}) {
    this.ctx = ctx;
    this.preset = PRESETS[preset] ? preset : 'realistic_day';
    if (!PRESETS[preset]) console.warn(`Unknown look '${preset}'; using realistic_day.`);
    if (options?.dof && !ctx.camera.isPerspectiveCamera) throw new Error('lookOptions.dof requires a perspective camera in the shared pipeline.');
    const base = PRESETS[this.preset];
    this.style = {
      ...base,
      exposure: Number.isFinite(options?.exposure) ? options.exposure : base.exposure,
      density: Number.isFinite(options?.fogDensity) ? options.fogDensity : base.density,
      envIntensity: Number.isFinite(options?.envIntensity) ? options.envIntensity : (base.envIntensity ?? 0.58),
      sun: Number.isFinite(options?.sunIntensity) ? Math.max(0, options.sunIntensity) : base.sun,
      rimColor: options?.rimColor ?? base.rimColor ?? 0xffcb8c,
      vignette: Number.isFinite(options?.vignette) ? options.vignette : (base.vignette ?? 0.16),
      warmth: Number.isFinite(options?.warmth) ? options.warmth : (base.warmth ?? 0.0),
      contrast: Number.isFinite(options?.contrast) ? options.contrast : 1.04,
      envUrl: options?.envUrl || null,
      dof: options?.dof && typeof options.dof === 'object' ? options.dof : null,
    };
    this.flash = 0;
    this.objects = [];
    this.scene = ctx.scene;
    this.scene.background = new THREE.Color(this.style.skyBottom);
    this.scene.fog = new THREE.FogExp2(this.style.fog, this.style.density);
    this.buildSky();
    this.buildEnvironment();
    this.buildRig();
    this.buildTransitionOverlay();
    ctx.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    ctx.renderer.toneMappingExposure = this.style.exposure;
    this.buildPost();
    const owner = this;
    this.environment = Object.freeze({
      get lightning() { return owner.flash; },
      get preset() { return owner.preset; },
      get fogColor() { return owner.style.fog; },
    });
  }

  buildSky() {
    const geometry = new THREE.SphereGeometry(240, this.ctx.quality.simplifiedShaders ? 12 : 24, 10);
    const material = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: {
        topColor: { value: new THREE.Color(this.style.skyTop) },
        bottomColor: { value: new THREE.Color(this.style.skyBottom) },
        time: { value: 0 },
        anime: { value: this.preset === 'anime_cinematic' ? 1 : 0 },
      },
      vertexShader: `varying vec3 vDirection;
        void main(){vDirection=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
      fragmentShader: `uniform vec3 topColor;uniform vec3 bottomColor;uniform float time;uniform float anime;
        varying vec3 vDirection;
        float hash(vec3 p){return fract(sin(dot(p,vec3(127.1,311.7,74.7)))*43758.5453);}
        void main(){
          float t=clamp(vDirection.y*.58+.42,0.,1.);
          vec3 col=mix(bottomColor,topColor,pow(t,.64));
          float cloud=sin(vDirection.x*11.+vDirection.z*7.+time*.014)*sin(vDirection.z*13.-vDirection.x*6.);
          col += smoothstep(.4,.99,cloud)*.025*(1.-t);
          if(anime>.5){vec3 cell=floor(vDirection*170.);float star=step(.996,hash(cell));col+=vec3(.85,.88,1.)*star*smoothstep(.1,.5,t);}
          gl_FragColor=vec4(col,1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.sky = new THREE.Mesh(geometry, material);
    this.sky.name = 'Shared atmospheric sky';
    this.sky.frustumCulled = false;
    this.scene.add(this.sky);
  }

  buildEnvironment() {
    if (!this.style.ibl && !this.style.envUrl) return;
    const pmrem = new THREE.PMREMGenerator(this.ctx.renderer);
    const room = new RoomEnvironment();
    this.envTarget = pmrem.fromScene(room, 0.04);
    this.scene.environment = this.envTarget.texture;
    if ('environmentIntensity' in this.scene) this.scene.environmentIntensity = this.style.envIntensity;
    room.dispose();
    pmrem.dispose();
  }

  /** Optional same-origin HDR environment map upgrade for hero GPU renders. */
  async loadCustomEnvironment() {
    if (!this.style.envUrl) return;
    const url = new URL(this.style.envUrl, location.origin);
    if (url.origin !== location.origin || !['http:', 'https:'].includes(url.protocol)) {
      throw new Error(`envUrl must be same-origin http/https: ${this.style.envUrl}`);
    }
    const loader = new RGBELoader();
    const hdr = await loader.loadAsync(url.href);
    const pmrem = new THREE.PMREMGenerator(this.ctx.renderer);
    const target = pmrem.fromEquirectangular(hdr);
    hdr.dispose();
    pmrem.dispose();
    if (this.envTarget) this.envTarget.dispose();
    this.envTarget = target;
    this.scene.environment = this.envTarget.texture;
    if ('environmentIntensity' in this.scene) this.scene.environmentIntensity = this.style.envIntensity;
  }

  buildTransitionOverlay() {
    const geom = new THREE.PlaneGeometry(4, 4);
    const mat = new THREE.MeshBasicMaterial({
      color: 0x000000, transparent: true, opacity: 0, depthTest: false, depthWrite: false, fog: false, toneMapped: false,
    });
    this.transitionQuad = new THREE.Mesh(geom, mat);
    this.transitionQuad.name = 'Director cut transition overlay';
    this.transitionQuad.position.set(0, 0, -0.2);
    this.transitionQuad.renderOrder = 9999;
    this.transitionQuad.visible = false;
    this.ctx.camera.add(this.transitionQuad);
    if (!this.ctx.camera.parent) this.scene.add(this.ctx.camera);
  }

  setTransition(state) {
    if (!this.transitionQuad) return;
    const alpha = Math.max(0, Math.min(1, Number(state?.alpha ?? 0)));
    this.transitionQuad.visible = alpha > 0.002;
    if (this.transitionQuad.visible) {
      this.transitionQuad.material.opacity = alpha;
      this.transitionQuad.material.color.setHex(state?.color ?? 0x000000);
    }
  }

  buildRig() {
    const style = this.style;
    this.hemi = new THREE.HemisphereLight(style.ibl ? 0xcad8ea : style.skyTop, 0x2a241f, style.hemi);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(style.sunColor, style.sun);
    if (style.tightShadow) {
      this.sun.position.set(1.2, 2.2, 1.4);
    } else if (this.preset === 'golden_hour') {
      this.sun.position.set(-18, 8.5, 14);
    } else {
      this.sun.position.set(-12, 22, 15);
    }
    this.sun.castShadow = this.ctx.quality.shadowMap > 0;
    const shadow = this.sun.shadow;
    shadow.mapSize.set(this.ctx.quality.shadowMap, this.ctx.quality.shadowMap);
    const bound = style.tightShadow ? 1.15 : 35;
    shadow.camera.left = -bound; shadow.camera.right = bound;
    shadow.camera.top = bound; shadow.camera.bottom = -bound;
    shadow.camera.near = style.tightShadow ? 0.2 : 0.5;
    shadow.camera.far = style.tightShadow ? 6.5 : 95;
    shadow.normalBias = style.tightShadow ? 0.012 : 0.045;
    shadow.bias = style.tightShadow ? -0.0004 : -0.00016;
    this.scene.add(this.sun);
    this.fill = new THREE.DirectionalLight(style.ibl ? 0x9fc4ec : 0x92b8de, style.fill);
    this.fill.position.set(style.ibl ? -1.8 : 12, style.ibl ? 1.1 : 9, style.ibl ? 1.0 : -14);
    this.scene.add(this.fill);
    if (style.ibl) {
      this.rim = new THREE.DirectionalLight(style.rimColor, this.preset === 'studio_product' ? 0.95 : 0.72);
      this.rim.position.set(-0.6, 1.6, -1.9);
      this.scene.add(this.rim);
    }
    if (this.preset === 'anime_cinematic') {
      this.rim = new THREE.PointLight(0x72d9ff, 22, 24, 2);
      this.rim.position.set(-3, 2.2, -5);
      this.scene.add(this.rim);
      const warm = new THREE.PointLight(0xffa65a, 10, 18, 2);
      warm.position.set(4, 1.3, 4); this.scene.add(warm); this.objects.push(warm);
    }
  }

  buildPost() {
    if (this.ctx.quality.post === 'off') return;
    const { renderer, scene, camera, quality } = this.ctx;
    this.composer = new EffectComposer(renderer);
    this.composer.addPass(new RenderPass(scene, camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(quality.width, quality.height), this.style.post, 0.38, this.preset === 'anime_cinematic' ? 0.86 : 1.2);
    this.composer.addPass(this.bloom);
    if (this.style.dof) {
      this.bokeh = new BokehPass(scene, camera, {
        focus: Number(this.style.dof.focus ?? 4.0),
        aperture: Number(this.style.dof.aperture ?? 0.00018),
        maxblur: Number(this.style.dof.maxblur ?? 0.006),
      });
      this.composer.addPass(this.bokeh);
    }
    this.grade = new ShaderPass(CINEMATIC_GRADE_SHADER);
    this.grade.uniforms.vignette.value = this.style.vignette;
    this.grade.uniforms.warmth.value = this.style.warmth;
    this.grade.uniforms.contrast.value = this.style.contrast;
    this.composer.addPass(this.grade);
    this.composer.addPass(new OutputPass());
  }

  updateFocus(camera = this.ctx.camera) {
    if (!this.bokeh) return;
    const options = this.style.dof;
    const point = options.focusOnTarget ? camera.userData.focusPoint : options.focusTarget;
    let focus = Number(point && options.focusOnTarget ? camera.position.distanceTo(point) : Number(options.focus ?? 4));
    if (Array.isArray(options.focusTarget) && options.focusTarget.length === 3 && options.focusTarget.every(Number.isFinite)) focus = camera.position.distanceTo(new THREE.Vector3(...options.focusTarget));
    if (!Number.isFinite(focus) || focus <= 0) throw new Error('Depth-of-field focus must resolve to a finite positive distance.');
    this.bokeh.uniforms.focus.value = focus;
  }

  update(dt, elapsed) {
    this.flash = this.preset === 'realistic_storm' ? stormPulse(elapsed) : 0;
    this.sky.material.uniforms.time.value = this.ctx.mode === 'verify' ? 0 : elapsed;
    if (this.preset === 'realistic_storm') {
      this.sun.intensity = this.style.sun + this.flash * 8.0;
      this.hemi.intensity = this.style.hemi + this.flash * 1.9;
      this.fill.intensity = this.style.fill + this.flash * 0.9;
    }
  }

  resetTransientResources() {
    this.sun?.shadow?.dispose();
  }

  dispose() {
    if (this.sky) {
      this.sky.removeFromParent();
      this.sky.geometry.dispose(); this.sky.material.dispose();
    }
    if (this.transitionQuad) {
      this.transitionQuad.removeFromParent();
      this.transitionQuad.geometry.dispose();
      this.transitionQuad.material.dispose();
      this.transitionQuad = null;
    }
    if (this.sun?.shadow) this.sun.shadow.dispose();
    if (this.envTarget) {
      this.scene.environment = null;
      this.envTarget.dispose();
      this.envTarget = null;
    }
    for (const object of [this.hemi, this.sun, this.fill, this.rim, ...this.objects]) object?.removeFromParent();
    this.composer?.dispose();
    for (const pass of this.composer?.passes || []) pass.dispose?.();
    this.composer = null;
  }
}
