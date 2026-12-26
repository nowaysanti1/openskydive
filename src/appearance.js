'use strict';
const DEFAULT = { main: '#ff9147', wave: '#8fd0ff', background: '#101a2c', size: 'normal', dim: 75, image: false };
const COLOR = /^#[0-9a-f]{6}$/i;
const ZOOM = { small: 0.9, normal: 1, large: 1.2 };

function mergeAppearance(current, patch) {
  const out = { ...DEFAULT, ...current };
  for (const k of ['main', 'wave', 'background']) if (COLOR.test(patch[k])) out[k] = patch[k].toLowerCase();
  if (Object.hasOwn(ZOOM, patch.size)) out.size = patch.size;
  if (Number.isFinite(patch.dim)) out.dim = Math.max(70, Math.min(95, Math.round(patch.dim)));
  return out;
}
module.exports = { DEFAULT, ZOOM, mergeAppearance };
