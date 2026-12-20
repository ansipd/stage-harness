export const QUALITY_PROFILES = Object.freeze({
  cpu_safe: Object.freeze({
    id: 'cpu_safe', width: 720, height: 1280, shadowMap: 512,
    pixelRatio: 1, particles: 900, post: 'off', maxTextures: 4,
    simplifiedShaders: true, preferSoftware: false, ramBudgetBytes: 2 * 1024 ** 3,
  }),
  low: Object.freeze({
    id: 'low', width: 720, height: 1280, shadowMap: 1024,
    pixelRatio: 1, particles: 1400, post: 'off', maxTextures: 6,
    simplifiedShaders: true, preferSoftware: false,
  }),
  balanced: Object.freeze({
    id: 'balanced', width: 1080, height: 1920, shadowMap: 2048,
    pixelRatio: 1, particles: 4500, post: 'bloom', maxTextures: 12,
    simplifiedShaders: false, preferSoftware: false,
  }),
  balanced_fast: Object.freeze({
    id: 'balanced_fast', width: 720, height: 1280, shadowMap: 1024,
    pixelRatio: 1, particles: 1800, post: 'light', maxTextures: 8,
    simplifiedShaders: true, preferSoftware: false,
  }),
});

export function selectQuality(id = 'balanced', software = false) {
  const profile = QUALITY_PROFILES[id];
  if (!profile) throw new Error(`Unknown quality profile '${id}'. Available: ${Object.keys(QUALITY_PROFILES).join(', ')}`);
  if (!software) return { ...profile };
  return {
    ...profile, id: `${profile.id}_software`, softwareFallback: true,
    shadowMap: Math.min(profile.shadowMap, 1024),
    pixelRatio: Math.min(profile.pixelRatio, 1),
    particles: Math.min(profile.particles, 900),
    post: 'off', simplifiedShaders: true, preferSoftware: true,
  };
}

export function resolveQuality({ quality = 'cpu_safe', fast = false, software = false } = {}) {
  return selectQuality(fast && quality === 'balanced' ? 'balanced_fast' : quality, software);
}
