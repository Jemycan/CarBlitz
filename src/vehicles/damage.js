/**
 * Crash damage: every hit leaves a dent (point, radius, direction) that the body and trim shaders push the metal along.
 */
import * as THREE from 'three';
import { clamp } from '../core/math.js';

const MAX_DENTS = 12;
const DEEPEST = 0.5; // metres of crush
const MAX_DEBRIS = 140;

export const newDamage = () => ({
  n: 0,
  hp: 100,
  off: 0,
  bent: [0, 0, 0, 0], // how far each wheel is knocked out of line, 0..1
  uDt: {
    value: Array.from({ length: MAX_DENTS }, () => new THREE.Vector4(0, 0, 0, 0)),
  },
  uDd: {
    value: Array.from({ length: MAX_DENTS }, () => new THREE.Vector4()),
  },
  uOff: { value: 0 },
  uBrk: { value: 0 },
  uBurn: { value: 0 }, // 1 once it has burnt out
});

export const DENT_GLSL = /* glsl */ `
  uniform vec4 uDt[${MAX_DENTS}],uDd[${MAX_DENTS}];
  varying float vDm;
  // every dent adds to one push, which is limited, so repeated hits crush the metal without shredding it
  float dent(inout vec3 p){
    vec3 shove=vec3(0.);
    float s=0.;
    for(int i=0;i<${MAX_DENTS};i++){
      vec4 d=uDt[i];
      if(d.w<=0.) break;
      vec3 q=p-d.xyz;
      q.y*=.7;
      float l=length(q)/d.w;
      if(l>=1.) continue;
      float f=1.-l*l;
      f*=f;
      shove+=uDd[i].xyz*f;
      s+=f*uDd[i].w;
    }
    if(s<=0.) return 0.;
    float most=length(shove);
    shove*=min(1.,${DEEPEST.toFixed(2)}/max(most,1e-4));
    s=min(s,${DEEPEST.toFixed(2)});
    // broad folds first, then a little fine buckling
    float fold=sin(p.x*7.+p.y*9.+p.z*3.)*.55+sin(p.x*13.-p.z*11.+p.y*5.)*.3+sin(p.x*29.+p.y*21.)*.15;
    p+=shove*(.86+.26*fold);
    p+=vec3(sin(p.z*11.+p.y*13.),sin(p.x*9.+p.z*12.),0.)*s*.05;
    return s;
  }
`;

const invRotation = new THREE.Quaternion();

const localHit = new THREE.Vector3();

const localPush = new THREE.Vector3();

/**
 * Folds the metal where the car was hit.
 *   at  world contact point
 *   k   closing speed, m/s
 *   n   world direction the metal is pushed in
 * Returns the point in the car's own space.
 */
export function dentCar(D, v, at, k, n) {
  const { hw, L, hcg } = v.c;
  invRotation.copy(v.q).invert();
  localHit.copy(at).sub(v.p).applyQuaternion(invRotation);
  localHit.y += hcg;
  if (n) localPush.copy(n).applyQuaternion(invRotation);
  else localPush.copy(localHit).multiplyScalar(-1);
  localPush.y = 0;
  if (localPush.lengthSq() < 1e-4) localPush.set(0, 0, -1);
  localPush.normalize();

  // move the point onto the panel that took the blow
  const endOn = Math.abs(localPush.z) > Math.abs(localPush.x);
  if (endOn) {
    localHit.z = -Math.sign(localPush.z) * L * 0.97;
    localHit.x = clamp(localHit.x, -hw * 0.85, hw * 0.85);
  } else {
    localHit.x = -Math.sign(localPush.x) * hw * 0.97;
    localHit.z = clamp(localHit.z, -L * 0.9, L * 0.9);
  }
  localHit.y = clamp(localHit.y, 0.45, 0.75);
  if (k < 2.6) return localHit;

  const depth = clamp((k - 1.5) * 0.022, 0.02, DEEPEST * 0.85);
  const radius = clamp(0.5 + k * 0.032, 0.5, 1.4);
  addDent(D, localHit.x, localHit.y, localHit.z, radius, depth);
  if (endOn && k > 10) {
    // square on, the whole end of the car folds, not only the middle of it
    for (const side of [-0.7, 0.7]) {
      addDent(D, side * hw, 0.6, localHit.z, radius * 0.75, depth * (0.55 + Math.random() * 0.4));
    }
  }
  bendWheels(D, v, k);
  return localHit;
}

/** Adds a dent, or deepens the one already there. The shallowest goes when the list is full. */
function addDent(D, x, y, z, radius, depth) {
  let nearest = -1;
  let gap = 0.5;
  let shallowest = 0;
  for (let i = 0; i < D.n; i++) {
    const e = D.uDt.value[i];
    const d = Math.hypot(e.x - x, e.z - z);
    if (d < gap) {
      gap = d;
      nearest = i;
    }
    if (D.uDd.value[i].w < D.uDd.value[shallowest].w) shallowest = i;
  }
  if (nearest >= 0) {
    const dent = D.uDt.value[nearest];
    const shove = D.uDd.value[nearest];
    const deeper = Math.min(DEEPEST, shove.w + depth * 0.6);
    const f = deeper / shove.w;
    dent.w = Math.max(dent.w, radius);
    shove.set(shove.x * f, shove.y * f, shove.z * f, deeper);
    return;
  }
  const i = D.n < MAX_DENTS ? D.n++ : shallowest;
  D.uDt.value[i].set(x, y, z, radius);
  D.uDd.value[i].set(localPush.x * depth, -0.12 * depth, localPush.z * depth, depth);
}

/** A hard knock close to a wheel pushes it out of line. */
function bendWheels(D, v, k) {
  if (k < 9) return;
  v.W.forEach((w, i) => {
    const d = Math.hypot(w.x - localHit.x, w.z - localHit.z);
    const reach = clamp(1.5 - d / 1.1);
    D.bent[i] = Math.min(1, D.bent[i] + (k - 7) * 0.035 * reach);
  });
}

export function snapDamage(D) {
  return {
    n: D.n,
    hp: D.hp,
    off: D.off,
    bent: [...D.bent],
    a: D.uDt.value.map(v => v.toArray()),
    b: D.uDd.value.map(v => v.toArray()),
    k: D.uBrk.value,
    burnt: D.uBurn.value,
  };
}

export function setDamage(D, s) {
  D.n = s?.n || 0;
  D.hp = s ? s.hp : 100;
  D.uOff.value = D.off = s?.off || 0;
  D.uBrk.value = s?.k || 0;
  D.uBurn.value = s?.burnt || 0;
  D.bent = s ? [...s.bent] : [0, 0, 0, 0];
  for (let i = 0; i < MAX_DENTS; i++) {
    D.uDt.value[i].fromArray(s ? s.a[i] : [0, 0, 0, 0]);
    D.uDd.value[i].fromArray(s ? s.b[i] : [0, 0, 0, 0]);
  }
}

// loose bits that fly off: trim, panels and glass, drawn as one instanced mesh
export function makeDebris(scene, ground) {
  const N = MAX_DEBRIS;
  const m = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0.3 }),
    N,
  );

  m.setColorAt(0, new THREE.Color(1, 1, 1));
  m.frustumCulled = false;
  m.castShadow = m.receiveShadow = true;
  m.count = 0;
  scene.add(m);
  const L = [];
  const M = new THREE.Matrix4();
  const Q = new THREE.Quaternion();
  const g = {};
  const S = new THREE.Vector3();

  return {
    list: L,
    add(p, v, s, col, spin = 9) {
      if (L.length >= N) L.shift();
      const r = () => Math.random() - 0.5;
      L.push({
        p: p.clone(),
        v: v.clone(),
        s,
        c: new THREE.Color(col),
        q: new THREE.Quaternion().setFromAxisAngle(
          new THREE.Vector3(r(), r(), r()).normalize(),
          Math.random() * 6,
        ),
        ax: new THREE.Vector3(r(), r(), r()).normalize(),
        w: spin * (0.5 + Math.random()),
        t: 0,
      });
    },
    update(dt, P) {
      for (let i = L.length - 1; i >= 0; i--) {
        const f = L[i];
        f.t += dt;
        if (f.t > 40 || (f.t > 12 && f.p.distanceToSquared(P) > 8000)) {
          L.splice(i, 1);
          continue;
        }

        if (f.rest) continue;
        f.v.y -= 10.5 * dt;
        f.p.addScaledVector(f.v, dt);
        ground(f.p.x, f.p.z, g);
        const h = g.h + Math.min(...f.s) * 0.5 + 0.02;
        if (f.p.y < h) {
          f.p.y = h;
          f.v.y = f.v.y < -1 ? -f.v.y * 0.32 : 0;
          f.v.x *= 0.82;
          f.v.z *= 0.82;
          f.w *= 0.75;
          if (f.v.lengthSq() < 0.05) {
            f.rest = 1;
            const e = new THREE.Euler().setFromQuaternion(f.q, 'YXZ');
            f.q.setFromEuler(new THREE.Euler(0, e.y, 0));
          }
        }

        f.q.premultiply(Q.setFromAxisAngle(f.ax, f.w * dt));
      }

      L.forEach((f, i) => {
        M.compose(f.p, f.q, S.set(...f.s));
        m.setMatrixAt(i, M);
        m.instanceColor.array.set([f.c.r, f.c.g, f.c.b], i * 3);
      });
      m.count = L.length;
      m.visible = L.length > 0;
      if (L.length) {
        m.instanceMatrix.needsUpdate = m.instanceColor.needsUpdate = true;
      }
    },
  };
}
