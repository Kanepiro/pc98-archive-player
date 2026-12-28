// Evaluate the tails separately. A backlit frame can need both corrections.
const unit = n => Math.max(0, Math.min(1, n));
const luma = (p, i) => (54*p[i] + 183*p[i+1] + 19*p[i+2] + 128) >> 8;

export function distribution(pixels) {
  const bins = new Uint32Array(256);
  const stride = 4 * Math.max(1, Math.floor(pixels.length / (4*65536)));
  let count = 0, light = 0, dark = 0;
  for (let i = 0; i < pixels.length; i += stride) {
    const y = luma(pixels, i);
    bins[y]++;
    if (y >= 248) light++;
    if (y <= 7) dark++;
    count++;
  }
  function percentile(q) {
    let sum = 0;
    for (let i = 0; i < 256; i++) if ((sum += bins[i]) >= q*count) return i;
    return 255;
  }
  return { low: percentile(.08), high: percentile(.92), light: light/count, dark: dark/count };
}

export function correctExposure(pixels, contour = false) {
  const { low, high, light, dark } = distribution(pixels);
  const strength = contour ? .6 : 1;
  const lift = 18 * strength * unit((45-low)/45 + dark);
  const shoulder = 24 * strength * unit((high-210)/45 + light);
  if (!lift && !shoulder) return;
  const gains = new Float32Array(256), offsets = new Float32Array(256);
  for (let y = 0; y < 256; y++) {
    const x = y/255;
    const change = lift*(1-x)**3 - shoulder*x**3;
    // Mix toward white or black. The transform is monotone and keeps RGB in gamut.
    gains[y] = change >= 0 ? 1-change/Math.max(1,255-y) : 1+change/Math.max(1,y);
    offsets[y] = change >= 0 ? (1-gains[y])*255 : 0;
  }
  for (let i = 0; i < pixels.length; i += 4) {
    const y = luma(pixels,i), g = gains[y], b = offsets[y];
    for (let k = i; k < i+3; k++) pixels[k] = g*pixels[k]+b;
  }
}

export function meteredEV({light,dark,high,low}) {
  if (light > .018 && high > 244) return -Math.min(1, .25 + 2*light);
  if (dark > .07 && low < 9 && high < 225) return Math.min(.75, .2 + dark);
  return 0;
}

// Serialize device writes (including OFF) so a delayed constraint cannot win
// over a newer toggle. A switched camera gets fresh capabilities and metering.
export function cameraMeter(video, track) {
  let caps, base;
  try { caps = track.getCapabilities?.(); base = track.getSettings?.() || {}; } catch {}
  const range = caps?.exposureCompensation;
  const canEV = Number.isFinite(range?.min) && Number.isFinite(range?.max) && range.max > range.min;
  const continuous = caps?.exposureMode?.includes('continuous');
  const canvas = document.createElement('canvas');
  canvas.width = 96; canvas.height = 72;
  const context = canvas.getContext('2d', {willReadFrequently:true});
  let on = false, stopped = false, timer, tail = Promise.resolve(), value = base?.exposureCompensation ?? 0;
  let filtered = 0, failed = false, appliedMode = false, appliedEV = false;
  const baseline = value;
  function schedule() {
    clearTimeout(timer);
    if (on && !stopped && canEV && !failed) timer = setTimeout(() => queue(measure), 700);
  }
  function queue(action) { tail = tail.then(action).catch(() => {}); }
  async function apply(settings) { await track.applyConstraints({advanced:[settings]}); }
  async function measure() {
    if (!on || stopped || failed) return;
    if (video.readyState >= 2) {
      try { context.drawImage(video,0,0,96,72); } catch { schedule(); return; }
      const target = meteredEV(distribution(context.getImageData(0,0,96,72).data));
      filtered = .65*filtered + .35*target;
      const step = range.step > 0 ? range.step : .1;
      const next = Math.min(range.max,Math.max(range.min, range.min+step*Math.round((baseline+filtered-range.min)/step)));
      if (Math.abs(next-value) >= step*.75) {
        try { await apply({exposureCompensation:next}); value = next; appliedEV = true; }
        catch { failed = true; }
      }
    }
    schedule();
  }
  return {
    set(enabled) {
      on = enabled; clearTimeout(timer);
      queue(async () => {
        if (stopped || !track.applyConstraints) return;
        if (on) {
          if (continuous && !appliedMode && base.exposureMode !== 'continuous') {
            try { await apply({exposureMode:'continuous'}); appliedMode = true; } catch {}
          }
          schedule();
        } else {
          if (appliedEV) { await apply({exposureCompensation:baseline}); value = baseline; appliedEV = false; }
          if (appliedMode && base.exposureMode) { await apply({exposureMode:base.exposureMode}); appliedMode = false; }
          filtered = 0; failed = false;
        }
      });
    },
    stop() { stopped = true; clearTimeout(timer); }
  };
}
