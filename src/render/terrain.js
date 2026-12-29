/**
 * The terrain mesh, drawn in chunks that get coarser with distance.
 */
import * as THREE from 'three';
import { releaseAfterUpload } from './geometry.js';
import { litMaterial } from './materials.js';
import { CELL, GRID, HALF } from '../world/constants.js';
import { height } from '../world/heightfield.js';

const CHUNK_QUADS = 64;

const CHUNK_SIZE = (GRID - 1) / CHUNK_QUADS;

const CHUNKS = CHUNK_QUADS + 1;

/*
 * Every layer is a fine texture plus a broad one that hides the repeats. Fine detail blurs to a flat
 * colour with distance anyway, so past `farAway` only the broad one is read.
 */
const SPLAT_GLSL = /* glsl */ `
  float farAway;
  float fineBias; // sharper textures for a picture that is drawn small and rebuilt
  void lay(int l,float w,vec2 uv,float sc,vec3 tint,inout vec3 A,inout vec3 Nn,inout float R,inout float W){
    if(w<.035) return;
    vec3 q2=vec3(uv.yx/(sc*5.3),float(l));
    vec4 a2=texture(tAlb,q2,fineBias);
    a2.rgb*=a2.rgb;
    vec4 a=a2, n=vec4(.5,.5,.85,.8);
    if(farAway<1.){
      vec3 q=vec3(uv/sc,float(l));
      a=texture(tAlb,q,fineBias);
      a.rgb*=a.rgb;
      a=mix(a,a2,farAway);
      n=mix(texture(tNrm,q,fineBias),n,farAway);
    }
    float h=a.a*.75+a2.a*.25;
    w=w*w*(.08+h*h*2.);
    A+=mix(a.rgb,a2.rgb,.42)*tint*(.55+.45*n.a)*w;
    Nn+=vec3(n.xy*2.-1.,0.)*w;
    R+=n.b*w;
    W+=w;
  }
  void rockLay(int l,float w,vec3 p,vec3 n,float sc,vec3 tint,inout vec3 A,inout vec3 O,inout float R,inout float W){
    if(w<.035) return;
    vec3 b=pow(abs(n),vec3(5.));
    b/=b.x+b.y+b.z;
    for(int i=0;i<3;i++){
      float k=i==0?b.x:i==1?b.y:b.z;
      if(k<.2) continue;
      vec2 u=i==0?p.zy:i==1?p.xz:p.xy;
      vec4 a2=texture(tAlb,vec3(u/(sc*6.1),float(l)),fineBias),m2=texture(tNrm,vec3(u/(sc*6.1),float(l)),fineBias);
      vec4 a=a2, m=vec4(.5,.5,m2.b,.8);
      if(farAway<1.){
        a=mix(texture(tAlb,vec3(u/sc,float(l)),fineBias),a2,farAway);
        m=mix(texture(tNrm,vec3(u/sc,float(l)),fineBias),m,farAway);
      }
      float ww=w*w*k*(.1+a.a*a.a+a2.a);
      vec2 t=(m.xy*2.-1.)+(m2.xy*2.-1.)*1.3;
      A+=mix(a.rgb*a.rgb,a2.rgb*a2.rgb,.5)*1.25*tint*(.45+.55*m.a*m2.a*1.4)*ww;
      O+=(i==0?vec3(0.,t.y,t.x):i==1?vec3(t.x,0.,t.y):vec3(t.x,t.y,0.))*ww;
      R+=m.b*ww;
      W+=ww;
    }
  }
`;

// The city's streets, pavements and buildings cover the ground here completely.
// Its corners are rounded, with grass outside them.
const PAVED = { x: 262, z: 222, corner: 400 };

/** The same triangles at every level of detail, less those under the city that nobody can ever see. */
function withoutPaved(levels, position) {
  const isPaved = v => {
    const x = Math.abs(position[v * 3]);
    const z = Math.abs(position[v * 3 + 2]);
    return x < PAVED.x && z < PAVED.z && x + z < PAVED.corner;
  };
  let anyPaved = false;
  for (let v = 0; v < position.length / 3 && !anyPaved; v++) anyPaved = isPaved(v);
  if (!anyPaved) return levels;
  return levels.map(({ array }) => {
    const seen = [];
    for (let i = 0; i < array.length; i += 3) {
      const corners = array.subarray(i, i + 3);
      if (!corners.every(isPaved)) seen.push(...corners);
    }
    return new THREE.BufferAttribute(new Uint16Array(seen), 1);
  });
}

export function makeTerrain(scene) {
  const nv = CHUNKS * CHUNKS + 4 * CHUNKS;
  const sk = [];

  for (let i = 0; i < CHUNKS; i++) sk.push(i);
  for (let i = 0; i < CHUNKS; i++) sk.push(CHUNK_QUADS * CHUNKS + i);
  for (let i = 0; i < CHUNKS; i++) sk.push(i * CHUNKS);
  for (let i = 0; i < CHUNKS; i++) sk.push(i * CHUNKS + CHUNK_QUADS);
  const idx = [1, 2, 4, 8].map(s => {
    const a = [];
    for (let j = 0; j < CHUNK_QUADS; j += s) {
      for (let i = 0; i < CHUNK_QUADS; i += s) {
        const k = j * CHUNKS + i;
        const b = k + s;
        const c = k + s * CHUNKS;
        const d = c + s;

        a.push(k, c, b, b, c, d);
      }
    }

    for (let e = 0; e < 4; e++) {
      for (let i = 0; i < CHUNK_QUADS; i += s) {
        const o = e * CHUNKS;
        const p = sk[o + i];
        const q = sk[o + i + s];
        const r = CHUNKS * CHUNKS + o + i;
        const t = r + s;

        e === 0 || e === 3 ? a.push(p, q, r, q, t, r) : a.push(p, r, q, q, r, t);
      }
    }

    return new THREE.BufferAttribute(new Uint16Array(a), 1);
  });

  const mat = new THREE.MeshStandardMaterial({ roughness: 1 });

  litMaterial(mat, 'terrain', {
    fp: SPLAT_GLSL,
    n: 'vec3 objectNormal=vec3(0.,1.,0.);',
    f: [
      [
        '#include <map_fragment>',
        /* glsl */ `
          vec2 P=vWPos.xz;
          fineBias=log2(uFine);
          
          farAway=smoothstep(40.,90.,distance(vWPos,cameraPosition));
          vec4 mp=texture(tMap,wuv(P));
          if(mp.a<=0.&&distance(vWPos,cameraPosition)<350.){
            // under a road: hidden, so skip the expensive part
            gl_FragColor=vec4(.03,.03,.03,1.);
            return;
          }
          vec4 nt=texture(tNorm,wuv(P));
          vec2 tilt=nt.xy*2.-1.;
          vec3 Nw=vec3(tilt.x,sqrt(max(.02,1.-dot(tilt,tilt))),tilt.y);
          float slope=1.-Nw.y, H=vWPos.y;
          float n1=texture(tNoise,P/310.).r, n2=texture(tNoise,P/61.).g, n3=texture(tNoise,P/13.).r;
          float ns=(n1-.5)*.6+(n2-.5)*.45+(n3-.5)*.3;
          vec3 A=vec3(0.),O=vec3(0.),T=vec3(0.);
          float R=0.,WW=0.;
          float hol=nt.b;
          float ds=smoothstep(.35,.65,mp.r+ns*.5), sn=smoothstep(.36,.6,mp.g+ns*.4+(H-105.)*.0016-smoothstep(.2,.5,slope)*.22), gr=(1.-ds)*(1.-sn), beach=(1.-smoothstep(2.6,5.5,H+ns*3.))*(1.-sn)*step(.0,H+30.);
          float steep=smoothstep(.2,.36,slope+ns*.16+(hol-.8)*-.12), scree=smoothstep(.12,.21,slope+ns*.14)*(1.-smoothstep(.27,.4,slope+ns*.12)), near=1.-smoothstep(.0,.06,mp.a+ns*.04), city=paveM(P);
          float g=gr*(1.-steep)*(1.-beach), wood=smoothstep(.5,.62,n1*.7+n2*.3)*(1.-ds);
          vec3 gt=grassTint(P,mp);
          lay(0,g*(1.-near*.8)*(1.-scree*.55)*(1.-city),P,3.1,gt*4.7*mix(1.,.72,wood),A,T,R,WW);
          lay(1,g*(near*.85+scree*.5+smoothstep(.55,.7,n2*.5+n1*.25+n3*.3)*.42+wood*.3)*(1.-city),P,4.2,mix(vec3(1.),vec3(.82,.78,.66),wood),A,T,R,WW);
          lay(7,(scree*.75*(1.-sn*.6)+near*.35*gr)*(1.-beach)*(1.-city),P,3.4,mix(vec3(1.),vec3(1.55,.92,.6),ds),A,T,R,WW);
          lay(6,city*g*1.6,P,5.,vec3(3.4,3.3,3.1),A,T,R,WW);
          float dune=max(beach,ds*(1.-smoothstep(.1,.22,slope+ns*.1)));
          lay(3,dune*(1.-.6*ds*smoothstep(.48,.62,n2*.6+n3*.4)),P,5.5,mix(vec3(1.),vec3(.98,.7,.49),ds),A,T,R,WW);
          lay(7,dune*ds*smoothstep(.45,.6,n2*.6+n3*.4),P,4.6,vec3(1.7,1.02,.66),A,T,R,WW);
          float pan=ds*(1.-beach)*smoothstep(.5,.6,n1*.45+n2*.55)*(1.-smoothstep(.03,.09,slope+ns*.03)); // dried-up flats
          lay(9,pan*1.7,P,3.4,vec3(1.12,.86,.68),A,T,R,WW);
          lay(4,sn*(1.-smoothstep(.2,.38,slope+ns*.2-(1.-hol)*.25)),P,6.5,vec3(1.03,1.,.97),A,T,R,WW);
          O=vec3(T.x,0.,T.y);
          float rk=(1.-ds)*mix(steep*(1.-beach),smoothstep(.17,.33,slope+ns*.2-(1.-hol)*.25),sn);
          rockLay(2,rk,vWPos,Nw,6.5,mix(vec3(1.,.97,.92),vec3(.78,.8,.86),sn)*(.72+.5*n1),A,O,R,WW);
          float strat=texture(tNoise,vec2(H*.011+n1*.05,.37)).r, st2=texture(tNoise,vec2(H*.047+n2*.02,.11)).g;
          rockLay(5,ds*smoothstep(.09,.21,slope+ns*.08),vWPos,Nw,8.,mix(vec3(.66,.52,.5),vec3(1.42,1.2,.98),smoothstep(.3,.7,strat))*(.8+.4*st2),A,O,R,WW);
          WW=max(WW,1e-4);
          A/=WW;
          O/=WW;
          R/=WW;
          {
            float soft=max(sn,max(dune,gr*.55)*(1.-city));
            vec4 tr=soft>.02?trackAt(P)*soft:vec4(0.);
            float snowy=sn*(1.-smoothstep(.2,.38,slope));
            // packed snow is darker, bluer and shinier; the loose snow at the edges is brighter
            A=mix(A,mix(A*.55,vec3(.27,.35,.48),snowy),tr.z*.78);
            A=mix(A,vec3(.97,.98,1.),tr.w*snowy*.6);
            R=mix(R,.42,tr.z*snowy);
            O.xz+=tr.xy*mix(.55,.95,snowy);
          }
          float sandy=ds*(1.-sn)*(1.-steep);
          if(sandy>.02){
            // the colours of a real desert: rust, ochre and bleached sand in drifts, darker where stones gather
            float drift=texture(tNoise,P/vec2(190.,74.)).r,stain=texture(tNoise,P/27.+n2).g;
            A*=mix(vec3(1.),mix(vec3(.78,.62,.54),vec3(1.14,1.08,1.),smoothstep(.36,.64,drift)),sandy*.85);
            A*=1.-.3*sandy*smoothstep(.56,.72,stain);
            // waves blown into the sand, wide enough to be seen from a distance
            float wave=dot(P,vec2(.93,.37))*3.4+(n2-.5)*26.+(n3-.5)*7.;
            float blown=sandy*(1.-pan)*smoothstep(1.6,.5,fwidth(wave))*smoothstep(.3,.55,drift*.5+n3*.5);
            O.xz+=vec2(.93,.37)*(cos(wave)+.35*cos(wave*2.+.8))*.17*blown;
            A*=1.+.1*sin(wave+.7)*blown;
            float lies=sandy*(1.-farAway)*smoothstep(.4,.62,stain*.6+n3*.4);
            if(lies>.03){
              // loose stones lying on top, each with a dark side where it meets the sand
              vec4 pb=texture(tAlb,vec3(P/9.7,7.),fineBias);
              float stone=smoothstep(.6,.7,pb.a)*lies;
              A*=1.-.45*smoothstep(.42,.6,pb.a)*(1.-stone)*lies;
              A=mix(A,pb.rgb*pb.rgb*vec3(1.65,1.05,.74),stone);
              if(stone>.01) O.xz=mix(O.xz,(texture(tNrm,vec3(P/9.7,7.),fineBias).xy*2.-1.)*1.5,stone);
              R=mix(R,.8,stone);
            }
          }
          float ao=nt.b;
          A*=(.8+.32*n1)*(.9+.2*n3);
          float wet=uWet*(1.-sn)+smoothstep(1.6,.2,H);
          wet=min(wet,1.);
          A*=mix(1.,.55,wet);
          R=mix(R,.32,wet*.75);
          diffuseColor.rgb=A;
        `,
      ],
      ['#include <roughnessmap_fragment>', 'float roughnessFactor=R;'],
      ['#include <normal_fragment_maps>', 'normal=normalize((viewMatrix*vec4(normalize(Nw+O*.95),0.)).xyz);'],
      [
        '#include <aomap_fragment>',
        'reflectedLight.indirectDiffuse*=ao; reflectedLight.indirectSpecular*=ao*ao*.6; reflectedLight.directDiffuse*=mix(1.,ao,.3);',
      ],
    ],
  });
  const chunks = [];
  for (let cj = 0; cj < CHUNK_SIZE; cj++) {
    for (let ci = 0; ci < CHUNK_SIZE; ci++) {
      const p = new Float32Array(nv * 3);
      let mx = -99;
      let mn = 999;
      for (let j = 0; j < CHUNKS; j++) {
        for (let i = 0; i < CHUNKS; i++) {
          const gi = ci * CHUNK_QUADS + i;
          const gj = cj * CHUNK_QUADS + j;
          const h = height[gj * GRID + gi];
          const k = (j * CHUNKS + i) * 3;

          p[k] = gi * CELL - HALF;
          p[k + 1] = h;
          p[k + 2] = gj * CELL - HALF;
          if (h > mx) mx = h;
          if (h < mn) mn = h;
        }
      }

      if (mx < -14) continue;
      sk.forEach((s, i) => {
        const k = (CHUNKS * CHUNKS + i) * 3;
        p[k] = p[s * 3];
        p[k + 1] = p[s * 3 + 1] - 14;
        p[k + 2] = p[s * 3 + 2];
      });
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(p, 3));
      const cx = (ci + 0.5) * CHUNK_QUADS * CELL - HALF;
      const cz = (cj + 0.5) * CHUNK_QUADS * CELL - HALF;

      g.boundingSphere = new THREE.Sphere(
        new THREE.Vector3(cx, (mx + mn) / 2, cz),
        Math.hypot(CHUNK_QUADS * CELL * 0.71, (mx - mn) / 2 + 14),
      );
      releaseAfterUpload(g);
      const m = new THREE.Mesh(g, mat);
      m.receiveShadow = true;
      m.matrixAutoUpdate = false;
      m.userData = { cx, cz, index: withoutPaved(idx, p) };
      g.setIndex(m.userData.index[3]);
      m.renderOrder = 0.5;
      scene.add(m);
      chunks.push(m);
    }
  }

  return {
    update(c) {
      for (const m of chunks) {
        const d = Math.max(Math.abs(c.x - m.userData.cx), Math.abs(c.z - m.userData.cz));
        m.geometry.index = m.userData.index[d < 340 ? 0 : d < 900 ? 1 : d < 2000 ? 2 : 3];
      }
    },
  };
}
