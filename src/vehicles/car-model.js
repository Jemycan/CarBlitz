/**
 * Assembles a drivable car model with wheels, lights, damage and a far-away version.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { boxPart } from '../render/geometry.js';
import {
  bodyGeometry,
  farTrimParts,
  farWheelGeometry,
  geoCache,
  trimGeometry,
  wheelGeometry,
  withFinish,
} from './body.js';
import { newDamage } from './damage.js';
import { bodyMaterial, sharedTrim, trimDepthMaterial } from './materials.js';

export function makeCarModel(c, paint) {
  const k = (geoCache[c.key || c.id] ||= {
    b: bodyGeometry(c),
    p: trimGeometry(c),
    w: wheelGeometry(c),
    w2: wheelGeometry(c).rotateY(Math.PI),
    lb: bodyGeometry(c, 1),
    lp: null,
    lw: farWheelGeometry(c),
  });

  if (!k.lp) {
    const ps = farTrimParts(c);
    ps.forEach(g =>
      g.setAttribute('aI', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count), 1)),
    );
    k.lp = mergeGeometries(ps);
  }

  const dmg = newDamage();
  const { m, u } = bodyMaterial(c, paint, false, dmg);

  const G = new THREE.Group();
  const B = new THREE.Group();
  const body = new THREE.Mesh(k.b, m);
  const parts = new THREE.Mesh(k.p, trimDepthMaterial(dmg));
  const wheels = [];

  body.castShadow = parts.castShadow = body.receiveShadow = parts.receiveShadow = true;
  B.add(body, parts);
  G.add(B);
  for (let i = 0; i < 4; i++) {
    const piv = new THREE.Group();
    const s = i % 2 ? -1 : 1;
    const w = new THREE.Mesh(s > 0 ? k.w : k.w2, sharedTrim());

    w.castShadow = w.receiveShadow = true;
    const cal = new THREE.Mesh(caliperGeometry(c), sharedTrim());
    piv.add(w, cal);
    if (s < 0) cal.scale.x = -1;
    piv.position.set(s * c.tw, c.rw, c.wb[i >> 1]);
    piv.userData.w = w;
    G.add(piv);
    wheels.push(piv);
  }

  G.traverse(o => o.layers.enable(1));
  let was = 0;
  const setLod = lo => {
    if (lo === was) return;
    was = lo;
    body.geometry = lo ? k.lb : k.b;
    parts.geometry = lo ? k.lp : k.p;
    wheels.forEach((p, i) => {
      p.userData.w.geometry = lo ? k.lw : i % 2 ? k.w2 : k.w;
      p.children[1].visible = !lo;
      p.userData.w.castShadow = !lo;
    });
  };

  G.userData = { u, wheels, body: B, spec: c, dmg, setLod };
  return G;
}

const caliperMaterials = {};

const caliperGeometry = c =>
  (caliperMaterials[c.id] ||= withFinish(
    boxPart(
      c.ww * 0.34,
      c.rw * 0.5,
      c.rw * 0.22,
      c.ww * 0.06,
      c.rw * 0.1,
      -c.rw * 0.53,
      c.traffic ? '#555' : '#d11a1a',
      0.15,
    ),
    0.2,
    0.3,
  ));
