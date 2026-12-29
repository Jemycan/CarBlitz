/**
 * Instanced models for everyday traffic, near and far versions.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TRAFFIC_CARS } from '../config/cars.js';
import { boxPart } from '../render/geometry.js';
import { uniforms } from '../render/uniforms.js';
import {
  bodyGeometry,
  farTrimParts,
  farWheelGeometry,
  trimGeometry,
  wheelGeometry,
  withFinish,
} from './body.js';
import { bodyMaterial, sharedTrimInstanced } from './materials.js';

export function makeTrafficKit(scene, cap) {
  const aw = (g, f, cy = 0, cz = 0) => {
    const n = g.attributes.position.count;
    const a = new Float32Array(n * 3);

    for (let i = 0; i < n; i++) a.set([f, cy, cz], i * 3);
    g.setAttribute('aW', new THREE.BufferAttribute(a, 3));
    return g;
  };

  const mkK = (c, lo) => {
    const { m } = bodyMaterial(c, '#fff', true);
    const b = bodyGeometry(c, lo ? 2 : 1);
    const pg = lo ? mergeGeometries(farTrimParts(c)) : trimGeometry(c);

    pg.deleteAttribute('aI');
    const ps = [aw(pg, 0)];
    const w = lo ? farWheelGeometry(c) : wheelGeometry(c);
    const w2 = w.clone().rotateY(Math.PI);

    for (let i = 0; i < 4; i++) {
      const s = i % 2 ? -1 : 1;
      ps.push(aw((s > 0 ? w : w2).clone().translate(s * c.tw, c.rw, c.wb[i >> 1]), 1, c.rw, c.wb[i >> 1]));
    }

    if (c.taxi) ps.push(aw(withFinish(boxPart(0.5, 0.16, 0.2, 0, 1.6, 0.1, '#f4e9c0'), 0, 0.4), 0));
    const p = mergeGeometries(ps);
    {
      const n = p.attributes.position.count;
      const a = new Float32Array(n * 2);

      for (let i = 0; i < n; i++) {
        a[i * 2] = c.hw;
        a[i * 2 + 1] = c.L;
      }

      p.setAttribute('aB', new THREE.BufferAttribute(a, 2));
    }

    const cb = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    const lb = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);

    for (const g of [b, p]) {
      g.setAttribute('iCol', cb);
      g.setAttribute('iLt', lb);
    }

    const mb = new THREE.InstancedMesh(b, m, cap);
    const mp = new THREE.InstancedMesh(p, sharedTrimInstanced(), cap);

    mp.instanceMatrix = mb.instanceMatrix;
    for (const q of [mb, mp]) {
      q.castShadow = q.receiveShadow = true;
      q.frustumCulled = false;
      q.layers.enable(1);
      scene.add(q);
    }

    mb.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    return { mb, mp, cb, lb, n: 0, lo };
  };

  const K = TRAFFIC_CARS.map(c => mkK(c, 0));
  const K2 = TRAFFIC_CARS.map(c => mkK(c, 1));
  const KA = [...K, ...K2];

  return {
    begin() {
      const sh = uniforms.uLamp.value < 0.5;
      for (const k of KA) {
        k.n = 0;
        k.mb.castShadow = sh;
        k.mp.castShadow = sh && !k.lo;
      }
    },
    put(i, M, col, on, br, signal, spin, dn = 0, da = 0, lo = 0) {
      const k = (lo ? K2 : K)[i];
      if (k.n >= cap) return;
      k.mb.setMatrixAt(k.n, M);
      k.cb.array.set([col.r, col.g, col.b, dn], k.n * 4);
      k.lb.array.set([on + 2 * signal, br, da, spin % 6.28318], k.n * 4);
      k.n++;
    },
    end() {
      for (const k of KA) {
        k.mb.count = k.mp.count = k.n;
        k.mb.visible = k.mp.visible = k.n > 0;
        if (k.n) {
          k.mb.instanceMatrix.needsUpdate = k.cb.needsUpdate = k.lb.needsUpdate = true;
        }
      }
    },
  };
}
