/**
 * Grass that follows the camera, placed in the vertex shader. The patch is cut into tiles, and
 * only tiles in view where grass can grow are drawn.
 */
import * as THREE from 'three';
import { seededRandom } from '../core/math.js';
import { biomeAt } from '../world/heightfield.js';
import { ViewCone } from './visibility.js';
import { litMaterial } from './materials.js';

const TUFT_OUTLINE = /* glsl */ `
  uniform sampler2D tTuft;
  varying vec4 vT;
  void main(){
    float alpha=texture(tTuft,vT.xy,-.7).a*(1.+length(fwidth(vT.xy*vec2(1024.,256.)))*.08);
    if(alpha<.42) discard;
    gl_FragColor=vec4(0.);
  }
`;

// four painted tufts side by side: short grass, tall dry grass, broad weeds, wild flowers
function makeTuftTexture() {
  const S = 256;
  const out = new Uint8Array(S * 4 * S * 4);
  const R = seededRandom(91);

  for (let k = 0; k < 4; k++) {
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d', { willReadFrequently: true });

    g.lineCap = 'round';
    const n = [95, 70, 26, 60][k];
    for (let i = 0; i < n; i++) {
      const t = i / n;
      const x = S / 2 + (R() - 0.5) * S * 0.62;
      const a = ((x - S / 2) / S) * 1.5 + (R() - 0.5) * 0.75;
      const h = S * [0.62, 0.93, 0.5, 0.6][k] * (0.45 + R() * 0.55);
      const ex = Math.min(S - 6, Math.max(6, x + Math.sin(a) * h * 0.75));
      const ey = S - Math.cos(a * 0.8) * h;
      const L = 70 + t * 95 + R() * 45;
      const w = [4.2, 2.6, 15, 3.2][k] * (0.7 + R() * 0.6);

      g.fillStyle = `rgb(${L},${L},${L})`;
      const mx = x + (ex - x) * 0.35;
      const my = S - (S - ey) * 0.62;

      g.beginPath();
      g.moveTo(x - w / 2, S);
      g.quadraticCurveTo(mx - w * 0.5, my, ex, ey);
      g.quadraticCurveTo(mx + w * 0.5, my, x + w / 2, S);
      g.fill();
      if (k === 1 && R() < 0.6) {
        g.fillStyle = `rgb(${L + 40},${L + 40},${L + 40})`;
        g.save();
        g.translate(ex, ey);
        g.rotate(a);
        g.beginPath();
        g.ellipse(0, 8, 3.2, 14, 0, 0, 7);
        g.fill();
        g.restore();
      }
    }

    if (k === 3) {
      for (let i = 0; i < 13; i++) {
        const x = 30 + R() * (S - 60);
        const y = 70 + R() * 95;

        g.fillStyle = ['#e8c21a', '#f1ece0', '#a86be0', '#e0503c'][i % 4];
        for (let p = 0; p < 6; p++) {
          const a = (p / 6) * 6.28;
          g.beginPath();
          g.ellipse(x + Math.cos(a) * 5, y + Math.sin(a) * 4, 4.6, 3.4, a, 0, 7);
          g.fill();
        }

        g.fillStyle = '#7a5410';
        g.beginPath();
        g.arc(x, y, 3, 0, 7);
        g.fill();
      }
    }

    const d = g.getImageData(0, 0, S, S).data;
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const s = (y * S + x) * 4;
        const o = ((S - 1 - y) * S * 4 + k * S + x) * 4;
        const a = x < 2 || x > S - 3 || y < 2 ? 0 : d[s + 3];
        const f = a / 255;

        for (let m = 0; m < 3; m++) out[o + m] = d[s + m] * f + 112 * (1 - f);
        out[o + 3] = a;
      }
    }
  }

  const t = new THREE.DataTexture(out, S * 4, S);
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = 2;
  t.needsUpdate = true;
  return t;
}

const TILES = 12; // a patch is cut into this many tiles each way
const NOTHING_GROWS = { x: 291, z: 251 }; // the paved city

/**
 * One square of plants that travels with the camera, wrapping round like a tiled floor. Plants are
 * kept sorted by tile, and only those of tiles in front of the camera are sent to be drawn.
 */
class Patch {
  constructor(geometry, count, reach, random) {
    this.geometry = geometry;
    this.reach = reach;
    const plants = Array.from({ length: count }, () => [random(), random(), random(), random()]);
    const tileOf = ([x, z]) => ((x * TILES) | 0) * TILES + ((z * TILES) | 0);
    plants.sort((a, b) => tileOf(a) - tileOf(b));
    this.plants = new Float32Array(plants.flat());
    this.starts = new Uint32Array(TILES * TILES + 1);
    for (const plant of plants) this.starts[tileOf(plant) + 1]++;
    for (let t = 0; t < TILES * TILES; t++) this.starts[t + 1] += this.starts[t];
    this.shown = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4);
    this.shown.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('aQ', this.shown);
    geometry.instanceCount = 0;
    this.drawn = '';
  }
  /** Lists the plants to draw around x,z. Returns false when there are none. */
  fill(cone, x, z, density) {
    const visible = [];
    for (let t = 0; t < TILES * TILES; t++) if (this.shows(t, cone, x, z)) visible.push(t);
    const key = `${density}:${visible}`;
    if (key !== this.drawn) {
      this.drawn = key;
      let n = 0;
      for (const t of visible) {
        const from = this.starts[t];
        const count = ((this.starts[t + 1] - from) * density) | 0;
        this.shown.array.set(this.plants.subarray(from * 4, (from + count) * 4), n * 4);
        n += count;
      }
      this.shown.clearUpdateRanges();
      this.shown.addUpdateRange(0, n * 4);
      this.shown.needsUpdate = true;
      this.geometry.instanceCount = n;
    }
    return this.geometry.instanceCount > 0;
  }
  shows(t, cone, x, z) {
    const side = this.reach * 2;
    const half = this.reach / TILES;
    const radius = half * 1.5;
    const place = (index, centre) => {
      const at = (index + 0.5) / TILES - centre / side + 0.5;
      return (at - Math.floor(at) - 0.5) * side; // where the shader puts it, from the centre
    };
    const dx = place((t / TILES) | 0, x);
    const dz = place(t % TILES, z);
    // a tile on the seam is partly at the opposite edge
    const alsoX = Math.abs(dx) > this.reach - half ? [dx, dx - Math.sign(dx) * side] : [dx];
    const alsoZ = Math.abs(dz) > this.reach - half ? [dz, dz - Math.sign(dz) * side] : [dz];
    return alsoX.some(ox =>
      alsoZ.some(
        oz =>
          Math.hypot(ox, oz) < this.reach + radius &&
          cone.sees(x + ox, z + oz, radius) &&
          canGrow(x + ox, z + oz, radius),
      ),
    );
  }
}

/** False where the ground is certainly paved, or snow all over. */
function canGrow(x, z, radius) {
  if (Math.abs(x) + radius < NOTHING_GROWS.x && Math.abs(z) + radius < NOTHING_GROWS.z) return false;
  const [dry, snow] = biomeAt(x, z);
  return snow < 0.85 || dry > 0.15;
}

/** Deep in the city there is nothing for grass to grow on. The same edges as paveM in uniforms.js. */
const isAllPaved = (x, z, reach) => Math.abs(x) + reach < 291 && Math.abs(z) + reach < 251;

export function makeGrass(scene) {
  // two camera-following fields of instanced blades, placed entirely in the vertex shader
  const fields = [];
  const mk = (cnt, blades, seg, R, hgt, wid, r0) => {
    const pos = [];
    const ind = [];
    const rnd = seededRandom(cnt);

    for (let b = 0; b < blades; b++) {
      const a = rnd() * 6.28;
      const r = Math.sqrt(rnd()) * (R > 60 ? 0.8 : 0.28);
      const bx = Math.cos(a) * r;
      const bz = Math.sin(a) * r;
      const f = rnd() * 6.28;
      const h = 0.55 + rnd() * 0.6;
      const o = pos.length / 4; // x,z offset | side,t packed

      for (let s = 0; s <= seg; s++) {
        const t = s / seg;
        for (const sd of s === seg ? [0] : [-1, 1]) {
          pos.push(
            bx + Math.cos(f) * sd * wid * (1 - t * 0.85),
            t * h,
            bz + Math.sin(f) * sd * wid * (1 - t * 0.85),
            f + t * 100 * 0,
          );
        }
      }

      for (let s = 0; s < seg - 1; s++) {
        const k = o + s * 2;
        ind.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
      }

      const k = o + (seg - 1) * 2;
      ind.push(k, k + 1, k + 2);
    }

    const g = new THREE.InstancedBufferGeometry();
    const v = pos.length / 4;
    const p = new Float32Array(v * 3);
    const nn = new Float32Array(v * 3);

    for (let i = 0; i < v; i++) {
      p.set(pos.slice(i * 4, i * 4 + 3), i * 3);
      nn[i * 3] = Math.cos(pos[i * 4 + 3] + 1.57);
      nn[i * 3 + 1] = 0.5;
      nn[i * 3 + 2] = Math.sin(pos[i * 4 + 3] + 1.57);
    }

    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nn, 3));
    g.setIndex(ind);
    const patch = new Patch(g, cnt, R, rnd);
    const u = {
      uC: { value: new THREE.Vector2() },
      uR: { value: R },
      uR0: { value: r0 },
      uH: { value: hgt },
    };

    const m = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.72 });

    m.userData.u = u;
    litMaterial(m, 'grass', {
      vp: 'attribute vec4 aQ; uniform vec2 uC; uniform float uR,uR0,uH; varying vec3 vCol; varying float vT;',
      n: /* glsl */ `
          float S2=uR*2.;
          vec2 gp=uC+(fract(aQ.xy-uC/S2+.5)-.5)*S2;
          vec4 gm=texture(tMap,wuv(gp));
          vec3 gN=nAt(gp);
          float gh=hAt(gp);
          float dc=distance(gp,cameraPosition.xz);
          float dens=grassW(gp,gm,gN,gh)*smoothstep(.2,.5,texture(tNoise,gp/23.).g+.18);
          float sc=step(aQ.z,dens)*(1.-smoothstep(uR*.72,uR*.98,distance(gp,uC)))*smoothstep(uR0*.7,uR0+.01,dc+.02);
          vec3 objectNormal=normalize(vec3(normal.x*.45,1.,normal.z*.45)+gN*.6);
        `,
      v: /* glsl */ `
          float gt=clamp(position.y/1.1,0.,1.);
          vT=gt;
          float hh=uH*(.6+.8*aQ.w)*(.65+.8*texture(tNoise,gp/47.).r)*mix(1.,1.25,gm.b);
          vec3 q=vec3(position.x,position.y*hh,position.z);
          float wa=texture(tNoise,gp/60.-uTime*vec2(.05,.03)).r-.35;
          vec2 bend=vec2(.9,.5)*wa*gt*gt*hh*1.3;
          vec2 cd=gp-uCar.xz;
          float cl=length(cd);
          float pr=smoothstep(2.6,1.,cl);
          bend+=cd/max(cl,.1)*pr*gt*.5;
          q.y*=1.-pr*.75;
          q.xz+=bend;
          transformed=sc>0.?vec3(gp.x,gh-.05,gp.y)+q*vec3(1.,sc,1.):vec3(0.,-999.,0.);
          vCol=grassTint(gp,gm)*mix(.5,1.75,gt);
          float fl=step(.965,fract(aQ.w*37.7));
          vCol=mix(vCol,fract(aQ.w*91.)<.5?vec3(.75,.55,.06):vec3(.62,.6,.7),fl*step(.8,gt));
        `,
      fp: 'varying vec3 vCol; varying float vT;',
      f: [
        ['#include <map_fragment>', 'diffuseColor.rgb=vCol;'],
        ['float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;', 'float faceDirection=1.;'],
        ['#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal=normalize(vNormal);'],
        [
          '#include <aomap_fragment>',
          `
              reflectedLight.indirectDiffuse*=mix(.45,1.,vT);
              reflectedLight.directDiffuse*=mix(.5,1.,vT);
              reflectedLight.directSpecular*=vT*.5;
              {
                vec3 vd=normalize(vWPos-cameraPosition);
                reflectedLight.directDiffuse+=vCol*uSunCol*pow(max(dot(vd,uSun),0.),4.)*.28*vT*sunVis(vWPos);
              }
            `,
        ],
      ],
    });
    const me = new THREE.Mesh(g, m);
    me.frustumCulled = false;
    me.receiveShadow = true;
    scene.add(me);
    fields.push({ meshes: [me], u, patch });
  };

  mk(9000, 6, 2, 13, 0.34, 0.011, 0);
  const tex = makeTuftTexture();
  const card = (cnt, quads, R, hgt, wid, r0) => {
    const pos = [];
    const uv = [];
    const ind = [];
    const rnd = seededRandom(cnt + 5);

    for (let q = 0; q < quads; q++) {
      const a = (q / quads) * Math.PI + 0.3;
      const c = (Math.cos(a) * wid) / 2;
      const s = (Math.sin(a) * wid) / 2;
      const o = pos.length / 3;

      pos.push(-c, 0, -s, c, 0, s, c, 1, s, -c, 1, -s);
      uv.push(0, 0, 1, 0, 1, 1, 0, 1);
      ind.push(o, o + 1, o + 2, o, o + 2, o + 3);
    }

    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute(
      'normal',
      new THREE.Float32BufferAttribute(
        pos.map((_, i) => (i % 3 === 1 ? 1 : 0)),
        3,
      ),
    );
    g.setAttribute('aU', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(ind);
    const patch = new Patch(g, cnt, R, rnd);
    const u = {
      uC: { value: new THREE.Vector2() },
      uR: { value: R },
      uR0: { value: r0 },
      uH: { value: hgt },
      tTuft: { value: tex },
    };

    const m = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 1 });

    m.userData.u = u;
    litMaterial(m, 'tuft', {
      vp: `
          attribute vec4 aQ;
          attribute vec2 aU;
          uniform vec2 uC;
          uniform float uR,uR0,uH;
          varying vec3 vCol;
          varying vec4 vT;
        `,
      n: `
          float S2=uR*2.;
          vec2 gp=uC+(fract(aQ.xy-uC/S2+.5)-.5)*S2;
          vec4 gm=texture(tMap,wuv(gp));
          vec3 gN=nAt(gp);
          float gh=hAt(gp);
          float dc=distance(gp,cameraPosition.xz);
          float nz=texture(tNoise,gp/23.).g, nz2=texture(tNoise,gp/7.).r;
          float gw=grassW(gp,gm,gN,gh), dry=smoothstep(.2,.55,gm.r)*(1.-.93*smoothstep(.7,.95,gm.r))*step(aQ.z,.16)*smoothstep(.03,.08,gm.a);
          dry*=smoothstep(.76,.88,gN.y); // nothing holds on to a cliff
          gw*=1.-smoothstep(.02,.12,gm.g);
          float dens=max(gw*(.35+.9*smoothstep(.25,.55,nz*.7+nz2*.3)),dry);
          float sc=step(aQ.z,dens)*(1.-smoothstep(uR*.7,uR*.98,distance(gp,uC)))*smoothstep(uR0*.75,uR0+.01,dc+.02);
          // on a bank that faces the camera, upright cards are seen from above, as crosses
          vec3 over=normalize(cameraPosition-vec3(gp.x,gh,gp.y));
          sc*=1.-smoothstep(.24,.42,dot(gN,over))*smoothstep(5.,12.,dc);
          vec3 objectNormal=normalize(gN+vec3(0.,.35,0.));
        `,
      v: `
          float rot=aQ.w*6.283,cr=cos(rot),sr=sin(rot);
          float kind=fract(aQ.z*97.3+aQ.w*13.1), wild=smoothstep(.5,.68,texture(tNoise,gp/71.).r);
          float ty=kind<.62-.3*wild?0.:kind<.86-.2*wild?1.:kind<.95-.05*wild?2.:3.;
          if(gm.r>.25) ty=1.;
          float hh=uH*(.65+.7*aQ.w)*(ty>.5?ty>1.5?.95:1.45:1.)*(.7+.6*nz)*mix(1.,1.35,gm.b);
          vec3 q=vec3(position.x*cr-position.z*sr,position.y*hh,position.x*sr+position.z*cr);
          q.xz*=.8+.5*fract(aQ.w*7.7);
          float gt=position.y;
          float wa=texture(tNoise,gp/60.-uTime*vec2(.05,.03)).r-.35;
          vec2 bend=vec2(.9,.5)*wa*gt*hh*.9+vec2(sin(uTime*2.7+gp.x*1.7),cos(uTime*2.3+gp.y*1.9))*.018*gt;
          vec2 cd=gp-uCar.xz;
          float cl=length(cd);
          float pr=smoothstep(2.6,1.,cl);
          bend+=cd/max(cl,.1)*pr*gt*.4;
          q.y*=1.-pr*.75;
          q.xz+=bend;
          q.y+=dot(q.xz,-gN.xz/max(gN.y,.3));
          transformed=sc>0.?vec3(gp.x,gh-.04,gp.y)+q*vec3(1.,sc,1.):vec3(0.,-999.,0.);
          vCol=grassTint(gp,gm)*(.85+.4*fract(aQ.w*5.3));
          if(ty==1.) vCol=mix(vCol,vec3(.17,.16,.06),gm.r>.25?.55:.28);
          vT=vec4((aU.x+ty)*.25,aU.y,gt,ty);
        `,
      fp: 'uniform sampler2D tTuft; varying vec3 vCol; varying vec4 vT;',
      f: [
        [
          '#include <map_fragment>',
          `
              vec4 tf=texture(tTuft,vT.xy,-.7);
              float fl=step(2.5,vT.w)*smoothstep(.5,.6,tf.r-tf.g+.5);
              diffuseColor.rgb=mix(vCol*tf.g*3.1*mix(.42,1.25,vT.z),tf.rgb*tf.rgb,step(1.5,vT.w)*step(.12,abs(tf.r-tf.b)+abs(tf.r-tf.g)));
            `,
        ],
        ['float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;', 'float faceDirection=1.;'],
        ['#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal=normalize(vNormal);'],
        [
          '#include <aomap_fragment>',
          `
              reflectedLight.indirectDiffuse*=mix(.5,1.,vT.z);
              reflectedLight.directDiffuse*=mix(.55,1.,vT.z);
              reflectedLight.directSpecular*=vT.z*.3;
              {
                vec3 vd=normalize(vWPos-cameraPosition);
                reflectedLight.directDiffuse+=diffuseColor.rgb*uSunCol*pow(max(dot(vd,uSun),0.),4.)*.3*vT.z*sunVis(vWPos);
              }
            `,
        ],
      ],
    });
    // cut the blades out in a cheap depth pass first, so each pixel is only lit once
    const outline = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide });
    outline.onBeforeCompile = shader => {
      m.onBeforeCompile(shader);
      shader.fragmentShader = TUFT_OUTLINE;
    };
    outline.customProgramCacheKey = () => 'tuft outline';
    outline.colorWrite = false;
    m.depthFunc = THREE.EqualDepth;
    m.depthWrite = false;
    const cut = new THREE.Mesh(g, outline);
    cut.renderOrder = -1;
    cut.frustumCulled = false;
    scene.add(cut);

    const me = new THREE.Mesh(g, m);
    me.frustumCulled = false;
    me.receiveShadow = true;
    scene.add(me);
    fields.push({ meshes: [cut, me], u, patch });
  };

  card(17000, 3, 36, 0.42, 0.85, 0);
  card(26000, 2, 110, 0.5, 1.7, 30);
  const ahead = new THREE.Vector3();
  const cone = new ViewCone();
  let density = 1;
  return {
    setDensity(share) {
      density = share;
    },
    update(camera) {
      camera.getWorldDirection(ahead).setY(0).normalize();
      cone.update(camera);
      for (const { meshes, u, patch } of fields) {
        const x = camera.position.x + ahead.x * patch.reach * 0.72;
        const z = camera.position.z + ahead.z * patch.reach * 0.72;
        u.uC.value.set(x, z);
        const any = !isAllPaved(x, z, patch.reach) && patch.fill(cone, x, z, density);
        for (const mesh of meshes) mesh.visible = any;
      }
    },
  };
}
