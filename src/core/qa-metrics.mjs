/**
 * Pure RGB image QA analyzer for deterministic visual defect detection.
 * Evaluates exposure, clipping, contrast, saturation, sharpness, and inter-shot change.
 */
export function analyzeRgbFrame(rgbBuffer, width, height) {
  const pixelCount = width * height;
  if (!rgbBuffer || rgbBuffer.length < pixelCount * 3) {
    throw new RangeError(`Expected at least ${pixelCount * 3} RGB bytes, got ${rgbBuffer?.length || 0}.`);
  }

  let lumaSum = 0;
  let lumaSqSum = 0;
  let shadowClip = 0;
  let highlightClip = 0;
  let satSum = 0;
  let rSum = 0, gSum = 0, bSum = 0;
  const hist = new Uint32Array(256);
  const luma = new Uint8Array(pixelCount);

  for (let i = 0; i < pixelCount; i++) {
    const o = i * 3;
    const r = rgbBuffer[o];
    const g = rgbBuffer[o + 1];
    const b = rgbBuffer[o + 2];
    const y = Math.min(255, Math.max(0, Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b)));
    luma[i] = y;
    hist[y]++;
    lumaSum += y;
    lumaSqSum += y * y;
    rSum += r; gSum += g; bSum += b;
    if (y <= 4) shadowClip++;
    if (y >= 251) highlightClip++;
    const maxC = Math.max(r, g, b);
    const minC = Math.min(r, g, b);
    satSum += maxC > 0 ? (maxC - minC) / maxC : 0;
  }

  const meanLuma = lumaSum / pixelCount;
  const variance = Math.max(0, lumaSqSum / pixelCount - meanLuma * meanLuma);
  const stdDev = Math.sqrt(variance);

  const percentile = p => {
    const target = pixelCount * p;
    let acc = 0;
    for (let i = 0; i < 256; i++) {
      acc += hist[i];
      if (acc >= target) return i;
    }
    return 255;
  };

  // Sampled Laplacian edge energy for sharpness/detail estimation.
  let edgeSum = 0;
  let edgeCount = 0;
  const stepY = Math.max(1, Math.floor(height / 180));
  const stepX = Math.max(1, Math.floor(width / 120));
  for (let y = 1; y < height - 1; y += stepY) {
    for (let x = 1; x < width - 1; x += stepX) {
      const idx = y * width + x;
      const lap = Math.abs(4 * luma[idx] - luma[idx - 1] - luma[idx + 1] - luma[idx - width] - luma[idx + width]);
      edgeSum += lap;
      edgeCount++;
    }
  }

  const metrics = {
    width,
    height,
    meanLuma: Number(meanLuma.toFixed(2)),
    p05Luma: percentile(0.05),
    p95Luma: percentile(0.95),
    stdDev: Number(stdDev.toFixed(2)),
    shadowClipPct: Number(((shadowClip / pixelCount) * 100).toFixed(2)),
    highlightClipPct: Number(((highlightClip / pixelCount) * 100).toFixed(2)),
    saturationMean: Number((satSum / pixelCount).toFixed(3)),
    sharpnessScore: Number((edgeCount ? edgeSum / edgeCount : 0).toFixed(2)),
    avgRgb: [
      Math.round(rSum / pixelCount),
      Math.round(gSum / pixelCount),
      Math.round(bSum / pixelCount),
    ],
  };

  const defects = [];
  if (metrics.meanLuma < 22) defects.push({ code: 'UNDEREXPOSED', severity: 'error', message: `Mean luminance ${metrics.meanLuma} is too dark (< 22).` });
  if (metrics.meanLuma > 225) defects.push({ code: 'OVEREXPOSED', severity: 'error', message: `Mean luminance ${metrics.meanLuma} is blown out (> 225).` });
  if (metrics.stdDev < 12) defects.push({ code: 'LOW_CONTRAST_OR_FLAT', severity: 'error', message: `Luminance stdDev ${metrics.stdDev} indicates a flat/blank frame (< 12).` });
  if (metrics.highlightClipPct > 12) defects.push({ code: 'HIGHLIGHT_CLIP', severity: 'warn', message: `${metrics.highlightClipPct}% of pixels are clipped white (> 12%).` });
  if (metrics.shadowClipPct > 45) defects.push({ code: 'SHADOW_CRUSH', severity: 'warn', message: `${metrics.shadowClipPct}% of pixels are crushed black (> 45%).` });
  if (metrics.sharpnessScore < 1.8) defects.push({ code: 'LOW_DETAIL', severity: 'warn', message: `Sharpness score ${metrics.sharpnessScore} is very low (< 1.8).` });

  return {
    ok: !defects.some(d => d.severity === 'error'),
    metrics,
    defects,
  };
}

/** Mean absolute RGB pixel difference in [0, 255] between two same-sized frames. */
export function framePixelDelta(rgbA, rgbB) {
  if (!rgbA || !rgbB || rgbA.length !== rgbB.length || rgbA.length === 0) {
    throw new Error('framePixelDelta requires two equal-length non-empty RGB buffers.');
  }
  const stride = Math.max(3, Math.floor(rgbA.length / 60000) * 3);
  let sum = 0;
  let count = 0;
  for (let i = 0; i < rgbA.length - 2; i += stride) {
    sum += Math.abs(rgbA[i] - rgbB[i]) + Math.abs(rgbA[i + 1] - rgbB[i + 1]) + Math.abs(rgbA[i + 2] - rgbB[i + 2]);
    count += 3;
  }
  return Number((sum / Math.max(1, count)).toFixed(2));
}
