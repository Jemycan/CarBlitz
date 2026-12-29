/**
 * Applies upgrades to a car's numbers and parts to its looks.
 */
import * as THREE from 'three';

const RIM_COLOURS = [null, '#17181b', '#e6e8ea', '#c99a3a', '#7d5534', '#a3141c'];

const GLOW_COLOURS = ['#000', '#ff1f7a', '#1470ff', '#25ff6a', '#8a2bff', '#dfe9ff'];

export function tuneSpec(c, up = {}, mod = {}) {
  const u = k => up[k] || 0;
  const w = mod.wing || 0;
  const r = mod.rims || 0;

  const o = {
    ...c,
    base: c,
    hp: c.hp * (1 + 0.09 * u('engine') + 0.1 * u('turbo')),
    top: c.top * (1 + 0.028 * u('engine') + 0.024 * u('turbo')),
    grip: c.grip * (1 + 0.035 * u('tyres') + 0.012 * u('susp')),
    mass: c.mass * (1 - 0.035 * u('weight')),
    hcg: c.hcg * (1 - 0.035 * u('susp')),
    brk: 1 + 0.13 * u('brakes'),
    nos: 1 + 0.3 * u('nitro'),
    armor: 1 - 0.2 * u('armor'),
  };

  if (w) o.wing = [0, 0, 0.07, 0.2, 0.36][w];
  if (r) o.rim = r;
  o.rimC = RIM_COLOURS[mod.rimc || 0];
  o.key = `${c.id}|${w}|${r}|${mod.rimc || 0}`;
  return o;
}

let glowTexture;

function getGlowTexture() {
  if (glowTexture) return glowTexture;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 128;
  const g = c.getContext('2d');
  const d = g.createImageData(64, 128);

  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 64; x++) {
      const u = Math.abs((x / 63) * 2 - 1);
      const v = Math.abs((y / 127) * 2 - 1);
      const q = Math.hypot(Math.max(0, u - 0.42) / 0.58, Math.max(0, v - 0.6) / 0.4);
      const k = Math.pow(Math.max(0, 1 - q), 2.2) * 255;

      d.data.set([k, k, k, 255], (y * 64 + x) * 4);
    }
  }

  g.putImageData(d, 0, 0);
  return (glowTexture = new THREE.CanvasTexture(c));
}

export function applyLooks(g, c, mod = {}, paint2) {
  const u = g.userData.u;
  u.uFin.value = mod.fin || 0;
  u.uLiv.value = mod.liv || 0;
  u.uTint.value = [0, 0.6, 1][mod.tint || 0];
  u.uP2.value.set(paint2 || '#f2f2ee');
  g.userData.body.position.y = [0, -0.035, -0.065, 0.06][mod.ride || 0];
  if (mod.glow) {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(c.hw * 2 + 1.7, c.L * 2 + 1.6).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        map: getGlowTexture(),
        color: new THREE.Color(GLOW_COLOURS[mod.glow]).multiplyScalar(1.5),
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -12,
        polygonOffsetUnits: -60,
      }),
    );

    m.position.y = 0.08;
    m.renderOrder = 2.9;
    g.add(m);
    g.userData.glow = m;
  }
}
