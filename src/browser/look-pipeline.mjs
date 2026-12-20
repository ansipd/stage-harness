import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { disposeHierarchy } from '../core/geometry.mjs';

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
  },
  realistic_storm: {
    skyTop: 0x101b32, skyBottom: 0x607082, fog: 0x526477, density: 0.022,
    hemi: 0.72, sun: 0.7, sunColor: 0xb0c6ea, fill: 0.24, exposure: 0.88, post: 0.09,
  },
  anime_cinematic: {
    skyTop: 0x212e6c, skyBottom: 0xda8f99, fog: 0x645382, density: 0.009,
    hemi: 1.08, sun: 2.15, sunColor: 0xffc581, fill: 0.9, exposure: 1.12, post: 0.2,
  },
};

export class LookPipeline {
  constructor(ctx, preset) {
    this.ctx = ctx;
    this.preset = PRESETS[preset] ? preset : 'realistic_day';
    if (!PRESETS[preset]) console.warn(`Unknown look '${preset}'; using realistic_day.`);
    this.style = PRESETS[this.preset];
    this.flash = 0;
    this.objects = [];
    this.scene = ctx.scene;
    this.scene.background = new THREE.Color(this.style.skyBottom);
    this.scene.fog = new THREE.FogExp2(this.style.fog, this.style.density);
    this.buildEnvironment();
    this.buildSky();
    this.buildRig();
    ctx.renderer.toneMapping = this.preset === 'anime_cinematic' && ctx.quality.simplifiedShaders
      ? THREE.ACESFilmicToneMapping : THREE.ACESFilmicToneMapping;
    ctx.renderer.toneMappingExposure = this.style.exposure;
    this.buildPost();
    const owner = this;
    this.environment = Object.freeze({
      get lightning() { return owner.flash; },
      get preset() { return owner.preset; },
      get fogColor() { return owner.style.fog; },
    });
  }

  buildEnvironment() {
    const faces = [];
    for (let face = 0; face < 6; face++) {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 64;
      const g = canvas.getContext('2d');
      const gradient = g.createLinearGradient(0, 0, 0, 64);
      gradient.addColorStop(0, this.preset === 'realistic_storm' ? '#546881' : '#a8c4df');
      gradient.addColorStop(.55, '#a5adb5');
      gradient.addColorStop(1, '#41413d');
      g.fillStyle = gradient; g.fillRect(0, 0, 64, 64);
      g.fillStyle = this.preset === 'realistic_storm' ? '#8292a5' : '#fff1cf';
      if (face === 0 || face === 4) g.fillRect(11, 9, 14, 44);
      if (face === 1) { g.fillStyle = '#8194be'; g.fillRect(44, 18, 8, 34); }
      faces.push(canvas);
    }
    this.environmentTexture = new THREE.CubeTexture(faces);
    this.environmentTexture.colorSpace = THREE.SRGBColorSpace;
    this.environmentTexture.needsUpdate = true;
    this.pmrem = new THREE.PMREMGenerator(this.ctx.renderer);
    this.environmentTarget = this.pmrem.fromCubemap(this.environmentTexture);
    this.scene.environment = this.environmentTarget.texture;
    this.scene.environmentIntensity = this.preset === 'realistic_storm' ? .38 : .86;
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

  buildRig() {
    const style = this.style;
    this.hemi = new THREE.HemisphereLight(style.skyTop, 0x25302b, style.hemi);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(style.sunColor, style.sun);
    this.sun.position.set(-12, 22, 15);
    this.sun.castShadow = this.ctx.quality.shadowMap > 0;
    const shadow = this.sun.shadow;
    shadow.mapSize.set(this.ctx.quality.shadowMap, this.ctx.quality.shadowMap);
    shadow.camera.left = -35; shadow.camera.right = 35;
    shadow.camera.top = 35; shadow.camera.bottom = -35;
    shadow.camera.near = 0.5; shadow.camera.far = 95;
    shadow.normalBias = 0.045; shadow.bias = -0.00016;
    this.scene.add(this.sun);
    this.fill = new THREE.DirectionalLight(0x92b8de, style.fill);
    this.fill.position.set(12, 9, -14);
    this.scene.add(this.fill);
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
    this.composer.addPass(new OutputPass());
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
    this.scene.environment = null;
    this.environmentTarget?.dispose();
    this.environmentTexture?.dispose();
    this.pmrem?.dispose();
    if (this.sky) {
      this.sky.removeFromParent();
      this.sky.geometry.dispose(); this.sky.material.dispose();
    }
    if (this.sun?.shadow) this.sun.shadow.dispose();
    for (const object of [this.hemi, this.sun, this.fill, this.rim, ...this.objects]) object?.removeFromParent();
    this.composer?.dispose();
    for (const pass of this.composer?.passes || []) pass.dispose?.();
    this.composer = null;
  }
}
