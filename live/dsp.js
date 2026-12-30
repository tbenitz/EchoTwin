// The fractional sample positions repeat every to / gcd(from, to) samples.
// Cache the same 32-tap windowed sinc across microphone and playback blocks.
const filters = new Map();
function buildPhase(weights, offset, fraction, cutoff) {
 let norm = 0;
 for (let j = 0; j < 32; j++) {
  const d = j - 15 - fraction, a = Math.PI * d * cutoff;
  const w = (Math.abs(a) < 1e-8 ? cutoff : Math.sin(a) / (Math.PI * d)) *
            (.5 + .5 * Math.cos(Math.PI * d / 16));
  weights[offset + j] = w;
  norm += w;
 }
 return norm;
}
function filterFor(from, to) {
 if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to)) return null;
 let a = from, b = to;
 while (b) [a, b] = [b, a % b];
 const phases = to / a, step = from / a;
 // Keep uncommon ratios from creating a large table for a single conversion.
 if (phases > 512) return null;
 const key = step + '/' + phases;
 if (filters.has(key)) return filters.get(key);
 const weights = new Float64Array(phases * 32), norms = new Float64Array(phases);
 const cutoff = Math.min(1, to / from) * .94;
 for (let i = 0; i < phases; i++) {
  norms[i] = buildPhase(weights, i * 32, (i * step % phases) / phases, cutoff);
 }
 const filter = {weights, norms};
 if (filters.size >= 8) filters.delete(filters.keys().next().value);
 filters.set(key, filter);
 return filter;
}
export function resample(x, from, to) {
 if (from === to) return x.slice();
 if (!(from > 0 && to > 0 && Number.isFinite(from) && Number.isFinite(to))) throw Error('Invalid sample rate');
 const n = Math.max(1, Math.floor(x.length * to / from)), y = new Float32Array(n);
 const filter = filterFor(from, to), weights = filter?.weights ?? new Float64Array(32);
 const cutoff = Math.min(1, to / from) * .94;
 for (let i = 0; i < n; i++) {
  const p = i * from / to, start = Math.floor(p) - 15;
  const phase = filter ? i % filter.norms.length : 0, offset = phase * 32;
  let norm = filter ? filter.norms[phase] : buildPhase(weights, 0, p - Math.floor(p), cutoff);
  let sum = 0;
  if (start >= 0 && start + 32 <= x.length) {
   for (let j = 0; j < 32; j++) sum += x[start + j] * weights[offset + j];
  } else {
   // Renormalize truncated kernels so quiet edges and short clips retain gain.
   norm = 0;
   const end = Math.min(32, x.length - start);
   for (let j = Math.max(0, -start); j < end; j++) {
    sum += x[start + j] * weights[offset + j];
    norm += weights[offset + j];
   }
  }
  y[i] = norm ? sum / norm : 0;
 }
 return y;
}
export function concat(parts){const out=new Float32Array(parts.reduce((n,p)=>n+p.length,0));let i=0;for(const p of parts){out.set(p,i);i+=p.length;}return out;}
