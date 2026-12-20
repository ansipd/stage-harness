/**
 * Pure, deterministic timeline and physics helpers for the
 * "Why does a pot turn black when boiling eggs?" 30-second explainer.
 *
 * Units: seconds (24 FPS), metres (Y-up).
 */

export const DURATION_SEC = 30;
export const FPS = 24;

export const SHOT_TIMING = Object.freeze([
  { id: 'hook-close-up', fromSec: 0, toSec: 6 },
  { id: 'hidden-reaction-cutaway', fromSec: 6, toSec: 14 },
  { id: 'macro-oxidation', fromSec: 14, toSec: 22 },
  { id: 'lemon-fix-payoff', fromSec: 22, toSec: 30 },
]);

export function clamp01(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

export function smoothstep(edge0, edge1, x) {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

/**
 * Compute all animation states strictly from elapsed seconds so seek()
 * and step() always yield identical frames.
 */
export function computeTimelineState(rawElapsed) {
  const t = Number.isFinite(rawElapsed) ? Math.max(0, rawElapsed) : 0;

  // Cutaway opens cleanly for Shot 2 (6-14s), closes before Shot 4 (22s).
  // Kept slightly open only during 6.0-14.0s; transitions take ~0.75s.
  const openIn = smoothstep(5.85, 6.75, t);
  const openOut = 1 - smoothstep(13.6, 14.4, t);
  const cutaway = clamp01(openIn * openOut);

  // Inner wall oxidation (0 = bright brushed silver, 1 = dark charcoal patina).
  // Shot 1 (0-6s): creeps from 0.0 -> 0.42 so darkening is clearly visible in hook.
  // Shot 2 (6-14s): builds modestly 0.42 -> 0.56 while sulfur particles swirl.
  // Shot 3 (14-22s): resets to ~0.18 at start of macro shot? Better: smoothly
  // builds from clean-ish patch (0.20) in Shot 3? Wait: continuous progression
  // looks most believable AND lets Shot 3 dramatically show the spreading wave!
  // Let's keep Shot 1 subtle (0.0 -> 0.28), Shot 2 steady (0.28 -> 0.42),
  // Shot 3 dramatic hero spread (0.42 -> 0.96), Shot 4 holds dark until lemon hits,
  // then cleanWipe sweeps it back to 0.0!
  let oxidation = 0;
  if (t < 6) {
    oxidation = lerp(0.02, 0.30, smoothstep(0.6, 5.8, t));
  } else if (t < 14) {
    oxidation = lerp(0.30, 0.44, smoothstep(6.2, 13.8, t));
  } else if (t < 22) {
    oxidation = lerp(0.44, 0.96, smoothstep(14.3, 21.2, t));
  } else {
    oxidation = 0.96;
  }

  // Acid cleaning wipe (Shot 4 after lemon drops at ~23.5s)
  const cleanWipe = smoothstep(23.75, 27.6, t);

  // Effective average oxidation used for JS-driven props (e.g. water rim sheen)
  const effectiveOxidation = oxidation * (1 - cleanWipe);

  // Sulfur & mineral particle visibility
  const sulfurIn = smoothstep(4.5, 6.6, t);
  const sulfurOut = 1 - smoothstep(21.6, 22.8, t);
  const sulfurIntensity = clamp01(sulfurIn * sulfurOut);

  // Boiling vigor intensifies gently under heat
  const boilIntensity = lerp(0.62, 1.0, smoothstep(0, 6, t));

  // Hero lemon drop physics (drops in Shot 4, impacts water at 23.5s)
  const lemonDropStart = 22.55;
  const lemonImpactTime = 23.5;
  const lemonWaterY = 0.314; // relative to pot base height (sits cleanly at water surface!)
  let lemonVisible = false;
  let lemonY = 0.56;
  let lemonTiltX = 0.22;
  let lemonTiltZ = -0.35;
  let lemonSplashProgress = 0;
  let fizzIntensity = 0;

  if (t >= lemonDropStart) {
    lemonVisible = true;
    if (t < lemonImpactTime) {
      const u = clamp01((t - lemonDropStart) / (lemonImpactTime - lemonDropStart));
      // Accelerating gravity fall
      lemonY = lerp(0.60, lemonWaterY, u * u);
      lemonTiltX = lerp(0.85, 0.24, u);
      lemonTiltZ = lerp(-0.55, 0.18, u);
    } else {
      const dtImpact = t - lemonImpactTime;
      // Damped plunge & gentle simmer bobbing
      const plunge = Math.exp(-dtImpact * 3.1) * Math.sin(dtImpact * 7.8) * 0.055;
      const bob = Math.sin(dtImpact * 2.6) * 0.006;
      lemonY = lemonWaterY - 0.008 - plunge + bob;
      lemonTiltX = 0.18 + Math.sin(dtImpact * 2.1) * 0.06;
      lemonTiltZ = 0.12 + Math.cos(dtImpact * 1.7) * 0.05;
      lemonSplashProgress = clamp01(dtImpact / 1.4);
      // Fizzy effervescence bursts sharply on impact, fades after clean completes
      const fizzRise = smoothstep(0.0, 0.25, dtImpact);
      const fizzFade = 1 - smoothstep(3.6, 6.2, dtImpact);
      fizzIntensity = clamp01(fizzRise * fizzFade);
    }
  }

  // Subtle sulfur impact flash pulse during Shot 3 macro
  const impactStrength = t >= 14 && t <= 22 ? smoothstep(14.0, 15.2, t) * (1 - smoothstep(20.8, 22.0, t)) : 0;

  // Gas flame subtle flicker modulation (deterministic)
  const flameFlicker = 0.94 + 0.06 * Math.sin(t * 23.0) + 0.04 * Math.sin(t * 37.3 + 1.1);

  return {
    elapsed: t,
    cutaway,
    oxidation,
    cleanWipe,
    effectiveOxidation,
    sulfurIntensity,
    boilIntensity,
    impactStrength,
    lemonVisible,
    lemonY,
    lemonTiltX,
    lemonTiltZ,
    lemonSplashProgress,
    lemonImpactTime,
    fizzIntensity,
    flameFlicker,
  };
}
