/**
 * Particles (smoke, dust, sparks, rain, snow) and tyre skid marks.
 */
import * as THREE from 'three';
import { clamp, lerp } from '../core/math.js';
import { GLSL_COMMON, GLSL_FRONT, uniforms } from './uniforms.js';
import { SURFACE } from '../world/constants.js';

const MAX_PARTICLES = 1100;

const MAX_SKIDS = 3000;

/** How far a wheel sinks in, 0..1. Anything not listed is too hard to mark. */
const SOFTNESS = {
  [SURFACE.SNOW]: 1,
  [SURFACE.ICE]: 0.8,
  [SURFACE.SAND]: 0.85,
  [SURFACE.DIRT]: 0.45,
  [SURFACE.GRASS]: 0.4,
};

export function makeEffects(scene, tracks) {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const A = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PARTICLES * 4), 4);
  const B = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PARTICLES * 4), 4);
  const C = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PARTICLES * 3), 3);

  for (const x of [A, B, C]) x.setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('a', A);
  g.setAttribute('b', B);
  g.setAttribute('c', C); // angle, additive, height of the ground
  const m = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    premultipliedAlpha: true,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: { ...uniforms },
    vertexShader: `
      attribute vec4 a,b;
      attribute vec3 c;
      varying vec2 vU;
      varying vec4 vB;
      varying vec3 vC;
      varying float vD;
      varying vec3 vW;
      varying vec2 vRise;
      void main(){
        vB=b;
        vC=c;
        float s=sin(c.x),k=cos(c.x);
        vec2 q=mat2(k,s,-s,k)*position.xy;
        vU=position.xy;
        vW=a.xyz;
        vec4 p=viewMatrix*vec4(a.xyz,1.);
        p.xy+=q*a.w;
        vD=-p.z;
        // height of this corner over the ground, and how far up the puff to fade out
        vRise=vec2(a.y+q.y*a.w*viewMatrix[1].y+q.x*a.w*viewMatrix[1].x-c.z,max(.06,a.w*.55));
        gl_Position=projectionMatrix*p;
      }
    `,
    fragmentShader:
      GLSL_COMMON +
      `
        varying vec2 vU;
        varying vec4 vB;
        varying vec3 vC;
        varying float vD;
        varying vec3 vW;
        varying vec2 vRise;
        void main(){
          float r=length(vU);
          if(r>1.)discard;
          if(vC.y>.5){
            float k=pow(1.-r,2.);
            gl_FragColor=vec4(vB.rgb*k*vB.a,0.);
            return;
          }
          float n=texture(tNoise,vU*.21+vC.x*.37).r*.6+texture(tNoise,vU*.6+vC.x).g*.5;
          float al=smoothstep(1.,.15,r+(n-.55)*.9)*vB.a*smoothstep(1.,8.5,vD)*smoothstep(0.,vRise.y,vRise.x);
          vec3 L=skyLUT(vec3(0.,1.,0.))*1.1+uSunCol*(.17+.1*(vU.y+n))*sunVis(vW);
          gl_FragColor=vec4(vB.rgb*L*al,al);
        }
      `,
  });

  const me = new THREE.Mesh(g, m);
  me.frustumCulled = false;
  me.renderOrder = 5;
  scene.add(me);
  const P = Array.from({ length: MAX_PARTICLES }, () => ({ l: 0 }));

  let hd = 0;
  const emit = (x, y, z, vx, vy, vz, s, gr, life, r, gg, b, al, add = 0, grav = 0) => {
    const p = P[(hd = (hd + 1) % MAX_PARTICLES)];
    Object.assign(p, {
      x,
      y,
      z,
      vx,
      vy,
      vz,
      s,
      gr,
      l: life,
      L: life,
      r,
      g: gg,
      b,
      al,
      add,
      grav,
      floor: add ? -1e3 : y - 0.14, // sparks and flames are not cut off by the ground
      a: Math.random() * 6.28,
      w: (Math.random() - 0.5) * 1.4,
    });
  };

  // skid marks
  const sp = new Float32Array(MAX_SKIDS * 12);
  const sa = new Float32Array(MAX_SKIDS * 8);
  const si = new Uint32Array(MAX_SKIDS * 6);

  for (let i = 0; i < MAX_SKIDS; i++) {
    si.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 1, i * 4 + 3, i * 4 + 2], i * 6);
  }

  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.BufferAttribute(sp, 3).setUsage(THREE.DynamicDrawUsage));
  sg.setAttribute('k', new THREE.BufferAttribute(sa, 2).setUsage(THREE.DynamicDrawUsage));
  sg.setIndex(new THREE.BufferAttribute(si, 1));
  const sm = new THREE.Mesh(
    sg,
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -5,
      polygonOffsetUnits: -10,
      uniforms: { ...uniforms },
      vertexShader: `
          attribute vec2 k;
          varying vec2 vK;
          varying vec3 vW;
          void main(){
            vK=k;
            vW=position;
            gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);
          }
        `,
      fragmentShader:
        GLSL_COMMON +
        `
          varying vec2 vK;
          varying vec3 vW;
          void main(){
            float t=.65+.35*step(.5,texture(tNoise,vW.xz*1.7).g);
            float a=abs(vK.x)*t;
            if(vK.x>1.5){
              // tracks in snow: only beyond the reach of the track map
              vec2 off=abs(vW.xz-uTrack);
              float far=smoothstep(40.,49.,max(off.x,off.y));
              gl_FragColor=vec4(skyLUT(vec3(0.,1.,0.))*.34+uSunCol*.05*sunVis(vW),(vK.x-2.)*.55*far);
              return;
            }
            vec3 c=vK.x<0.?vec3(.10,.07,.045)*(uSunCol*.3+.4)*.6:vec3(.006);
            gl_FragColor=vec4(c,a*.75);
          }
        `,
    }),
  );

  sm.frustumCulled = false;
  sm.renderOrder = 2.7;
  scene.add(sm);
  let sh = 0;
  let dirty = false;
  const last = new Map();
  /** Unit vector across the way a wheel is travelling. */
  const acrossPath = (dx, dz, c) => {
    const l = Math.hypot(dx, dz);
    return l > 0.01 ? [dz / l, -dx / l] : [c.left.x, c.left.z];
  };
  const skid = (key, w, c, inten, wide) => {
    const L = last.get(key);
    if (inten < 0.15 || !w.on) {
      last.delete(key);
      return;
    }

    const y = w.c.y + 0.035;
    const hw = wide / 2;
    const lx = c.left.x * hw;
    const lz = c.left.z * hw;
    const snowy = w.s === SURFACE.SNOW || w.s === SURFACE.ICE;
    // above 2 is snow, below 0 is loose ground, the rest is rubber on tarmac
    const mark = snowy ? 2 + inten : inten * (w.s === SURFACE.ASPHALT ? 1 : -0.7);
    const now = [w.c.x + lx, y, w.c.z + lz, w.c.x - lx, y, w.c.z - lz, mark, w.c.x, w.c.z];

    if (L) {
      const dx = now[0] - L[0];
      const dz = now[2] - L[2];
      const d = dx * dx + dz * dz;
      if (d < 0.05) return;
      if (d < 30) {
        const soft = SOFTNESS[w.s];
        if (soft) {
          const across = acrossPath(dx, dz, c);
          tracks.stamp(
            [L[7], L[8]],
            [now[7], now[8]],
            L.across || across,
            across,
            wide * (1 + w.slip * 0.5),
            soft,
          );
          now.across = across;
        }
        if (L[6] > 1.5 === mark > 1.5 && L[6] < 0 === mark < 0) {
          const i = (sh = (sh + 1) % MAX_SKIDS);
          sp.set(
            [L[0], L[1], L[2], L[3], L[4], L[5], now[0], now[1], now[2], now[3], now[4], now[5]],
            i * 12,
          );
          sa.set([L[6], 0, L[6], 1, mark, 0, mark, 1], i * 8);
          dirty = true;
        }
      }
    }

    last.set(key, now);
  };

  // rain and snow live in a box that wraps around the camera
  const N = 9000;
  const wg = new THREE.InstancedBufferGeometry();

  wg.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
  wg.setIndex([0, 1, 2, 0, 2, 3]);
  const wq = new Float32Array(N * 4);
  for (let i = 0; i < N * 4; i++) wq[i] = Math.random();
  wg.setAttribute('q', new THREE.InstancedBufferAttribute(wq, 4));
  const uK = { value: 0 };

  const uV = { value: new THREE.Vector3() };

  const wm = new THREE.Mesh(
    wg,
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: { ...uniforms, uK, uV },
      vertexShader:
        GLSL_COMMON +
        `
          attribute vec4 q;
          uniform float uK;
          uniform vec3 uV;
          varying vec2 vU;
          varying float vA;
          varying vec3 vLit;
          void main(){
            vec3 bx=uK>.5?vec3(34.,22.,34.):vec3(30.,20.,30.);
            vec3 vel=uK>.5?vec3(.8+sin(q.w*40.+uTime)*.8,-1.7-q.w,.5+cos(q.w*30.+uTime*1.2)*.8):vec3(2.6,-15.-q.w*7.,1.4);
            vec3 p=q.xyz*bx+vel*uTime;
            vec3 c=cameraPosition;
            p=c+(fract((p-c)/bx+.5)-.5)*bx;
            vec3 rel=vel-uV;
            vec3 ax=uK>.5?vec3(0.,1.,0.):normalize(rel);
            vec3 s=normalize(cross(ax,p-c));
            float L=uK>.5?.05:min(length(rel)*.026,1.25)*(.5+.9*q.w), w=uK>.5?.025:.0018+.0008*distance(p,c);
            if(uK>.5){
              ax=normalize(cross(s,p-c));
            }
            p+=s*position.x*w+ax*(position.y-.5)*L;
            vU=vec2(position.x,position.y*2.-1.);
            float far=distance(p,c);
            vA=smoothstep(1.4,4.,far)*(uK>.5?1.:mix(.35,1.,q.w)*smoothstep(17.,10.,far));
            vLit=vec3(0.);
            {
              Lt o;
              if(uLamp>.01) for(int k=0;k<2;k++){
                if(!gridLight(p,k,o)) break;
                vLit+=o.c;
              }
              for(int k=0;k<uCars;k++) if(carLight(p,k,o)) vLit+=o.c*1.8;
            }
            gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
          }
        `,
      fragmentShader:
        GLSL_COMMON +
        GLSL_FRONT +
        `
          uniform float uK;
          varying vec2 vU;
          varying float vA;
          varying vec3 vLit;
          void main(){
              if(behindScene()) discard;
            float a=uK>.5?smoothstep(1.,.3,length(vU)):(1.-vU.x*vU.x)*(1.-vU.y*vU.y)*.42;
            vec3 c=skyLUT(vec3(0.,1.,0.))*1.6+uSunCol*.1+uNight*.01+min(vLit*.55,vec3(3.));
            gl_FragColor=vec4(graded(c),a*vA*.8);
          }
        `,
    }),
  );

  wm.frustumCulled = false;
  wm.renderOrder = 6;
  wm.visible = false;
  const front = new THREE.Scene(); // drawn over the finished picture
  front.add(wm);
  const splashes = makeRainSplashes();
  front.add(splashes);
  const R = Math.random;

  /** Powder and clods off one wheel: a tail behind it, and a wave to the outside when it slides. */
  const throwSnow = (w, c, dt) => {
    const deep = w.s === SURFACE.SNOW ? 1 : 0.45;
    const outward = Math.sign(c.vs) * Math.min(1, Math.abs(c.vs) / 6) + (w.x > 0 ? 0.25 : -0.25);
    const rate = (Math.min(c.speed * 1.5, 42) * (w.front ? 0.45 : 1) + w.slip * 34) * deep;
    const n = Math.floor(rate * dt + R());
    for (let i = 0; i < n; i++) {
      const wave = outward * (1.5 + c.speed * 0.13) * (0.5 + R());
      const vx = c.v.x * 0.32 + c.left.x * wave + (R() - 0.5) * 1.4;
      const vz = c.v.z * 0.32 + c.left.z * wave + (R() - 0.5) * 1.4;
      const x = w.c.x + (R() - 0.5) * 0.35;
      const z = w.c.z + (R() - 0.5) * 0.35;
      const up = 0.8 + R() * (1.1 + c.speed * 0.045 + w.slip * 2);
      emit(x, w.c.y + 0.1, z, vx, up, vz, 0.2 + R() * 0.25, 1.7, 0.7 + R() * 1.2, 0.93, 0.96, 1, 0.5 * deep);
      if (R() > 0.55) continue;
      const size = 0.02 + R() * 0.045;
      emit(x, w.c.y + 0.08, z, vx * 1.3, up * 1.9, vz * 1.3, size, 0, 0.8, 0.85, 0.9, 1, 1, 0, 11);
    }
  };

  /** The mist a car drags behind it on a wet road. `vx`, `vz` is the car's velocity. */
  const spray = (x, y, z, vx, vz, dt) => {
    const speed = Math.hypot(vx, vz);
    const n = Math.floor(Math.min(speed * 1.3, 60) * uniforms.uWet.value * dt + R());
    for (let i = 0; i < n; i++) {
      const size = 0.24 + R() * 0.28;
      const alpha = Math.min(0.55, 0.14 + speed * 0.0105);
      emit(
        x + (R() - 0.5) * 0.6,
        y,
        z + (R() - 0.5) * 0.6,
        vx * 0.42 + (R() - 0.5) * 2.4,
        0.9 + R() * (0.8 + speed * 0.045),
        vz * 0.42 + (R() - 0.5) * 2.4,
        size,
        1.5 + speed * 0.04,
        0.5 + R() * 0.6,
        0.78,
        0.83,
        0.88,
        alpha,
      );
    }
  };

  /** A sheet of water thrown sideways by a wheel going through a puddle. */
  const splash = (w, c, dt) => {
    const out = w.x > 0 ? 1 : -1;
    const n = Math.floor(Math.min(c.speed * 3.2, 90) * w.water * dt + R());
    for (let i = 0; i < n; i++) {
      const side = out * (1.5 + c.speed * 0.11) * (0.4 + R());
      const vx = c.v.x * 0.5 + c.left.x * side;
      const vz = c.v.z * 0.5 + c.left.z * side;
      const up = 1 + R() * (1.2 + c.speed * 0.06);
      const drop = R() < 0.6;
      emit(
        w.c.x + c.left.x * out * 0.12,
        w.c.y + 0.08,
        w.c.z + c.left.z * out * 0.12,
        vx,
        up,
        vz,
        drop ? 0.02 + R() * 0.03 : 0.12 + R() * 0.12,
        drop ? 0 : 1.6,
        0.45 + R() * 0.4,
        0.8,
        0.86,
        0.92,
        drop ? 0.75 : 0.34,
        0,
        drop ? 11 : 6,
      );
    }
  };

  const landing = [];
  /** Drops bursting on the roof, bonnet and boot of a car. */
  const patter = (c, dt) => {
    const spec = c.c;
    const n = Math.floor(170 * uniforms.uRain.value * dt + R());
    for (let i = 0; i < n; i++) {
      const along = (R() * 2 - 1) * spec.L * 0.94;
      const cabin = along > spec.gh.z[0] && along < spec.gh.z[1];
      const across = (R() * 2 - 1) * spec.hw * (cabin ? 0.62 : 0.8);
      const top = Math.max(curveAt(spec.deck, along), cabin ? curveAt(spec.gh.roof, along) : 0);
      landing[0] = c.p.x + c.left.x * across + c.fwd.x * along + c.up.x * (top - spec.hcg);
      landing[1] = c.p.y + c.left.y * across + c.fwd.y * along + c.up.y * (top - spec.hcg);
      landing[2] = c.p.z + c.left.z * across + c.fwd.z * along + c.up.z * (top - spec.hcg);
      for (let k = 0; k < 2; k++) {
        emit(
          ...landing,
          c.v.x * 0.96 + (R() - 0.5) * 1.3,
          c.v.y + 0.7 + R() * 0.9,
          c.v.z * 0.96 + (R() - 0.5) * 1.3,
          0.014 + R() * 0.018,
          0,
          0.12 + R() * 0.12,
          0.85,
          0.9,
          1,
          0.7,
          0,
          11,
        );
      }
    }
  };

  return {
    front,
    emit,
    spray,
    patter,
    spark(p, n, v) {
      for (let i = 0; i < n; i++) {
        emit(
          p.x,
          p.y,
          p.z,
          v.x * 0.5 + (R() - 0.5) * 9,
          1 + R() * 5,
          v.z * 0.5 + (R() - 0.5) * 9,
          0.018 + R() * 0.026,
          0,
          0.25 + R() * 0.45,
          12,
          5,
          1.2,
          1,
          1,
          12,
        );
      }
    },
    car(id, c, dt, near) {
      for (let i = 0; i < 4; i++) {
        const w = c.W[i];
        const hard = w.s === SURFACE.ASPHALT;

        skid(
          id * 4 + i,
          w,
          c,
          hard ? (w.slip > 0.25 ? w.slip : 0) : c.speed > 0.5 ? 0.45 + w.slip * 0.5 : 0,
          c.c.ww * 0.85,
        );
        if (!w.on || !near) continue;
        if (w.s === SURFACE.SNOW || w.s === SURFACE.ICE) {
          throwSnow(w, c, dt);
          continue;
        }
        const k = hard
          ? w.slip > 0.35
            ? w.slip * 20
            : 0
          : Math.min(c.speed * 0.7, 22) * (w.front ? 0.3 : 1) + w.slip * 14;

        if (hard && uniforms.uWet.value > 0.3 && c.speed > 7) {
          if (!w.front) spray(w.c.x, w.c.y + 0.12, w.c.z, c.v.x, c.v.z, dt);
          if (w.water > 0.35 && c.speed > 8) splash(w, c, dt);
        }
        if (R() < k * dt) {
          const q =
            w.s === SURFACE.SNOW || w.s === SURFACE.ICE
              ? [0.92, 0.95, 1, 0.6]
              : w.s === SURFACE.SAND
                ? [0.72, 0.5, 0.32, 0.5]
                : w.s === SURFACE.DIRT
                  ? [0.5, 0.36, 0.24, 0.55]
                  : w.s === SURFACE.GRASS
                    ? [0.32, 0.27, 0.17, 0.32]
                    : [0.82, 0.82, 0.84, 0.36 * Math.min(1, w.slip)];

          emit(
            w.c.x + (R() - 0.5) * 0.3,
            w.c.y + 0.15,
            w.c.z + (R() - 0.5) * 0.3,
            c.v.x * 0.22 + (R() - 0.5) * 1.6,
            0.7 + R() * 1.5,
            c.v.z * 0.22 + (R() - 0.5) * 1.6,
            0.3 + R() * 0.25,
            hard ? 2.1 : 1.8,
            0.9 + R() * 1.1,
            q[0],
            q[1],
            q[2],
            q[3],
          );
          if (!hard && c.speed > 8 && R() < 0.4) {
            for (let j = 0; j < 2; j++) {
              emit(
                w.c.x,
                w.c.y + 0.1,
                w.c.z,
                c.v.x * 0.4 + (R() - 0.5) * 4,
                2 + R() * 3.4,
                c.v.z * 0.4 + (R() - 0.5) * 4,
                0.035 + R() * 0.05,
                0,
                0.7,
                q[0] * 0.6,
                q[1] * 0.6,
                q[2] * 0.6,
                1,
                0,
                11,
              );
            }
          }
        }
      }
    },
    /** Flames and black smoke off something burning. `size` 1 is an engine. */
    fire(at, v, dt, size) {
      for (let n = Math.floor(34 * size * dt + R()); n > 0; n--) {
        const [x, z] = [at.x + (R() - 0.5) * size, at.z + (R() - 0.5) * size];
        const heat = 3 + R() * 6;
        const rising = [v.x * 0.75 + R() - 0.5, 1.6 + R() * 2, v.z * 0.75 + R() - 0.5];
        emit(x, at.y, z, ...rising, 0.26 * size, -0.22, 0.35 + R() * 0.35, heat, heat * 0.33, 0.35, 0.6, 1);
      }
      if (R() > 15 * size * dt) return;
      const smoke = [v.x * 0.4 + R() - 0.5, 2.6 + R(), v.z * 0.4 + R() - 0.5];
      emit(at.x, at.y + 0.7, at.z, ...smoke, 0.4 * size, 1.2, 2 + R(), 0.035, 0.034, 0.033, 0.55);
    },
    /** A car going up: a ball of fire, a ring of dust along the ground, black smoke and sparks. */
    blast(at, v) {
      const around = speed => {
        const turn = R() * 6.28;
        return [v.x * 0.3 + Math.cos(turn) * speed, v.z * 0.3 + Math.sin(turn) * speed];
      };
      // the smoke first, so that the fire is drawn over it
      for (let i = 0; i < 24; i++) {
        const [x, z] = around(R() * 4.5);
        const shade = 0.025 + R() * 0.05;
        const up = 2 + R() * 6;
        emit(
          at.x,
          at.y + 0.6,
          at.z,
          x,
          up,
          z,
          0.8 + R() * 0.6,
          1.3,
          1.6 + R() * 2.2,
          shade,
          shade,
          shade,
          0.6,
        );
      }
      for (let i = 0; i < 46; i++) {
        const [x, z] = around(R() * 7);
        const heat = 4 + R() * 9;
        const size = 0.7 + R() * 1.1;
        emit(
          at.x,
          at.y + 0.2,
          at.z,
          x,
          1 + R() * 8,
          z,
          size,
          2.2,
          0.3 + R() * 0.55,
          heat,
          heat * 0.36,
          0.5,
          0.75,
          1,
        );
      }
      for (let i = 0; i < 30; i++) {
        const [x, z] = around(13 + R() * 6);
        emit(at.x, at.y - 0.3, at.z, x, 0.5, z, 0.5, 2.6, 0.7 + R() * 0.5, 0.4, 0.37, 0.33, 0.34);
      }
      for (let i = 0; i < 70; i++) {
        const [x, z] = around(3 + R() * 13);
        emit(at.x, at.y, at.z, x, 3 + R() * 11, z, 0.03 + R() * 0.04, 0, 0.6 + R() * 1.1, 14, 5, 1, 1, 1, 12);
      }
    },
    /** Nitro burning at an exhaust: a short blue jet that stays with the car. */
    flame(p, f, v, length = 0.85) {
      for (let i = 0; i < 11; i++) {
        const back = R() ** 1.6; // share of the jet's length; densest at the pipe
        const heat = 1 - back;
        emit(
          p.x - f.x * back * length,
          p.y - f.y * back * length + (R() - 0.5) * 0.03,
          p.z - f.z * back * length,
          v.x - f.x * 6,
          v.y,
          v.z - f.z * 6,
          0.045 + heat * 0.06 + R() * 0.02,
          -0.4,
          0.03 + R() * 0.035,
          0.6 + heat * heat * 7,
          3 + heat * 6,
          15 + heat * 5,
          0.55,
          1,
        );
      }
    },
    weather(k, v) {
      wm.visible = k > 0;
      splashes.visible = k === 1;
      uK.value = k === 2 ? 1 : 0;
      uV.value.copy(v);
    },
    clear() {
      sa.fill(0);
      dirty = true;
      last.clear();
      tracks.clear();
      for (const p of P) p.l = 0;
    },
    update(dt) {
      let n = 0;
      for (const p of P) {
        if (p.l <= 0) continue;
        p.l -= dt;
        p.vy -= p.grav * dt;
        const dr = p.add || p.grav ? 1 : Math.exp(-1.6 * dt);
        p.vx *= dr;
        p.vz *= dr;
        if (!p.grav) p.vy *= dr;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        p.s += p.gr * dt;
        p.a += p.w * dt;
        const t = Math.max(0, p.l / p.L);
        A.array.set([p.x, p.y, p.z, p.s], n * 4);
        B.array.set([p.r, p.g, p.b, p.al * (p.add ? t : t * Math.min(1, (1 - t) * 8))], n * 4);
        C.array.set([p.a, p.add, p.floor], n * 3);
        n++;
      }

      g.instanceCount = n;
      me.visible = n > 0;
      A.needsUpdate = B.needsUpdate = C.needsUpdate = true;
      if (dirty) {
        sg.attributes.position.needsUpdate = sg.attributes.k.needsUpdate = true;
        dirty = false;
      }
    },
  };
}

/** Height of one of a car's outline curves, given as [z, height] points from tail to nose. */
function curveAt(points, z) {
  let i = 1;
  while (i < points.length - 1 && points[i][0] < z) i++;
  const [z0, y0] = points[i - 1];
  const [z1, y1] = points[i];
  return lerp(y0, y1, clamp((z - z0) / (z1 - z0)));
}

/** Little crowns where drops hit the ground around the camera. */
function makeRainSplashes() {
  const COUNT = 2600;
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3),
  );
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  const seeds = Float32Array.from({ length: COUNT * 4 }, Math.random);
  geometry.setAttribute('seed', new THREE.InstancedBufferAttribute(seeds, 4));
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { ...uniforms },
    vertexShader:
      GLSL_COMMON +
      `
        attribute vec4 seed;
        varying vec2 vAt;
        varying float vAge,vFade;
        varying vec3 vLit;
        void main(){
          const float AREA=36.;
          float clock=uTime*(2.6+seed.z)+seed.w*17.;
          vAge=fract(clock);
          // somewhere new every time it lands
          vec2 spot=fract(seed.xy+floor(clock)*vec2(.618,.383));
          vec2 centre=cameraPosition.xz-vec2(viewMatrix[0].z,viewMatrix[2].z)*13.;
          vec2 p=centre+(fract(spot-centre/AREA)-.5)*AREA;
          float ground=paveM(p)>.5?21.05:hAt(p)+.06;
          vec3 at=vec3(p.x,ground,p.y);
          float far=distance(at,cameraPosition);
          vFade=smoothstep(20.,8.,far)*smoothstep(.8,2.,far)*step(seed.z,uRain);
          float size=(.035+.035*seed.w)*(.6+vAge);
          vec3 side=normalize(vec3(viewMatrix[0].x,0.,viewMatrix[2].x));
          at+=side*position.x*size+vec3(0.,position.y*size*1.1,0.);
          vAt=position.xy;
          vLit=vec3(0.);
          Lt o;
          if(uLamp>.01) for(int k=0;k<3;k++){
            if(!gridLight(at,k,o)) break;
            vLit+=o.c;
          }
          for(int k=0;k<uCars;k++) if(carLight(at,k,o)) vLit+=o.c;
          gl_Position=projectionMatrix*viewMatrix*vec4(at,1.);
        }
      `,
    fragmentShader:
      GLSL_COMMON +
      GLSL_FRONT +
      `
        varying vec2 vAt;
        varying float vAge,vFade;
        varying vec3 vLit;
        void main(){
          float x=vAt.x,y=vAt.y;
          // a short spurt in the middle of a flat, widening ring
          float rise=sin(3.14*min(1.,vAge*1.25));
          float spurt=smoothstep(.34,.0,abs(x)*(1.+y*1.5))*smoothstep(rise,rise*.3,y)*step(.02,rise);
          float ring=smoothstep(.16,.0,y)*smoothstep(.22,.0,abs(abs(x)-vAge*.85));
          float a=(spurt*.8+ring)*(1.-vAge)*vFade*.45;
          if(a<.01||behindScene()) discard;
          vec3 c=skyLUT(vec3(0.,1.,0.))*1.5+uNight*.012+min(vLit*.5,vec3(2.5));
          gl_FragColor=vec4(graded(c),a);
        }
      `,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 5.5;
  mesh.visible = false;
  return mesh;
}
