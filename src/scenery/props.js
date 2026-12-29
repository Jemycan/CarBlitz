/**
 * Festival site, balloons, turbines, grandstands and smashable roadside furniture.
 */
import * as THREE from 'three';
import { EVENTS, courseOf } from '../config/events.js';
import { clamp, seededRandom } from '../core/math.js';
import { boxPart, cylinderPart, mergeParts, paintGeometry, vertexColorMaterial } from '../render/geometry.js';
import { uniforms } from '../render/uniforms.js';
import { scatterChunks } from '../render/visibility.js';
import { forecourtHeight } from '../world/fuel-stations.js';
import { biomeAt, terrainHeight } from '../world/heightfield.js';
import { addObstacle } from '../world/obstacles.js';
import { inJumpLane } from '../world/ramps.js';
import { nearRoad, roadById, roads } from '../world/road-network.js';

const vec = (x, y, z) => new THREE.Vector3(x, y, z);

export function makeProps(scene) {
  const r = seededRandom(31);
  const anim = [];
  const M = new THREE.Matrix4();
  const smash = [];

  const put = (g, m, x, y, z, ry = 0, cast = true) => {
    const q = new THREE.Mesh(g, m);
    q.position.set(x, y, z);
    q.rotation.y = ry;
    q.castShadow = cast;
    q.receiveShadow = true;
    scene.add(q);
    return q;
  };

  const inst = (g, m, a, castShadow = true) => scatterChunks(scene, g, m, a, { castShadow });

  /** One mesh for pieces that move on their own once they are hit. */
  const movable = (g, m, matrices) => {
    const mesh = new THREE.InstancedMesh(g, m, matrices.length);
    matrices.forEach((x, i) => mesh.setMatrixAt(i, x));
    mesh.castShadow = mesh.receiveShadow = true;
    scene.add(mesh);
    return mesh;
  };

  const at = (x, y, z, ry = 0, s = 1) =>
    new THREE.Matrix4().compose(
      vec(x, y, z),
      new THREE.Quaternion().setFromAxisAngle(vec(0, 1, 0), ry),
      typeof s === 'number' ? vec(s, s, s) : s,
    );

  // ---- textured signage
  const sign = (w, h, draw) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d');
    draw(g, w, h);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  };

  const bold = (g, s, i = 1) =>
    (g.font = `${i ? 'italic ' : ''}900 ${s}px "Avenir Next Condensed","Arial Narrow",Impact,sans-serif`);

  const banner = (txt, bg, fg) =>
    sign(1024, 128, (g, w, h) => {
      g.fillStyle = bg;
      g.fillRect(0, 0, w, h);
      g.fillStyle = fg;
      bold(g, 92);
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(txt, w / 2, h / 2 + 6, w * 0.95);
    });

  const smat = t => {
    const m = new THREE.MeshStandardMaterial({
      map: t,
      emissiveMap: t,
      emissive: 0xffffff,
      emissiveIntensity: 0.05,
      roughness: 0.6,
      side: THREE.DoubleSide,
    });

    anim.push(() => {
      m.emissiveIntensity = 0.04 + uniforms.uNight.value * 0.8;
    });
    return m;
  };

  const gantry = (R, i, txt, bg = '#ff2e7e', fg = '#fff') => {
    const q = R.w(i);
    const W = R.hw * 2 + 7;
    const ry = Math.atan2(R.tx[q], R.tz[q]);
    const h = 7;

    const y = R.y[q];
    put(
      mergeParts([
        boxPart(0.5, h + 1.8, 0.5, -W / 2, h / 2 + 0.5, 0, '#22252a'),
        boxPart(0.5, h + 1.8, 0.5, W / 2, h / 2 + 0.5, 0, '#22252a'),
        boxPart(W, 0.2, 0.9, 0, h, 0, '#22252a'),
        boxPart(W, 0.2, 0.9, 0, h + 1.9, 0, '#22252a'),
        ...[...Array(8)].map((_, k) => boxPart(0.12, 2, 0.12, ((k - 3.5) * W) / 8, h + 0.95, 0.3, '#33373d')),
      ]),
      vertexColorMaterial({ metalness: 0.4, roughness: 0.5 }),
      R.x[q],
      y - 0.4,
      R.z[q],
      ry,
    );
    const face = smat(banner(txt, bg, fg));
    for (const turn of [0, Math.PI]) {
      const s = put(new THREE.PlaneGeometry(W - 0.3, 1.7), face, R.x[q], y + h + 0.95, R.z[q], ry + turn);
      s.translateZ(0.5);
    }

    for (const sd of [-1, 1]) {
      addObstacle({
        t: 0,
        x: R.x[q] + (R.tz[q] * sd * W) / 2,
        z: R.z[q] - (R.tx[q] * sd * W) / 2,
        r: 0.35,
        y: y + 9,
      });
    }
  };

  // ---- festival site beside Meridian Road, circuit grandstands
  for (const event of EVENTS) {
    const R = roadById[event.road];
    const { start, length } = courseOf(event, R);
    gantry(R, R.id === 'city' ? 3 : start, event.title, event.colour); // the ring starts on a bend
    if (!R.closed) gantry(R, start + length, 'FINISH', '#15171b', '#ffd000');
  }

  {
    const R = roadById.circuit;
    const cr = seededRandom(5);

    for (const [i, sd] of [
      [6, 1],
      [18, 1],
      [30, 1],
      [10, -1],
      [24, -1],
    ]) {
      const o = sd * (R.hw + 22);
      const x = R.x[i] + R.tz[i] * o;
      const z = R.z[i] - R.tx[i] * o;
      const g = [];
      const y = terrainHeight(x, z);

      for (let k = 0; k < 9; k++) {
        g.push(
          boxPart(
            42,
            0.5 + k * 0.62,
            0.95,
            0,
            (0.5 + k * 0.62) / 2,
            k * 0.95 - 4,
            k % 2 ? '#9a9da0' : '#aeb1b4',
          ),
        );
        for (let p = 0; p < 56; p++) {
          if (cr() < 0.72) {
            const px = (p - 28) * 0.74 + cr() * 0.2;
            const h = 0.62 + k * 0.62;

            g.push(
              boxPart(
                0.42,
                0.62,
                0.32,
                px,
                h + 0.25,
                k * 0.95 - 4,
                ['#c8102e', '#1238ff', '#f3f3ee', '#ffb000', '#1c1f24', '#ff2e7e', '#2f9e5b'][(cr() * 7) | 0],
              ),
              boxPart(
                0.2,
                0.24,
                0.22,
                px,
                h + 0.7,
                k * 0.95 - 4,
                ['#c98f6b', '#8a5a3c', '#e2b594', '#5b3a28'][(cr() * 4) | 0],
              ),
            );
          }
        }
      }

      for (const px of [-20, -7, 7, 20]) g.push(boxPart(0.3, 11, 0.3, px, 5.5, 5, '#d8dadc'));
      g.push(boxPart(44, 0.25, 11, 0, 11, 0, '#e8eaec', -0.1));
      put(
        mergeParts(g),
        vertexColorMaterial({ roughness: 0.8 }),
        x,
        y - 0.2,
        z,
        Math.atan2(R.tz[i] * sd, -R.tx[i] * sd),
      );
      addObstacle({
        t: 1,
        x,
        z,
        ax: x - R.tx[i] * 21,
        az: z - R.tz[i] * 21,
        bx: x + R.tx[i] * 21,
        bz: z + R.tz[i] * 21,
        y: y + 6,
      });
      for (let k = -5; k <= 5; k++) {
        const e = o - sd * 5;
        const cx = R.x[i] + R.tz[i] * e + R.tx[i] * k * 4;
        const cz = R.z[i] - R.tx[i] * e + R.tz[i] * k * 4;

        addObstacle({
          t: 1,
          x: cx,
          z: cz,
          ax: cx - R.tx[i] * 2,
          az: cz - R.tz[i] * 2,
          bx: cx + R.tx[i] * 2,
          bz: cz + R.tz[i] * 2,
          y: y + 1,
        });
      }
    }
  }

  const fx = 95;
  const fz = 470;
  const fy = terrainHeight(fx, fz);

  {
    const tent = c =>
      mergeParts([
        paintGeometry(new THREE.ConeGeometry(6.5, 3.6, 8), c).translate(0, 5.2, 0),
        paintGeometry(new THREE.CylinderGeometry(6, 6, 0.7, 8, 1, true), '#f4f4f0').translate(0, 3.2, 0),
        ...[0, 2, 4, 6].map(k =>
          cylinderPart(
            0.09,
            0.09,
            3.6,
            6,
            Math.sin(((k + 0.5) * Math.PI) / 4) * 5.8,
            1.8,
            Math.cos(((k + 0.5) * Math.PI) / 4) * 5.8,
            '#ddd',
          ),
        ),
      ]);

    const T = ['#ff2e7e', '#1fc8e0', '#ffd000', '#7a35ff'].map(tent);
    for (let i = 0; i < 14; i++) {
      const x = 45 + (i % 7) * 17;
      const z = 390 + ((i / 7) | 0) * 26 + r() * 5;

      put(T[i % 4], vertexColorMaterial({ side: THREE.DoubleSide }), x, terrainHeight(x, z) - 0.2, z, r());
      addObstacle({ t: 0, x, z, r: 4.5, y: terrainHeight(x, z) + 5 });
    }

    const wh = [];
    const RR = 21;

    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      const b = ((k + 1) / 24) * Math.PI * 2;

      for (const zz of [-1.6, 1.6]) {
        const L = 2 * RR * Math.sin(Math.PI / 24);
        wh.push(
          boxPart(
            L,
            0.28,
            0.28,
            Math.cos((a + b) / 2) * RR,
            Math.sin((a + b) / 2) * RR,
            zz,
            '#f1f1ee',
            0,
            0,
            (a + b) / 2 + Math.PI / 2,
          ),
        );
        if (k % 2 === 0) {
          wh.push(
            boxPart(RR, 0.12, 0.12, (Math.cos(a) * RR) / 2, (Math.sin(a) * RR) / 2, zz, '#cfd3d6', 0, 0, a),
          );
        }
      }

      wh.push(cylinderPart(0.05, 0.05, 3.2, 5, Math.cos(a) * RR, Math.sin(a) * RR, 0, '#ddd', Math.PI / 2));
    }

    const W = put(mergeParts(wh), vertexColorMaterial({ metalness: 0.3 }), fx + 40, fy + 25, fz + 40, 0.7);

    const cab = new THREE.InstancedMesh(
      mergeParts([
        boxPart(2, 1.2, 1.9, 0, -1.7, 0, '#ffffff'),
        boxPart(2.2, 0.12, 2.1, 0, 0.1, 0, '#ffffff'),
        boxPart(0.1, 1.8, 0.1, -0.95, -0.6, 0, '#eee'),
        boxPart(0.1, 1.8, 0.1, 0.95, -0.6, 0, '#eee'),
      ]),
      vertexColorMaterial(),
      24,
    );

    for (let k = 0; k < 24; k++) {
      cab.setColorAt(k, new THREE.Color(['#ff2e7e', '#1fc8e0', '#ffd000', '#7a35ff'][k % 4]));
    }

    cab.castShadow = true;
    cab.frustumCulled = false;
    scene.add(cab);
    const bulbs = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.22, 6, 5),
      new THREE.ShaderMaterial({
        uniforms,
        vertexShader: `
            varying float vI;
            void main(){
              vI=float(gl_InstanceID);
              gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
            }
          `,
        fragmentShader: `
            uniform float uNight,uTime;
            varying float vI;
            void main(){
              vec3 c=.5+.5*cos(6.28*(vI/48.-uTime*.25+vec3(0.,.33,.67)));
              gl_FragColor=vec4(mix(vec3(.6),c*c*9.,uNight),1.);
            }
          `,
      }),
      48,
    );

    bulbs.frustumCulled = false;
    scene.add(bulbs);
    put(
      mergeParts(
        [-1, 1]
          .flatMap(s => [
            boxPart(0.9, 28, 0.9, -6.5, 12, s * 3.4, '#e6e8ea', 0, 0, -0.5),
            boxPart(0.9, 28, 0.9, 6.5, 12, s * 3.4, '#e6e8ea', 0, 0, 0.5),
          ])
          .concat(cylinderPart(0.8, 0.8, 8, 14, 0, 25, 0, '#ff2e7e', Math.PI / 2)),
      ),
      vertexColorMaterial(),
      fx + 40,
      fy,
      fz + 40,
      0.7,
    );
    for (const s of [-12, 12]) {
      addObstacle({ t: 0, x: fx + 40 + Math.cos(0.7) * s, z: fz + 40 - Math.sin(0.7) * s, r: 3, y: fy + 20 });
    }

    const c = Math.cos(0.7);
    const s = Math.sin(0.7);

    anim.push(t => {
      const a = t * 0.12;
      W.rotation.set(0, 0.7, 0);
      W.rotateZ(a);
      for (let k = 0; k < 48; k++) {
        const b = a + (k / 48) * Math.PI * 2;
        const lx = Math.cos(b) * 21;
        const y = fy + 25 + Math.sin(b) * 21;

        bulbs.setMatrixAt(k, M.makeTranslation(fx + 40 + lx * c * 1.02, y, fz + 40 - lx * s * 1.02));
        if (k % 2 === 0) cab.setMatrixAt(k / 2, at(fx + 40 + lx * c, y, fz + 40 - lx * s, 0.7));
      }

      cab.instanceMatrix.needsUpdate = bulbs.instanceMatrix.needsUpdate = true;
    });
    // stage
    const sx = 60;
    const sz = 545;
    const sy = terrainHeight(sx, sz);

    put(
      mergeParts([
        boxPart(30, 1.6, 14, 0, 0.8, 0, '#15161a'),
        boxPart(1, 14, 1, -15, 7, 6, '#23262b'),
        boxPart(1, 14, 1, 15, 7, 6, '#23262b'),
        boxPart(1, 14, 1, -15, 7, -6, '#23262b'),
        boxPart(1, 14, 1, 15, 7, -6, '#23262b'),
        boxPart(33, 1, 15, 0, 14, 0, '#23262b'),
        boxPart(4, 7, 3, -12, 5, 4, '#0c0c0d'),
        boxPart(4, 7, 3, 12, 5, 4, '#0c0c0d'),
      ]),
      vertexColorMaterial(),
      sx,
      sy - 0.3,
      sz,
      0.5,
    );
    put(
      new THREE.PlaneGeometry(20, 9),
      smat(
        sign(1024, 460, (g, w, h) => {
          const q = g.createLinearGradient(0, 0, w, h);
          q.addColorStop(0, '#ff2e7e');
          q.addColorStop(0.5, '#ff8a1f');
          q.addColorStop(1, '#1fc8e0');
          g.fillStyle = q;
          g.fillRect(0, 0, w, h);
          g.fillStyle = '#fff';
          bold(g, 210);
          g.textAlign = 'center';
          g.fillText('CARBLITZ', w / 2, 220);
          bold(g, 130);
          g.fillText('STREET FESTIVAL', w / 2, 370, w * 0.9);
        }),
      ),
      sx + Math.sin(0.5) * -3,
      sy + 7.4,
      sz - Math.cos(0.5) * 3,
      0.5,
    );
    addObstacle({ t: 2, x: sx, z: sz, a: 16, b: 7.5, c: Math.cos(0.5), s: Math.sin(0.5), y: sy + 14 });
  }

  // ---- balloons and turbines
  {
    const cols = [
      ['#ff2e7e', '#fff'],
      ['#1fc8e0', '#15235c'],
      ['#ffd000', '#d2310c'],
      ['#7a35ff', '#ff9ad0'],
      ['#16a05a', '#f4f0d0'],
    ];

    for (let i = 0; i < 13; i++) {
      const [a, b] = cols[i % 5];
      const g = new THREE.SphereGeometry(9, 32, 20);

      const p = g.attributes.position;
      const cl = new Float32Array(p.count * 3);
      const A = new THREE.Color(a);
      const C = new THREE.Color(b);

      for (let k = 0; k < p.count; k++) {
        const y = p.getY(k);
        const t = clamp(-y / 9);

        const f = 1 - t * t * 0.62;
        const an = Math.atan2(p.getZ(k), p.getX(k));
        p.setXYZ(k, p.getX(k) * f, y * (y < 0 ? 1.32 : 1), p.getZ(k) * f);
        (Math.floor(((an + Math.PI) / (Math.PI * 2)) * 12 + 0.001) % 2 ? A : C).toArray(cl, k * 3);
      }

      g.computeVertexNormals();
      g.setAttribute('color', new THREE.BufferAttribute(cl, 3));
      const G = new THREE.Group();
      const m = new THREE.Mesh(
        g,
        vertexColorMaterial({
          roughness: 0.55,
          side: THREE.DoubleSide,
          emissive: a,
          emissiveIntensity: 0.02,
        }),
      );

      G.add(
        m,
        new THREE.Mesh(
          mergeParts([
            boxPart(2, 1.4, 2, 0, -15.6, 0, '#7a4a22'),
            ...[
              [-1, -1],
              [1, -1],
              [-1, 1],
              [1, 1],
            ].map(([x, z]) => cylinderPart(0.04, 0.04, 3.6, 4, x * 0.9, -13.2, z * 0.9, '#333')),
          ]),
          vertexColorMaterial(),
        ),
      );
      const an = i * 2.4;
      const rd = i < 5 ? 260 + i * 60 : 700 + r() * 1100;
      const x = (i < 5 ? 80 : 0) + Math.cos(an) * rd;
      const z = (i < 5 ? 500 : 0) + Math.sin(an) * rd;
      const y = Math.max(0, terrainHeight(x, z)) + 55 + r() * 110;

      G.position.set(x, y, z);
      G.scale.setScalar(1.1);
      scene.add(G);
      anim.push(t => {
        G.position.y = y + Math.sin(t * 0.15 + i) * 6;
        G.position.x = x + Math.sin(t * 0.02 + i) * 30;
        m.material.emissiveIntensity =
          0.02 + uniforms.uNight.value * (0.35 + 0.3 * Math.max(0, Math.sin(t * 0.8 + i * 2)));
      });
    }

    const blade = new THREE.CylinderGeometry(0.12, 0.85, 27, 5).scale(1, 1, 0.22).translate(0, 14.5, 0);
    const rot = mergeParts(
      [0, 1, 2]
        .map(k => paintGeometry(blade.clone().rotateZ((k * Math.PI * 2) / 3), '#f0f1f2'))
        .concat(paintGeometry(new THREE.SphereGeometry(1.3, 12, 8), '#e4e6e8')),
    );

    const tw = mergeParts([
      cylinderPart(0.9, 1.8, 48, 16, 0, 24, 0, '#eceeef'),
      boxPart(2.4, 2.6, 6, 0, 48.6, 0.6, '#eceeef'),
    ]);

    const m = vertexColorMaterial({ roughness: 0.5 });

    let c = 0;
    for (let k = 0; k < 400 && c < 11; k++) {
      const x = -1600 + r() * 1200;
      const z = -260 + r() * 430;
      const q = nearRoad(x, z, 40);
      const h = terrainHeight(x, z);

      if (q || h < 24 || biomeAt(x, z)[1] > 0.2) continue;
      c++;
      put(tw, m, x, h - 1, z, 0.6);
      const h2 = put(rot, m, x + Math.sin(0.6) * 4, h + 47.6, z + Math.cos(0.6) * 4, 0.6);
      addObstacle({ t: 0, x, z, r: 1.8, y: h + 40 });
      const ph = r() * 6;
      anim.push(t => {
        h2.rotation.set(0, 0.6, 0);
        h2.rotateZ(t * 0.9 + ph);
      });
    }
  }

  // ---- smashable roadside furniture
  const kinds = {
    post: mergeParts([
      boxPart(0.12, 1, 0.05, 0, 0.5, 0, '#f2f2ee'),
      boxPart(0.13, 0.14, 0.06, 0, 0.8, 0, '#d4220f'),
    ]),
    cone: mergeParts([
      cylinderPart(0.03, 0.19, 0.68, 12, 0, 0.36, 0, '#ff5a0a'),
      cylinderPart(0.09, 0.13, 0.16, 12, 0, 0.42, 0, '#f6f6f2'),
      boxPart(0.44, 0.04, 0.44, 0, 0.02, 0, '#222'),
    ]),
    chev: mergeParts([
      boxPart(0.08, 1.7, 0.08, 0, 0.85, 0, '#888'),
      boxPart(1.5, 0.75, 0.05, 0, 1.45, 0, '#111214'),
      ...[-0.45, 0, 0.45].flatMap(x => [
        boxPart(0.14, 0.42, 0.02, x + 0.06, 1.6, -0.04, '#ffd000', 0, 0, 0.7),
        boxPart(0.14, 0.42, 0.02, x + 0.06, 1.32, -0.04, '#ffd000', 0, 0, -0.7),
      ]),
    ]),
    crate: mergeParts([
      boxPart(1.1, 1.1, 1.1, 0, 0.55, 0, '#9a6b38'),
      boxPart(1.16, 0.12, 1.16, 0, 0.1, 0, '#6f4a24'),
      boxPart(1.16, 0.12, 1.16, 0, 1, 0, '#6f4a24'),
    ]),
  };

  const L = { post: [], cone: [], chev: [], crate: [] };

  const drop = (k, x, z, ry, y = terrainHeight(x, z)) => {
    const n = nearRoad(x, z, 14);
    if (n && Math.abs(n.d) < n.road.hw + 0.3) return;
    if (forecourtHeight(x, z, 1) !== null || inJumpLane(x, z)) return;
    const o = addObstacle({
      t: 0,
      x,
      z,
      r: k === 'crate' ? 0.6 : 0.25,
      y: y + 1.5,
      smash: k,
      id: L[k].length,
      y0: y,
      ry,
    });

    L[k].push(o);
    smash.push(o);
  };

  for (const R of roads) {
    for (let i = 0; i < R.n; i++) {
      for (const sd of [-1, 1]) {
        const o = sd * (R.hw + 2.6);
        const x = R.x[i] + R.tz[i] * o;
        const z = R.z[i] - R.tx[i] * o;
        const ry = Math.atan2(R.tx[i], R.tz[i]);

        if (Math.hypot(x, z) < 330) continue;
        if (R.kind === 'road' && i % 12 === 0) drop('post', x, z, ry);
        if (R.kind !== 'street' && R.kind !== 'track' && R.k[i] * sd < -0.013 && i % 5 === 0) {
          drop(
            'chev',
            R.x[i] + R.tz[i] * sd * (R.hw + 3.4),
            R.z[i] - R.tx[i] * sd * (R.hw + 3.4),
            ry + (sd > 0 ? 0 : 0),
          );
        }

        if (R.kind === 'track' && Math.abs(R.k[i]) > 0.008 && R.k[i] * sd > 0 && i % 4 === 0) {
          drop('cone', R.x[i] + R.tz[i] * sd * (R.hw + 2), R.z[i] - R.tx[i] * sd * (R.hw + 2), 0);
        }

        if (R.kind === 'dirt' && i % 41 === 7) {
          for (let k = 0; k < 3; k++) {
            drop('crate', x + R.tz[i] * sd * (2 + k * 1.3), z - R.tx[i] * sd * (2 + k * 1.3), r());
          }
        }
      }
    }
  }

  const mesh = {};
  for (const k in L) {
    mesh[k] = movable(
      kinds[k],
      vertexColorMaterial(),
      L[k].map(o => at(o.x, o.y0, o.z, o.ry)),
    );
    mesh[k].frustumCulled = false;
    mesh[k].instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  }

  const fly = [];
  const Q = new THREE.Quaternion();

  return {
    smash(o, v) {
      fly.push({
        o,
        p: vec(o.x, o.y0 + 0.4, o.z),
        v: vec(v.x * (1 + r() * 0.3) + (r() - 0.5) * 5, 3 + r() * 5, v.z * (1 + r() * 0.3) + (r() - 0.5) * 5),
        q: new THREE.Quaternion(),
        w: vec(r() * 12 - 6, r() * 12 - 6, r() * 12 - 6),
        t: 0,
      });
    },
    update(t, dt, car) {
      for (const f of anim) f(t);
      for (let i = fly.length - 1; i >= 0; i--) {
        const f = fly[i];
        const m = mesh[f.o.smash];

        f.t += dt;
        f.v.y -= 10 * dt;
        f.p.addScaledVector(f.v, dt);
        const h = terrainHeight(f.p.x, f.p.z) + 0.15;
        if (f.p.y < h) {
          f.p.y = h;
          f.v.y = Math.abs(f.v.y) * 0.35;
          f.v.x *= 0.7;
          f.v.z *= 0.7;
          f.w.multiplyScalar(0.7);
        }

        Q.setFromAxisAngle(vec(f.w.x, f.w.y, f.w.z).normalize(), f.w.length() * dt);
        f.q.premultiply(Q);
        if (f.t > 14 && f.p.distanceTo(car) > 90) {
          f.o.dead = 0;
          m.setMatrixAt(f.o.id, at(f.o.x, f.o.y0, f.o.z, f.o.ry));
          fly.splice(i, 1);
        } else m.setMatrixAt(f.o.id, M.compose(f.p, f.q, vec(1, 1, 1)));
        m.instanceMatrix.needsUpdate = true;
      }
    },
  };
}
