/**
 * Road surfaces, guard rails and tyre walls.
 */
import * as THREE from 'three';
import { boxPart, mergeParts, paintGeometry, releaseAfterUpload, vertexColorMaterial } from './geometry.js';
import { litMaterial } from './materials.js';
import { CITY } from '../world/constants.js';
import { junctions } from '../world/junctions.js';
import { inJumpLane } from '../world/ramps.js';
import { terrainHeight } from '../world/heightfield.js';
import { scatterChunks } from './visibility.js';
import { forecourtHeight } from '../world/fuel-stations.js';
import { addObstacle } from '../world/obstacles.js';
import { distanceToOtherRoads, nearRoad, pointOnRoad, roads } from '../world/road-network.js';

const ROAD_KIND = { road: 0, track: 1, dirt: 2, street: 3, paint: 4 };

export function makeRoads(scene) {
  const mat = new THREE.MeshStandardMaterial({
    transparent: true,
    depthWrite: true,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -4,
  });

  litMaterial(mat, 'road', {
    vp: `
      attribute vec4 aR;
      attribute vec3 aK;
      attribute float aJ;
      varying float vJ;
      varying vec4 vR;
      varying float vK;
      varying vec2 vA; // the way across the road
      varying vec3 vNw;
    `,
    v: 'vJ=aJ; vR=aR; vK=aK.x; vA=aK.yz; vNw=normal; transformed.y+=distance(position,cameraPosition)*.0012;',
    fp: /* glsl */ `
      varying float vJ;
      varying vec4 vR;
      varying float vK;
      varying vec2 vA; // the way across the road
      varying vec3 vNw;
      float ln(float x,float c,float w){
        float f=fwidth(x);
        return smoothstep(w*.5+f,w*.5-f*.2,abs(x-c))*min(1.,w/f);
      }
    `,
    f: [
      [
        '#include <map_fragment>',
        /* glsl */ `
          vec2 P=vWPos.xz;
          float u=vR.x,s=vR.y,hw=vR.z,k=vR.w,e=abs(u)-hw;
          float sharper=log2(uFine);
          vec4 mp=texture(tMap,wuv(P));
          float n1=texture(tNoise,P/37.).r,n2=texture(tNoise,P/9.).g,n3=texture(tNoise,P/140.).r;
          float R,al,gloss=1.;
          vec3 A;
          vec2 T;
          float dirt=step(1.5,vK)*step(vK,2.5), track=step(.5,vK)*step(vK,1.5), street=step(2.5,vK)*step(vK,3.5), painted=step(3.5,vK), wide=step(7.9,hw)*(1.-track);
          float snow=smoothstep(.45,.7,mp.g+(n3-.5)*.4);
          if(dirt>.5){
            float close=1.-smoothstep(45.,70.,distance(vWPos,cameraPosition)); // small detail blurs away beyond this
            vec4 a=texture(tAlb,vec3(P/4.,1.),sharper),b=texture(tAlb,vec3(P/3.1,7.),sharper);
            vec2 along=vec2(-vA.y,vA.x);
            float desert=mp.r*(1.-snow), dry=1.-uWet;
            // two wheel ruts that wander, and a fainter pair beside them where others have passed
            float x=u+(texture(tNoise,vec2(s/93.,.31)).r-.5)*2.2;
            float x2=x-sign(texture(tNoise,vec2(s/210.,.77)).r-.5)*2.15;
            float d1=(abs(x)-.86)*2.7,d2=(abs(x2)-.84)*3.;
            float r1=exp(-d1*d1),r2=.65*exp(-d2*d2)*smoothstep(.42,.58,texture(tNoise,vec2(s/61.,.12)).g);
            float rut=max(r1,r2);
            // stones thrown out of the ruts gather between them and in a bank along each side
            float bank=exp(-pow((e+.55+(n2-.5)*1.1)*1.9,2.));
            float loose=clamp((1.-rut)*(.3+.75*smoothstep(.4,.62,n2*.65+n1*.35))+bank*.6,0.,1.);
            vec3 earth=a.rgb*a.rgb*1.35,gravel=b.rgb*b.rgb*1.25;
            float m=smoothstep(.3,.62,b.a*.62+loose*.55-.12);
            A=mix(earth,gravel,m*.75);
            A*=mix(vec3(1.),vec3(1.62,.93,.6),desert);
            T=vec2(0.);
            if(close>0.) T=(m>.5?texture(tNrm,vec3(P/3.1,7.),sharper):texture(tNrm,vec3(P/4.,1.),sharper)).xy*2.-1.;
            T*=close*max(abs(m-.5)*2.,.4);
            R=.93;
            // dried mud in the hollows
            float pan=smoothstep(.55,.66,n1*.6+n3*.4)*(1.-rut*.8)*(1.-snow)*mix(.3,1.,desert);
            if(pan>.02){
              vec4 c=texture(tAlb,vec3(P/2.9,9.),sharper);
              A=mix(A,c.rgb*c.rgb*mix(vec3(.62,.6,.56),vec3(.95,.66,.47),desert),pan*.85);
              T=mix(T,texture(tNrm,vec3(P/2.9,9.),sharper).xy*2.-1.,pan*.85);
            }
            // packed hard and polished where the wheels go
            A*=1.-.42*rut;
            R-=.16*rut;
            T*=1.-.55*rut;
            T+=vA*(-2.*d1*2.7*sign(x)*r1*step(r2,r1)-2.*d2*3.*sign(x2)*r2*step(r1,r2))*.2;
            T-=vA*sign(u)*(e+.55)*bank*.5;
            // tyre treads pressed into them, and ripples shaken into the surface by passing wheels
            float tread=s*5.2+abs(fract((r1>r2?x:x2)*2.6)-.5)*1.5;
            float print=rut*smoothstep(.5,.2,fwidth(s)*5.2)*smoothstep(.36,.56,n2*.5+n1*.5);
            float groove=smoothstep(.16,.3,abs(fract(tread)-.5));
            A*=1.-.3*print*groove;
            T+=along*cos(tread*6.2832)*.42*print;
            float shake=s*7.6+(n2-.5)*5.+u*.25;
            float ripple=smoothstep(.5,.62,texture(tNoise,vec2(s/130.,.55)).r)*smoothstep(1.5,.5,fwidth(shake))*smoothstep(.3,-1.2,e);
            T+=along*cos(shake)*.3*ripple;
            A*=1.+.1*sin(shake+.6)*ripple;
            // single stones on top, dark where they meet the ground
            float lies=loose*(1.-rut)*(1.-pan*.75)*close;
            if(lies>.03){
            vec4 big=texture(tAlb,vec3(P.yx/8.3,7.),sharper);
            float stone=smoothstep(.62,.71,big.a)*lies;
            A*=1.-.45*smoothstep(.42,.62,big.a)*(1.-stone)*lies;
            A=mix(A,big.rgb*big.rgb*mix(vec3(.95,.9,.82),vec3(1.7,1.05,.72),desert),stone);
            if(stone>.01) T=mix(T,(texture(tNrm,vec3(P.yx/8.3,7.),sharper).yx*2.-1.)*1.5,stone);
            }
            A*=(.78+.42*n3)*(.86+.28*n1)*(1.+.22*dry*bank);
            al=1.-smoothstep(-.35,.75,e+(n2-.5)*1.9+(n1-.5)*1.1-(b.a-.5)*.9);
          } else {
            vec4 a=texture(tAlb,vec3(P/2.6,6.),sharper),na=texture(tNrm,vec3(P/2.6,6.),sharper);
            A=a.rgb*a.rgb*mix(1.15,.8,track)*(.72+.6*n3);
            A*=mix(vec3(1.72,1.64,1.52),vec3(1.),max(uWet,uNight)); // sun-bleached when dry
            T=(na.xy*2.-1.)*.8;
            R=na.b;
            float lane=hw*.5;
            float tr=exp(-pow((abs(abs(u)-lane)-.8)*2.2,2.));
            A*=1.-.2*tr*(1.-track);
            R-=.1*tr;
            float ol=exp(-pow(abs(abs(u)-lane)*1.6,2.));
            A*=1.-.2*ol*(1.-track)*n2;
            float rub=exp(-pow((u+clamp(k*260.,-.62,.62)*-hw)/2.3,2.));
            A*=1.-.4*rub*track;
            R-=.12*rub*track;
            float patchy=smoothstep(.635,.645,texture(tNoise,P/71.+.3).r)*(1.-track);
            A*=1.-.33*patchy;
            float cr=abs(texture(tNoise,P/19.).r-.5);
            float ck=smoothstep(.0055,.0015,cr)*smoothstep(.45,.62,n3+.1)*(1.-track);
            A*=1.-.7*ck;
            R=mix(R,.55,ck*.6);
            {
              vec2 mc=vec2(abs(u)-hw*.5,mod(s+13.,46.)-23.);
              float mr=length(mc);
              if(track<.5&&mr<.4){
                float rg=smoothstep(.34,.36,mr);
                vec2 mg=abs(fract(mc*11.)-.5);
                float st=step(.28,min(mg.x,mg.y)+.14*step(.36,mr));
                A=mix(vec3(.05,.048,.045),vec3(.11,.1,.095),st)*(.7+.5*n2)*(1.-.6*rg*step(mr,.385));
                R=.42;
                T=(mg-.25)*.8*(1.-rg);
              }
              vec2 rc=vec2(u,s)/vec2(3.1,7.3),ri=floor(rc),rf=(fract(rc)-.5)*vec2(3.1,7.3);
              float rh=fract(sin(dot(ri,vec2(12.98,78.23)))*43758.5);
              if(rh>.86&&track<.5&&length(P)<330.){
                vec2 rq=abs(rf)-vec2(1.1,1.4+rh);
                float rd=max(rq.x,rq.y);
                A*=mix(1.,.66,step(rd,0.));
                float tar=smoothstep(.05,.02,abs(rd));
                A*=1.-.6*tar;
                R=mix(R,.4,tar);
              }
              A*=.86+.28*texture(tNoise,P*1.9).r;
            }
            float worn=.62+.38*smoothstep(.28,.6,n2*.7+a.a*.4);
            float w=ln(abs(u),hw-.45,.14);
            float cs=abs(k)>.0045?1.:step(fract(s/12.),.42);
            float c=track>.5?0.:cs*ln(abs(u),abs(k)>.0045?.14:0.,.13);
            if(street>.5){
              c=max(c,ln(abs(u),hw*.5,.11)*step(fract(s/8.),.4));
            }
            float laneDash=0.;
            if(wide>.5){
              c=ln(abs(u),.17,.13);
              laneDash=ln(abs(u),hw*.5,.13)*step(fract(s/12.),.38)*smoothstep(4.4,4.6,vJ);
            }
            if(hw>12.) laneDash=ln(u,0.,.45)*step(fract(s/40.),.6)+ln(abs(u),hw-1.2,.3);
            vec3 yc=street>.5?vec3(.75,.75,.72):vec3(.8,.52,.08);
            float inJ=smoothstep(.15,.3,vJ);
            w*=inJ;
            c*=smoothstep(4.4,4.6,vJ);
            if(vJ<20.&&street+step(length(P),300.)>.5&&max(abs(P.x),abs(P.y))<285.){
              float zb=smoothstep(1.,1.05,vJ)*smoothstep(3.8,3.75,vJ)*smoothstep(.3,.26,abs(fract(u/1.1)-.5))*step(abs(u),hw-.5);
              float sl=smoothstep(4.55,4.6,vJ)*smoothstep(5.05,5.,vJ)*step(abs(u),hw-.5);
              w=max(w,max(zb,sl));
            }
            w=max(max(w,laneDash),painted);
            A=mix(A,vec3(.74,.74,.71),w*worn);
            A=mix(A,yc,c*worn);
            R=mix(R,.5,max(w,c)*.7);
            if(track>.5){
              float kb=smoothstep(.0035,.006,abs(k));
              float kz=smoothstep(-.06,0.,e)*kb;
              vec3 kc=mix(vec3(.62,.035,.03),vec3(.8),step(.5,fract(s/3.)));
              A=mix(A,kc*(.65+.5*n2),kz);
              R=mix(R,.5,kz);
              if(s<3.&&s>.6) A=mix(vec3(.02),vec3(.8),mod(floor(s/.8)+floor(u/.8),2.));
            }
            float edgeS=track>.5?smoothstep(.0035,.006,abs(k))*1.2:0.;
            al=1.-smoothstep(edgeS+.02,edgeS+.75,e+(n2-.5)*1.1);
            float dd=smoothstep(-1.3,.3,e+(n1-.5)*1.6)*(1.-track)*(1.-street)*step(300.,length(P));
            vec4 gv=texture(tAlb,vec3(P/3.,7.),sharper);
            A=mix(A,gv.rgb*gv.rgb*mix(vec3(.8),vec3(1.5,1.05,.7),mp.r),dd*.75);
          }
          {
            float sc=snow*(1.-.8*exp(-pow((abs(abs(u)-hw*.5)-.85)*1.5,2.))*(1.-smoothstep(-.8,.4,e)))*smoothstep(.16,.5,n2*.6+n1*.55);
            vec4 tr=snow>.02||dirt>.5?trackAt(P):vec4(0.);
            sc*=1.-.85*tr.z; // tyres clear the road
            sc=max(sc,snow*tr.w*.8);
            A*=1.-.35*dirt*tr.z;
            vec4 sa=texture(tAlb,vec3(P/5.,4.),sharper);
            A=mix(A,sa.rgb*sa.rgb*.92,sc);
            R=mix(R,.62,sc);
            T*=1.-.6*sc;
            T+=tr.xy*mix(.5,1.1,snow);
          }
          float wt=uWet*(1.-snow);
          float pud=wt*smoothstep(.575,.655,n3*.5+n1*.42+n2*.12+(1.-dirt)*exp(-pow((abs(abs(u)-hw*.5)-.8)*1.6,2.))*.09);
          A*=mix(1.,.5,wt)*mix(1.,.75,pud);
          R=mix(R,.3,wt*.8);
          R=mix(R,.03,pud);
          T*=1.-pud*.96;
          vec2 rgs=wt>.05&&distance(vWPos,cameraPosition)<45.?rings(P)*wt*smoothstep(45.,20.,distance(vWPos,cameraPosition)):vec2(0.);
          T+=rgs*mix(.25,.6,pud);
          float mOn=uRef*step(max(abs(P.x),abs(P.y)*1.12),292.);
          diffuseColor=vec4(A,al);
          if(al<.02) discard;
        `,
      ],
      ['#include <roughnessmap_fragment>', 'float roughnessFactor=clamp(R,.03,1.);'],
      [
        '#include <normal_fragment_maps>',
        '{ vec3 Nw=normalize(vNw+vec3(T.x,0.,T.y)*.55); normal=normalize((viewMatrix*vec4(Nw,0.)).xyz); }',
      ],
      [
        '#include <aomap_fragment>',
        `
          reflectedLight.indirectDiffuse*=streetBounce(vWPos);
          reflectedLight.indirectSpecular*=mix(.55,1.,uWet)*(1.-mOn);
          if(mOn>.5&&wt>.01){
            float F;
            vec3 rf=mirror(vWPos,T,rgs,pud,normalize(vWPos-cameraPosition),F);
            reflectedLight.indirectSpecular+=rf*F*wt;
            reflectedLight.directDiffuse*=1.-F*wt;
          }
        `,
      ],
    ],
  });
  const lat = [-1, -0.5, 0, 0.5, 1];
  const ORD = { road: 2, street: 1, track: 3, dirt: 0 };

  for (const R of roads) {
    const Lx = [-(R.hw + 1.5), -R.hw, 0, R.hw, R.hw + 1.5];
    const C = 64;
    const tot = R.closed ? R.n : R.n - 1;
    const lift =
      0.02 +
      ORD[R.kind] * 0.012 +
      (R.id === 'highway' ? 0.012 : 0) -
      (/^st/.test(R.id) ? 0.008 : 0) -
      (R.id === 'ew' ? 0.005 : 0);

    for (let st = 0; st < tot; st += C) {
      const en = Math.min(tot, st + C);
      const p = [];
      const nr = [];
      const r = [];
      const ks = [];
      const js = [];
      const ix = [];

      for (let i = st; i <= en; i++) {
        const q = R.w(i);
        const a = R.w(i - 1);
        const b = R.w(i + 1);
        const gr = (R.y[b] - R.y[a]) / (2 * R.step);
        const nx = -R.tx[q] * gr;
        const nz = -R.tz[q] * gr;
        const nl = Math.hypot(nx, 1, nz);

        for (let j = 0; j < 5; j++) {
          const l = Lx[j];
          p.push(R.x[q] + R.tz[q] * l, R.y[q] + lift - (j === 0 || j === 4 ? 0.1 : 0), R.z[q] - R.tx[q] * l);
          nr.push(nx / nl, 1 / nl, nz / nl);
          r.push(l, i * R.step, R.hw, R.k[q]);
          ks.push(ROAD_KIND[R.kind], R.tz[q], -R.tx[q]);
          js.push(Math.min(20, distanceToOtherRoads(R, R.x[q] + R.tz[q] * l, R.z[q] - R.tx[q] * l)));
        }

        if (i > st) {
          const o = (i - st) * 5;
          for (let j = 0; j < 4; j++) ix.push(o + j - 5, o + j, o + j - 4, o + j - 4, o + j, o + j + 1);
        }
      }

      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nr, 3));
      g.setAttribute('aR', new THREE.Float32BufferAttribute(r, 4));
      g.setAttribute('aK', new THREE.Float32BufferAttribute(ks, 3));
      g.setAttribute('aJ', new THREE.Float32BufferAttribute(js, 1));
      g.setIndex(ix);
      g.computeBoundingSphere();
      const m = new THREE.Mesh(g, mat);
      m.receiveShadow = true;
      m.renderOrder =
        1 +
        (R.id === 'highway' ? 0.9 : ORD[R.kind] * 0.2 - (/^st/.test(R.id) ? 0.1 : R.id === 'ew' ? 0.05 : 0));
      m.matrixAutoUpdate = false;
      releaseAfterUpload(m.geometry);
      scene.add(m);
    }
  }

  addJunctionMeshes(scene, mat);

  // guard rails and barriers
  const rail = [];
  const wall = [];
  const M = new THREE.Matrix4();
  const X = new THREE.Vector3();
  const Y = new THREE.Vector3();
  const Z = new THREE.Vector3();

  const place = (arr, R, i, l, len) => {
    const a = R.w(i);
    const b = R.w(i + 1);
    const ax = R.x[a] + R.tz[a] * l;
    const az = R.z[a] - R.tx[a] * l;
    const bx = R.x[b] + R.tz[b] * l;
    const bz = R.z[b] - R.tx[b] * l;
    const off = Math.abs(l) > R.hw + 1.5;
    const ay = off ? terrainHeight(ax, az) : R.y[a];
    const by = off ? terrainHeight(bx, bz) : R.y[b];

    Z.set(bx - ax, by - ay, bz - az);
    const L = Z.length();
    Z.normalize();
    X.set(0, 1, 0).cross(Z).normalize();
    Y.crossVectors(Z, X);
    if (l > 0) {
      X.negate();
      Z.negate();
    }

    const m = new THREE.Matrix4().makeBasis(X, Y, Z.clone().multiplyScalar(L / len));
    m.setPosition((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
    arr.push(m);
    addObstacle({ t: 1, x: (ax + bx) / 2, z: (az + bz) / 2, ax, az, bx, bz, y: Math.max(ay, by) + 1 });
  };

  for (const R of roads) {
    for (let i = 0; i < R.n - (R.closed ? 0 : 1); i++) {
      for (const sd of [-1, 1]) {
        const k = R.k[i];
        const hz = R.hw + 1.25;

        if (R.kind === 'street' || R.kind === 'dirt') continue;
        if (Math.hypot(R.x[i], R.z[i]) < CITY.r) continue;
        const px = o => R.x[i] + R.tz[i] * sd * o;
        const pz = o => R.z[i] - R.tx[i] * sd * o;

        const o2 = distanceToOtherRoads(R, px(hz), pz(hz));
        if (o2 < 9 || forecourtHeight(px(hz + 2), pz(hz + 2), 3) !== null) continue;
        if (inJumpLane(px(hz), pz(hz)) || inJumpLane(px(R.hw + 9), pz(R.hw + 9))) continue;
        const outside = k * sd < -0.0075;
        if (R.kind === 'track') {
          if (outside && distanceToOtherRoads(R, px(R.hw + 9), pz(R.hw + 9)) > 6) {
            const q = nearRoad(px(R.hw + 9), pz(R.hw + 9));
            if (!q || Math.abs(q.d) > R.hw + 7) place(wall, R, i, sd * (R.hw + 9), 4);
          }

          continue;
        }

        if (R.y[i] - terrainHeight(px(R.hw + 13), pz(R.hw + 13)) > 3.6 || (outside && Math.abs(k) > 0.011)) {
          place(rail, R, i, sd * hz, 4);
        }
      }
    }
  }

  const prof = [
    [0, 0.42],
    [0.07, 0.5],
    [0.07, 0.56],
    [0.01, 0.61],
    [0.07, 0.67],
    [0.07, 0.73],
    [0, 0.8],
  ];

  const v = [];

  for (let i = 0; i < 6; i++) {
    const [a, b] = prof[i];
    const [c, d] = prof[i + 1];

    for (const q of [
      [a, b, -2],
      [c, d, -2],
      [a, b, 2],
      [c, d, -2],
      [c, d, 2],
      [a, b, 2],
    ]) {
      v.push(q[0] - 0.05, q[1], q[2]);
    }
  }

  const wb = new THREE.BufferGeometry();
  wb.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  wb.computeVertexNormals();
  wb.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((v.length / 3) * 2), 2));
  scatterChunks(
    scene,
    mergeParts([paintGeometry(wb, '#b9bdc0'), boxPart(0.1, 1.1, 0.12, -0.12, 0.25, 0, '#8b8f92')]),
    vertexColorMaterial({ metalness: 0.75, roughness: 0.42, side: THREE.DoubleSide }),
    rail,
  );
  scatterChunks(
    scene,
    mergeParts([
      boxPart(0.5, 0.5, 1.98, 0, 0.25, -1, '#b3130f'),
      boxPart(0.5, 0.5, 1.98, 0, 0.25, 1, '#e8e8e4'),
      boxPart(0.42, 0.5, 1.98, 0, 0.74, -1, '#e8e8e4'),
      boxPart(0.42, 0.5, 1.98, 0, 0.74, 1, '#b3130f'),
      boxPart(0.05, 1.6, 0.05, -0.3, 1.7, 0, '#777'),
      boxPart(0.02, 1.5, 4, -0.3, 1.75, 0, '#556'),
    ]),
    vertexColorMaterial(),
    wall,
  );
}

/** Paved junction areas with rounded corners, drawn over the road strips, plus give-way lines. */
function addJunctionMeshes(scene, material) {
  const EDGE = 1.5;
  const LIFT = 0.075;
  const HALF_WIDTH = 7.5; // nominal, so the shader's edge effects land on the outline
  const position = [];
  const road = [];
  const kind = [];
  const index = [];
  const vertex = (x, y, z, edge, k) => {
    position.push(x, y, z);
    road.push(HALF_WIDTH + edge, x + z, HALF_WIDTH, 0);
    kind.push(k);
    return kind.length - 1;
  };
  for (const J of junctions) {
    const k = ROAD_KIND[J.kind];
    const y = J.y + LIFT;
    const centre = vertex(J.x, y, J.z, -EDGE, k);
    const inner = [];
    for (const corner of J.corners) {
      let previous = null;
      for (const p of corner) {
        const row = [-EDGE, 0, EDGE].map(e =>
          vertex(p.x + p.nx * e, e > 0 ? y - 0.12 : y, p.z + p.nz * e, e, k),
        );
        inner.push(row[0]);
        if (previous) {
          for (const e of [0, 1]) {
            index.push(previous[e], row[e], previous[e + 1], row[e], row[e + 1], previous[e + 1]);
          }
        }
        previous = row;
      }
    }
    inner.forEach((v, i) => index.push(centre, inner[(i + 1) % inner.length], v));
    if (J.kind === 'dirt') continue;
    for (const arm of J.arms) {
      if (!arm.minor || arm.R.kind === 'dirt') continue;
      const at = Math.max(...arm.cut) + 0.4;
      const quad = [];
      for (const [d, side] of [
        [at, 0.1],
        [at + 0.5, 0.1],
        [at, arm.R.hw - 0.6],
        [at + 0.5, arm.R.hw - 0.6],
      ]) {
        const p = pointOnRoad(arm.R, arm.s + arm.dir * d, arm.dir * side);
        quad.push(vertex(p.x, p.y + LIFT, p.z, -4, ROAD_KIND.paint));
      }
      index.push(quad[0], quad[1], quad[2], quad[2], quad[1], quad[3]);
      index.push(quad[0], quad[2], quad[1], quad[2], quad[3], quad[1]);
    }
  }
  const count = kind.length;
  const normal = new Float32Array(count * 3).map((_, i) => (i % 3 === 1 ? 1 : 0));
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  geometry.setAttribute('aR', new THREE.Float32BufferAttribute(road, 4));
  geometry.setAttribute('aK', new THREE.Float32BufferAttribute(kind, 1));
  geometry.setAttribute('aJ', new THREE.BufferAttribute(new Float32Array(count).fill(20), 1));
  geometry.setIndex(index);
  // junctions are far apart: draw double-sided so corner winding never matters
  const top = material.clone();
  top.side = THREE.DoubleSide;
  top.polygonOffsetFactor = -5;
  top.polygonOffsetUnits = -24; // always wins over the strips it covers
  top.onBeforeCompile = material.onBeforeCompile;
  top.customProgramCacheKey = material.customProgramCacheKey;
  const mesh = new THREE.Mesh(geometry, top);
  mesh.receiveShadow = true;
  mesh.renderOrder = 1.95;
  mesh.matrixAutoUpdate = false;
  releaseAfterUpload(mesh.geometry);
  scene.add(mesh);
}
