/**
 * HDR pipeline: MSAA scene -> SSAO -> aerial perspective + height fog -> bloom + god rays ->
 * motion blur at half size -> nitro light, tone map, grade.
 */
import * as THREE from 'three';
import { clamp, lerp } from '../core/math.js';
import { FULLSCREEN_VERTEX, drawPass } from './fullscreen.js';
import { Surroundings } from './surroundings.js';
import { GLSL_COMMON, uniforms } from './uniforms.js';

/*
 * Colour with no alpha packs into 32 bits instead of 64. The scene, bloom and mirror pictures are
 * read many times a frame, so this alone saves a fifth of the frame at full screen.
 */
const COMPACT = { type: THREE.UnsignedInt101111Type, format: THREE.RGBFormat };

// Second camera mirrored below the road, drawn at half resolution into a mip-mapped picture the wet road samples.
class Mirror {
  constructor() {
    this.rt = new THREE.WebGLRenderTarget(4, 4, {
      ...COMPACT,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
    });
    this.cam = new THREE.PerspectiveCamera();
    this.cam.layers.set(1);
    this.pl = new THREE.Plane();
    this.q = new THREE.Vector4();
    this.v = new THREE.Vector4();
    uniforms.tRef.value = this.rt.texture;
  }
  setSize(w, h) {
    this.rt.setSize(Math.max(2, w >> 1), Math.max(2, h >> 1));
  }
  render(r, scene, cam, y) {
    const c = this.cam;
    const d = cam.getWorldDirection(new THREE.Vector3());
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(cam.quaternion);

    c.position.copy(cam.position);
    c.position.y = 2 * y - c.position.y;
    c.up.set(up.x, -up.y, up.z);
    const t = d.clone();
    t.y = -t.y;
    c.lookAt(t.add(c.position));
    c.projectionMatrix.copy(cam.projectionMatrix);
    c.projectionMatrixInverse.copy(cam.projectionMatrixInverse);
    c.updateMatrixWorld();
    uniforms.uMVP.value.multiplyMatrices(cam.projectionMatrix, c.matrixWorldInverse);
    this.pl
      .setFromNormalAndCoplanarPoint(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, y + 0.02, 0))
      .applyMatrix4(c.matrixWorldInverse);
    const P = c.projectionMatrix;
    const e = P.elements;
    const p = this.v.set(this.pl.normal.x, this.pl.normal.y, this.pl.normal.z, this.pl.constant);
    const q = this.q;

    q.x = (Math.sign(p.x) + e[8]) / e[0];
    q.y = (Math.sign(p.y) + e[9]) / e[5];
    q.z = -1;
    q.w = (1 + e[10]) / e[14];
    p.multiplyScalar(2 / p.dot(q));
    e[2] = p.x;
    e[6] = p.y;
    e[10] = p.z + 1;
    e[14] = p.w;
    const au = r.shadowMap.autoUpdate;
    const nu = r.shadowMap.needsUpdate;
    r.shadowMap.needsUpdate = false;
    r.shadowMap.autoUpdate = false;
    uniforms.uMir.value = 1;
    const on = uniforms.uRef.value;
    uniforms.uRef.value = 0;
    uniforms.tRef.value = null;
    r.setRenderTarget(this.rt);
    r.render(scene, c);
    uniforms.tRef.value = this.rt.texture;
    uniforms.uRef.value = on;
    uniforms.uMir.value = 0;
    r.shadowMap.autoUpdate = au;
    r.shadowMap.needsUpdate = nu;
  }
}

/*
 * Work that need not be done every frame takes turns, so that no frame has much more to do than the
 * others: one of each four draws the wet-road mirror, one a side of the surroundings, and two the
 * glow, the first of them with the wide shadows (see loop.js). The mirror picture remembers where it
 * was taken from, so an older one still lines up.
 */
const TURN = { of: 4, mirror: 1, surroundings: 3 };

export class Post {
  constructor(r) {
    this.r = r;
    const H = { type: THREE.HalfFloatType, depthBuffer: false };
    const C = { ...COMPACT, depthBuffer: false };

    const dt = new THREE.DepthTexture(4, 4, THREE.FloatType);
    this.sc = new THREE.WebGLRenderTarget(4, 4, { ...COMPACT, depthTexture: dt });
    this.ao = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false });
    this.ao2 = this.ao.clone();
    this.co = new THREE.WebGLRenderTarget(4, 4, C);
    this.small = new THREE.WebGLRenderTarget(4, 4, {
      ...C,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
    });
    this.vo = new THREE.WebGLRenderTarget(4, 4, H);
    this.vo2 = new THREE.WebGLRenderTarget(4, 4, H);
    this.st = new THREE.WebGLRenderTarget(4, 4, C);
    this.st2 = new THREE.WebGLRenderTarget(4, 4, C);
    this.vol = true;
    this.gr = new THREE.WebGLRenderTarget(4, 4, C);
    this.bl = [...Array(6)].map(() => new THREE.WebGLRenderTarget(4, 4, C));
    this.up = [...Array(5)].map(() => new THREE.WebGLRenderTarget(4, 4, C));
    const mk = (f, u) =>
      new THREE.ShaderMaterial({
        vertexShader: FULLSCREEN_VERTEX,
        fragmentShader: 'varying vec2 vUv;\n' + f,
        uniforms: u,
        depthTest: false,
        depthWrite: false,
      });

    const u = (this.u = {
      tC: { value: this.sc.texture },
      tD: { value: dt },
      tA: { value: this.ao2.texture },
      iVP: { value: new THREE.Matrix4() },
      pVP: { value: new THREE.Matrix4() },
      uCp: { value: new THREE.Vector3() },
      uRes: { value: new THREE.Vector2() },
      uFog: { value: 0.00009 },
      uHF: { value: 0.0004 },
      uSc: { value: new THREE.Vector3() },
      uExp: { value: 1 },
      uGo: { value: new THREE.Vector3() }, // how far the car goes while the shutter is open
      iCar: { value: new THREE.Matrix4() },
      uCH: { value: new THREE.Vector3(1.2, 1.2, 2.7) },
      uAO: { value: 1 },
      uSpd: { value: 0 },
      uNos: { value: 0 },
      uStreak: { value: 1 }, // how far the edges smear under nitro
      uFl: { value: 0 },
      uDof: { value: 0 },
      P: { value: new THREE.Matrix4() },
      uRew: { value: 0 },
      uAir: { value: 0 },
      uMvN: { value: 0 }, // how many cars are listed in uMv
      uMv: {
        value: Array.from({ length: 16 }, () => new THREE.Vector4()),
      },
      tV: { value: this.vo2.texture },
      VP: { value: (this.vp = new THREE.Matrix4()) },
    });

    const WP = `
        uniform sampler2D tD;
        uniform mat4 iVP,P;
        uniform vec3 uCp;
        uniform vec2 uRes;
        vec3 wp(vec2 uv,float d){
          vec4 p=iVP*vec4(uv*2.-1.,d*2.-1.,1.);
          return p.xyz/p.w;
        }
        float lz(float d){
          return P[3][2]/((d*2.-1.)+P[2][2]);
        }
      `;

    const STREAK = `
        uniform mat4 VP;
        uniform vec3 uGo;
        vec2 streakAt(vec2 uv,vec3 p){
          vec4 h=VP*vec4(p+uGo,1.);
          if(h.w<.1) return vec2(0.);
          vec2 v=uv-(h.xy/h.w*.5+.5);
          return v*min(1.,.05/max(length(v),1e-5));
        }
      `;

    this.mAO = mk(
      WP +
        `
          float ign(vec2 p){
            return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));
          }
          vec3 vp(vec2 uv){
            vec2 S=vec2(textureSize(tD,0));
            uv=(floor(uv*S)+.5)/S;
            float z=lz(texture(tD,uv).r);
            return vec3((uv*2.-1.)*vec2(1./P[0][0],1./P[1][1])*z,-z);
          }
          void main(){
            float d=texture(tD,vUv).r;
            if(d>=1.){
              gl_FragColor=vec4(1.);
              return;
            }
            vec3 p=vp(vUv);
            if(-p.z>140.){
              gl_FragColor=vec4(1.);
              return;
            }
            vec2 px=1./uRes;
            vec3 a=vp(vUv+vec2(px.x,0.))-p,b=p-vp(vUv-vec2(px.x,0.)),c=vp(vUv+vec2(0.,px.y))-p,e=p-vp(vUv-vec2(0.,px.y));
            vec3 n=normalize(cross(abs(a.z)<abs(b.z)?a:b,abs(c.z)<abs(e.z)?c:e));
            float R=.9,o=0.,ph=ign(gl_FragCoord.xy)*6.283;
            float sr=clamp(R*P[1][1]*.5/-p.z,px.y*3.,.16);
            for(int i=0;i<10;i++){
              float t=(float(i)+.5)/10.;
              float an=ph+t*6.283*2.4;
              vec2 q=vUv+vec2(cos(an)*uRes.y/uRes.x,sin(an))*sr*t;
              vec3 v=vp(q)-p;
              float l=length(v);
              o+=max(0.,dot(n,v)/l-.08-.004*-p.z)*smoothstep(R*1.6,R*.3,l);
            }
            float r=clamp(1.-o*.24*uA(),0.,1.);
            gl_FragColor=vec4(mix(r*r,1.,smoothstep(90.,140.,-p.z)),0.,0.,1.);
          }
        `.replace('uA()', '1.'),
      u,
    );
    this.mAB = mk(
      WP +
        `
          uniform sampler2D tX;
          void main(){
            float d=lz(texture(tD,vUv).r);
            float s=0.,w=0.;
            vec2 px=1./uRes;
            for(int y=-2;y<=1;y++)for(int x=-2;x<=1;x++){
              vec2 q=vUv+(vec2(x,y)+.5)*px;
              float k=exp(-abs(lz(texture(tD,q).r)-d)*(6./(.3+d*.06)));
              s+=texture(tX,q).r*k;
              w+=k;
            }
            gl_FragColor=vec4(w>.01?s/w:texture(tX,vUv).r);
          }
        `,
      { ...u, tX: { value: this.ao.texture } },
    );
    /*
     * How far every pixel moved since the last frame, worked out once at scene resolution and read by
     * the upscaler. xy is the movement in the picture, z is 1 on moving cars and 2 on the player's own.
     * w is the length of the speed streak there. Streaks come from the car's own travel, never from the
     * camera turning, so looking around stays sharp.
     */
    this.mo = new THREE.WebGLRenderTarget(4, 4, H);
    this.mMo = mk(
      WP +
        `
          uniform mat4 pVP,iCar,pCar;
          uniform vec3 uCH;
          uniform vec4 uMv[16];
          uniform int uMvN;
          ` +
        STREAK +
        `
          void main(){
            ivec2 at=ivec2(gl_FragCoord.xy),last=ivec2(uRes)-1;
            #define DEPTH(X,Y) texelFetch(tD,clamp(at+ivec2(X,Y),ivec2(0),last),0).r
            // the nearest surface around here decides how the pixel moved
            float d=min(DEPTH(0,0),min(min(DEPTH(1,1),DEPTH(-1,-1)),min(DEPTH(1,-1),DEPTH(-1,1))));
            vec3 p=wp(vUv,d),from=p;
            vec3 q=(iCar*vec4(p,1.)).xyz;
            float who=0.;
            if(all(lessThan(abs(q),uCH))&&q.y>-.86){
              from=(pCar*vec4(q,1.)).xyz;
              who=2.;
            } else for(int i=0;i<uMvN;i++){
              vec3 e=p-uMv[i*2].xyz;
              if(dot(e,e)<uMv[i*2+1].w&&e.y>-.5){
                from-=uMv[i*2+1].xyz;
                who=1.;
                break;
              }
            }
            vec4 h=pVP*vec4(from,1.);
            vec2 was=h.w>0.?h.xy/h.w*.5+.5:vec2(9.);
            gl_FragColor=vec4(vUv-was,who,who>.5?0.:length(streakAt(vUv,p)));
          }
        `,
      u,
    );
    // Temporal upscaling: the scene is drawn small with a sub-pixel camera shift each frame, and the full-size picture is rebuilt from the frames before it.
    this.hi = [0, 1].map(() => new THREE.WebGLRenderTarget(4, 4, H));
    this.hk = 0;
    this.taa = true;
    Object.assign(u, {
      uJit: { value: new THREE.Vector2() },
      uOut: { value: new THREE.Vector2() },
      pCar: { value: new THREE.Matrix4() },
      uKeep: { value: 0 },
      uLens: { value: 0 }, // raindrops on the windscreen
      uSharp: { value: 0.22 },
    });
    this.mTa = mk(
      WP +
        `
          uniform sampler2D tX,tH,tM;
          uniform vec2 uJit,uOut;
          uniform float uKeep;
          vec3 tm(vec3 c){
            return c/(1.+max(c.r,max(c.g,c.b)));
          }
          vec3 un(vec3 c){
            return c/max(1.-max(c.r,max(c.g,c.b)),.004);
          }
          vec3 hist(vec2 uv){
            vec2 p=uv*uOut,c=floor(p-.5)+.5,f=p-c,w0=f*(-.5+f*(1.-.5*f)),w1=1.+f*f*(-2.5+1.5*f),w2=f*(.5+f*(2.-1.5*f)),w3=f*f*(-.5+.5*f),wm=w1+w2;
            vec2 a=(c-1.)/uOut,b=(c+w2/wm)/uOut,d=(c+2.)/uOut;
            vec4 s=vec4(texture(tH,vec2(b.x,a.y)).rgb,1.)*wm.x*w0.y+vec4(texture(tH,vec2(a.x,b.y)).rgb,1.)*w0.x*wm.y+vec4(texture(tH,b).rgb,1.)*wm.x*wm.y+vec4(texture(tH,vec2(d.x,b.y)).rgb,1.)*w3.x*wm.y+vec4(texture(tH,vec2(b.x,d.y)).rgb,1.)*wm.x*w3.y;
            return max(s.rgb/s.a,0.);
          }
          void main(){
            // the new frame, from the five closest pixels
            vec2 q=vUv*uRes, c0=floor(q), f0=c0+.5-uJit-q;
            ivec2 at=ivec2(c0), last=ivec2(uRes)-1;
            float rt=uOut.x/uRes.x;
            vec3 cur=vec3(0.),mn=vec3(9.),mx=vec3(-9.),m=vec3(0.),m2=vec3(0.);
            float ws=0.,closest=9.;
            #define TAP(X,Y) { \
              vec3 k=tm(texelFetch(tX,clamp(at+ivec2(X,Y),ivec2(0),last),0).rgb); \
              vec2 o=f0+vec2(X,Y); \
              float r2=dot(o,o),w=max(0.,1.-r2*.5); \
              w*=w*w; \
              cur+=k*w; ws+=w; closest=min(closest,r2); \
              m+=k; m2+=k*k; mn=min(mn,k); mx=max(mx,k); \
            }
            TAP(0,0) TAP(1,0) TAP(-1,0) TAP(0,1) TAP(0,-1)
            cur/=max(ws,1e-4);
            float wb=exp(-closest*rt*rt*.9);
            m*=.2;
            vec3 sd=sqrt(max(m2*.2-m*m,0.));
            vec3 moved=texelFetch(tM,clamp(at,ivec2(0),last),0).xyz;
            float mv=min(moved.z,1.);
            vec2 hu=vUv-moved.xy;
            float ok=uKeep*step(0.,hu.x)*step(hu.x,1.)*step(0.,hu.y)*step(hu.y,1.);
            float sp=length((hu-vUv)*uOut);
            vec3 H=tm(hist(hu));
            float g=mix(1.35,.95,min(1.,sp*.05));
            vec3 lo=max(mn,m-sd*g),hi=min(mx,m+sd*g);
            lo=min(lo,cur);
            hi=max(hi,cur);
            vec3 ce=(lo+hi)*.5,ex=(hi-lo)*.5+1e-4,df=H-ce,ts=abs(df/ex);
            float mt=max(ts.x,max(ts.y,ts.z));
            if(mt>1.) H=ce+df/mt;
            float a=mix(.035,.13,wb)+min(.1,sp*.0022)+mv*.03;
            a=mix(1.,a,ok);
            gl_FragColor=vec4(un(mix(H,cur,a)),1.);
          }
        `,
      { ...u, tX: { value: this.co.texture }, tH: { value: null }, tM: { value: this.mo.texture } },
    );
    // light in the air: march the ray at half resolution, jittered, collecting the closest lamps, signs and headlights
    this.mVo = mk(
      GLSL_COMMON +
        WP +
        `
          uniform float uAir;
          float ign(vec2 p){
            return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));
          }
          void main(){
            float d=texture(tD,vUv).r;
            vec3 p=wp(vUv,d),v=p-uCp;
            float D=length(v);
            v/=D;
            D=min(D,78.);
            float jt=ign(gl_FragCoord.xy+fract(uTime*7.)*17.);
            vec3 s=vec3(0.);
            float T=1.;
            const float N=8.; // few steps, but each frame starts them elsewhere and the upscaler averages
            float pt=1.2;
            for(int i=0;i<8;i++){
              float f=(float(i)+jt)/N;
              float t=1.2+(D-1.2)*f*f*.55+(D-1.2)*f*.45;
              float dt=max(t-pt,0.);
              pt=t;
              vec3 q=uCp+v*t;
              float gy=max(q.y-max(uCp.y-3.,0.),0.);
              float n=texture(tNoise,q.xz/31.+vec2(uTime*.011,q.y*.05)).r*.7+texture(tNoise,q.xz/9.+vec2(q.y*.11,-uTime*.03)).g*.55;
              float dn=uAir*(.011*exp(-gy*.16)+.0035)*smoothstep(.34,.85,n)*2.*smoothstep(1.5,9.,t);
              if(dn<1e-5) continue;
              vec3 L=vec3(0.);
              Lt o;
              uvec4 ids=cellLights(q,0);
              if(uLamp>.01) for(int k=0;k<3;k++){
                if(ids[k]==0u) break;
                if(lightFrom(ids[k],q,o)) L+=o.c*(.10+.22*pow(max(dot(v,o.l),0.),3.));
              }
              for(int k=0;k<2;k++) if(carLight(q,k,o)) L+=o.c*(.015+.3*pow(max(dot(v,o.l),0.),6.));
              s+=T*L*dn*dt*2.6;
              T*=exp(-dn*dt*.7);
            }
            gl_FragColor=vec4(min(s,vec3(20.)),T);
          }
        `,
      { ...uniforms, ...u },
    );
    this.mVb = mk(
      WP +
        `
          uniform sampler2D tX;
          void main(){
            float d=lz(texture(tD,vUv).r);
            vec4 s=vec4(0.);
            float w=0.;
            vec2 px=1./uRes;
            for(int y=-1;y<=2;y++)for(int x=-1;x<=2;x++){
              vec2 q=vUv+(vec2(x,y)-.5)*px*1.4;
              float k=exp(-abs(lz(texture(tD,q).r)-d)*(2.5/(1.+d*.12)))+.002;
              s+=texture(tX,q)*k;
              w+=k;
            }
            gl_FragColor=s/w;
          }
        `,
      { ...u, tX: { value: this.vo.texture } },
    );
    this.mCo = mk(
      GLSL_COMMON +
        WP +
        `
          uniform sampler2D tC,tA,tV;
          uniform float uAir,uFog,uHF,uAO,uMist;
          // fog lies in a layer over the ground and drifts in banks
          vec3 inMist(vec3 c,vec3 v,float D){
            if(uMist<.01) return c;
            float through=max(min(D,75./max(v.y,.02))-5.,0.);
            float bank=texture(tNoise,(uCp.xz+v.xz*min(through,70.))/260.+uTime*vec2(.004,.0025)).r;
            float T=exp(-uMist*.02*(.55+.9*bank)*through);
            vec3 sky=skyLUT(normalize(vec3(v.x,.35,v.z)))*.6+skyLUT(vec3(0.,1.,0.))*.4;
            sky=mix(sky,vec3(dot(sky,vec3(.3,.59,.11))),.7);
            return c*T+sky*(1.-T);
          }
          uniform mat4 VP,iCar;
          uniform vec3 uCH;
          void main(){
            vec3 c=texture(tC,vUv).rgb;
            c=min(max(c,0.),vec3(300.));
            float d=texture(tD,vUv).r;
            if(d<1.){
              if(uAO>.5) c*=mix(vec3(1.),pow(vec3(texture(tA,vUv).r),vec3(1.,1.03,1.06)),1.-smoothstep(1.5,5.,dot(c,vec3(.33))));
              vec3 p=wp(vUv,d),v=p-uCp;
              float D=length(v);
              v/=D;
              {
                vec2 px=p.xz;
                float road=0.,rough=0.;
                vec3 n=vec3(0.,1.,0.);
                if(p.y<.12&&D<1400.){
                  float dep=max(abs(px.x),abs(px.y))<SIZE*.5-8.?-hAt(px):30.;
                  road=smoothstep(.2,1.2,dep)*(1.-smoothstep(900.,1400.,D));
                  vec2 w=texture(tNrm,vec3(px/17.+vec2(.014,.01)*uTime,8.)).xy*2.-1.;
                  n=normalize(vec3(w.x*.12,1.,w.y*.12));
                } else if(uWet>.05&&D<170.&&!(uRef>.5&&p.y>15.&&max(abs(p.x),abs(p.z)*1.12)<292.)){ // city streets have their own mirror
                  vec4 mp=texture(tMap,wuv(px));
                  float gy=hAt(px);
                  float n1=texture(tNoise,px/37.).r,n3=texture(tNoise,px/140.).r;
                  road=uWet*step(mp.a,.02)*smoothstep(.75,.35,abs(p.y-gy))*(.3+.7*smoothstep(.47,.6,n3*.62+n1*.42))*(1.-smoothstep(.45,.7,mp.g))*(1.-smoothstep(110.,170.,D));
                  vec2 w=texture(tNoise,px/1.7).rg-.5;
                  n=normalize(vec3(w.x*.035,1.,w.y*.035));
                }
                vec3 cq=(iCar*vec4(p,1.)).xyz;
                if(all(lessThan(abs(cq),uCH))&&cq.y>-.86) road=0.;
                if(road>.01){
                  vec3 r=reflect(v,n);
                  float F=.04+.96*pow(1.-max(-dot(v,n),0.),5.);
                  float t=max(.4,D*.02),st=1.;
                  vec3 hc=vec3(0.);
                  float hit=0.;
                  float j=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.0671,.00584))));
                  for(int i=0;i<26;i++){
                    vec3 q=p+r*t*(1.+j*.18);
                    vec4 h=VP*vec4(q,1.);
                    if(h.w<=0.)break;
                    vec2 s=h.xy/h.w*.5+.5;
                    if(s.x<0.||s.x>1.||s.y<0.||s.y>1.)break;
                    float dz=texture(tD,s).r;
                    float z=lz(dz);
                    if(dz<1.&&h.w>z&&h.w-z<max(1.2,t*.3)&&wp(s,dz).y>p.y+.12){
                      hc=min(texture(tC,s).rgb,vec3(20.));
                      vec2 e=smoothstep(vec2(0.),vec2(.12),s)*smoothstep(vec2(1.),vec2(.88),s);
                      hit=e.x*e.y;
                      break;
                    }
                    t*=1.24;
                  }
                  c=mix(c,hc,hit*road*clamp(F*1.25+.1,0.,.85));
                }
              }
              vec3 b=vec3(.72,.98,1.5)*uFog;
              float hy=max(uCp.y,0.);
              float k=v.y*D/38.;
              float hf=uHF*exp(-hy/38.)*(abs(k)>.001?(1.-exp(-k))/k:1.)*max(D-60.,0.);
              if(uRain>.05){
                // sheets of rain drifting past in the distance, too far away to see as single drops
                float az=atan(v.x,v.z)*.6366;
                // az jumps where it wraps round behind north; a fixed mip level keeps that from drawing a white line
                float sheet=textureLod(tNoise,vec2(az*2.,v.y*.35+uTime*.5),0.).r*.6+textureLod(tNoise,vec2(az*5.,v.y*.8+uTime*1.1),0.).g*.4;
                hf+=uRain*max(sheet-.3,0.)*.011*clamp(D-14.,0.,90.);
              }
              vec3 T=exp(-b*max(D-20.,0.)-hf);
              vec3 in1=skyLUT(normalize(vec3(v.x,max(v.y,0.)*.4+.035,v.z)));
              float m=max(dot(v,uSun),0.);
              in1+=uSunCol*(.035*pow(m,6.)+.12*pow(m,40.))*smoothstep(0.,.15,uSun.y+.05);
              c=inMist(c*T+in1*(1.-T),v,D);
            } else c=inMist(c,normalize(wp(vUv,.5)-uCp),1e5);
            if(uAir>.01){
              vec4 vv=texture(tV,vUv);
              c=c*vv.a+vv.rgb;
            }
            gl_FragColor=vec4(c,1.);
          }
        `,
      { ...uniforms, ...u },
    );
    const X = (this.x = {
      tX: { value: null },
      tY: { value: null },
      px: { value: new THREE.Vector2() },
      k: { value: 0 },
      uE: u.uExp,
    });

    this.mDn = mk(
      `
        uniform sampler2D tX;
        uniform vec2 px;
        uniform float k,uE;
        vec3 s(vec2 o){
          vec3 c=texture(tX,vUv+o*px).rgb;
          if(k>.5){
            c=min(c,40.);
            float b=max(c.r,max(c.g,c.b))*uE;
            c*=smoothstep(.7,2.6,b);
            c/=1.+max(c.r,max(c.g,c.b))*.25;
          }
          return c;
        }
        void main(){
          vec3 c=s(vec2(0.))*.125;
          c+=(s(vec2(-1,-1))+s(vec2(1,-1))+s(vec2(-1,1))+s(vec2(1,1)))*.125;
          c+=(s(vec2(-2,0))+s(vec2(2,0))+s(vec2(0,-2))+s(vec2(0,2)))*.0625;
          c+=(s(vec2(-2,-2))+s(vec2(2,-2))+s(vec2(-2,2))+s(vec2(2,2)))*.03125;
          gl_FragColor=vec4(c,1.);
        }
      `,
      X,
    );
    this.mUp = mk(
      `
        uniform sampler2D tX,tY;
        uniform vec2 px;
        void main(){
          vec3 c=texture(tX,vUv).rgb*4.;
          for(int i=0;i<4;i++){
            vec2 a=vec2(i<2?-1.:1.,i%2==0?-1.:1.);
            c+=texture(tX,vUv+a*px).rgb+texture(tX,vUv+(i<2?vec2(a.y,0.):vec2(0.,a.y))*px).rgb*2.;
          }
          gl_FragColor=vec4(c/16.*.62+texture(tY,vUv).rgb*.5,1.);
        }
      `,
      X,
    );
    this.mGr = mk(
      `
        uniform sampler2D tX,tD;
        uniform vec3 uSc;
        void main(){
          vec3 s=vec3(0.);
          vec2 d=(uSc.xy-vUv)/26.,p=vUv+d*fract(52.98*fract(dot(gl_FragCoord.xy,vec2(.0671,.00584))));
          float w=1.;
          for(int i=0;i<26;i++){
            if(texture(tD,p).r>=1.) s+=min(texture(tX,p).rgb,vec3(14.))*w;
            w*=.955;
            p+=d;
          }
          float f=smoothstep(1.1,.0,distance(vUv,uSc.xy));
          gl_FragColor=vec4(s/26.*uSc.z*f*f,1.);
        }
      `,
      { ...u, tX: { value: this.bl[1].texture } },
    );
    // Motion blur and the nitro rush, at half size: whatever they touch is soft anyway. The final pass
    // mixes this in where the picture moves and keeps the sharp one everywhere else.
    this.bu = new THREE.WebGLRenderTarget(4, 4, C);
    this.mBu = mk(
      GLSL_COMMON +
        WP +
        `
          uniform sampler2D tX,tM;
          uniform float uNos,uStreak;
          ` +
        STREAK +
        `
          float ign(vec2 p){
            return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));
          }
          void main(){
            float streaks=texture(tM,vUv).w;
            float jt=ign(gl_FragCoord.xy+fract(uTime)*37.);
            float zc=lz(texture(tD,vUv).r);
            vec3 c=min(texture(tX,vUv).rgb,vec3(40.));
            if(streaks>.0004){
              vec2 v=streakAt(vUv,wp(vUv,texture(tD,vUv).r));
              float w=1.;
              for(int i=0;i<8;i++){
                vec2 q=vUv-v*((float(i)+jt)/8.-.5);
                float ok=smoothstep(.35,.6,lz(texture(tD,q).r)/zc); // nothing closer smears over what is behind it
                if(ok>0.) c+=min(texture(tX,q).rgb,vec3(40.))*ok;
                w+=ok;
              }
              c/=w;
            }
            if(uNos*uStreak>.01){
              vec2 away=vUv-.5;
              float rush=smoothstep(.05,.42,dot(away,away)*1.6)*uNos*uStreak;
              vec3 far=vec3(0.);
              for(int i=1;i<=6;i++) far+=min(texture(tX,vUv-away*rush*.16*(float(i)-jt)/6.).rgb,vec3(20.));
              c=mix(c,far/6.,smoothstep(0.,.25,rush));
            }
            gl_FragColor=vec4(c,1.);
          }
        `,
      { ...uniforms, ...u, tX: { value: this.co.texture }, tM: { value: this.mo.texture } },
    );
    this.mF = mk(
      GLSL_COMMON +
        WP +
        `
          uniform sampler2D tX,tB,tG,tS,tM,tU;
          uniform vec3 uSc;
          uniform float uExp,uSpd,uNos,uStreak,uFl,uDof,uRew;
          vec3 aces(vec3 c){
            c=mat3(.59719,.076,.0284,.35458,.90834,.13383,.04823,.01566,.83777)*c;
            vec3 a=c*(c+.0245786)-.000090537,b=c*(.983729*c+.432951)+.238081;
            return clamp(mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602)*(a/b),0.,1.);
          }
          float ign(vec2 p){
            return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));
          }
          // raindrops sitting on the lens: how far each bends the picture behind it
          uniform float uLens,uSharp;
          vec2 lensDrops(vec2 at){
            vec2 bend=vec2(0.);
            at.x*=uRes.x/uRes.y;
            for(int k=0;k<2;k++){
              vec2 g=at*(k==0?5.5:12.)+float(k)*3.7;
              vec2 cell=floor(g);
              vec3 h=fract(sin(vec3(dot(cell,vec2(127.1,311.7)),dot(cell,vec2(269.5,183.3)),dot(cell,vec2(113.5,271.9))))*43758.5);
              float age=fract(uTime*(.09+.1*h.y)+h.z);
              float there=step(h.z,.2*uLens)*smoothstep(0.,.04,age)*smoothstep(1.,.55,age);
              if(there<=0.) continue;
              vec2 d=fract(g)-.5-(h.xy-.5)*.5;
              d.y+=age*age*.22; // slides down as it dries
              d.y*=.82;
              float r=(.07+.13*h.x)*(1.-.35*age);
              bend+=d*smoothstep(r,r*.2,length(d))*there*(k==0?.17:.1);
            }
            return bend;
          }
          void main(){
            vec2 uv=vUv;
            if(uLens>.05) uv=clamp(uv-lensDrops(vUv),0.,1.);
            if(uRew>.01){
              uv.x+=uRew*.004*sin(uv.y*240.+uTime*60.)*step(.6,fract(uv.y*3.-uTime*2.));
            }
            float d=texture(tD,uv).r;
            vec3 c=texture(tX,uv).rgb;
            {
              vec2 e=1./uRes;
              vec3 a=texture(tX,uv+vec2(e.x,0.)).rgb,b=texture(tX,uv-vec2(e.x,0.)).rgb,g=texture(tX,uv+vec2(0.,e.y)).rgb,h=texture(tX,uv-vec2(0.,e.y)).rgb;
              vec3 mn=min(c,min(min(a,b),min(g,h))),mx=max(c,max(max(a,b),max(g,h)));
              c=clamp(c+(c*4.-a-b-g-h)*uSharp,mn,mx);
            }
            float jt=ign(gl_FragCoord.xy+fract(uTime)*37.);
            if(uDof>.01){
              float z=lz(d);
              float co=clamp(abs(1.-uDof/max(z,.1))*.012-.0012,0.,.009)*(z<uDof?1.4:1.);
              if(co>.0004){
                vec3 s=c;
                float w=1.;
                for(int i=0;i<26;i++){
                  float r=sqrt((float(i)+jt)/26.),a=float(i)*2.4;
                  vec2 q=uv+vec2(cos(a)*uRes.y/uRes.x,sin(a))*r*co;
                  float z2=lz(texture(tD,q).r);
                  float c2=clamp(abs(1.-uDof/max(z2,.1))*.012-.0012,0.,.009);
                  float k=step(r*co*.5,c2+.0005)+.02;
                  vec3 t=min(texture(tX,q).rgb,vec3(20.));
                  s+=t*k;
                  w+=k;
                }
                c=s/w;
              }
            } else {
              vec2 away=uv-.5;
              float rush=smoothstep(.05,.42,dot(away,away)*1.6)*uNos;
              float soft=smoothstep(.0008,.0032,texture(tM,uv).w);
              soft=max(soft,smoothstep(0.,.2,rush*uStreak));
              if(soft>.01){
                // four taps between the texels average the dither of the blur away
                vec2 t=1.5/uRes;
                vec3 b=texture(tU,uv+t).rgb+texture(tU,uv-t).rgb+texture(tU,uv+vec2(t.x,-t.y)).rgb+texture(tU,uv+vec2(-t.x,t.y)).rgb;
                c=mix(c,b*.25,soft);
              }
              // nitro: the edges of the picture light up blue
              c*=mix(vec3(1.),vec3(.92,.98,1.1),smoothstep(0.,.25,rush));
              c+=vec3(.004,.025,.08)*rush/max(uExp,.2);
            }
            vec3 B=texture(tB,uv).rgb;
            c+=B*mix(.12,.085,uNight);
            c+=texture(tS,uv).rgb*vec3(.6,.78,1.)*.3;
            c+=texture(tG,uv).rgb;
            if(uSc.z>.01){
              vec2 s=uSc.xy;
              float vis=step(1.,texture(tD,clamp(s,0.,1.)).r)*step(abs(s.x-.5),.5)*step(abs(s.y-.5),.5)*uSc.z;
              vec2 a=vec2(uRes.x/uRes.y,1.);
              for(int i=0;i<4;i++){
                float f=float(i)*.45+.35;
                vec2 g=mix(s,vec2(1.)-s,f);
                float r=length((uv-g)*a);
                c+=uSunCol*vis*.0035*(.6+.4*cos(vec3(0.,2.,4.)+float(i)*1.7))*smoothstep(.05+.03*float(i),.045+.02*float(i),r);
              }
            }
            c*=uExp;
            vec2 e=vUv-.5;
            c*=1.-dot(e,e)*(.62+.35*uSpd);
            c=aces(c*1.55);
            c=pow(c,vec3(1./2.2));
            float L=dot(c,vec3(.3,.59,.11));
            c=mix(vec3(L),c,mix(1.2,1.1,max(uNight,uWet))-uRew*.6);
            float leaf=max(c.g-max(c.r,c.b),0.)*(1.-uNight); // sunlit grass: olive, not neon
            c+=vec3(.16,-.3,.02)*leaf;
            c=max(c-.012,0.)/.988;
            // cool shadows and warm lights at night; by day the sky has already tinted the shade enough
            float dark=1.-smoothstep(.04,.6,L);
            c=mix(c,vec3(L),.6*dark*(1.-uNight)*smoothstep(0.,.12,c.b-c.r));
            c*=mix(mix(vec3(1.03,1.,.96),vec3(.93,.985,1.07),uNight),vec3(1.035,1.,.94),smoothstep(.04,.72,L));
            c=mix(c,c*c*(3.-2.*c),mix(.42,.16,max(uNight,uWet))); // sunlight needs harder shadows than street light
            c+=(ign(gl_FragCoord.xy*1.7+uTime*61.)-.5)*.014;
            c=mix(c,vec3(1.),uFl);
            gl_FragColor=vec4(c,1.);
          }
        `,
      {
        ...uniforms,
        ...u,
        tX: { value: this.co.texture },
        tB: { value: this.up[0].texture },
        tG: { value: this.gr.texture },
        tS: { value: this.st2.texture },
        tM: { value: this.mo.texture },
        tU: { value: this.bu.texture },
      },
    );
    // thin horizontal streaks from the brightest lights only
    this.mSt = mk(
      `
        uniform sampler2D tX;
        uniform vec2 px;
        uniform float k;
        void main(){
          vec3 s=vec3(0.);
          float w=0.;
          for(int i=-7;i<=7;i++){
            float g=exp(-abs(float(i))*.3);
            vec3 c=texture(tX,vUv+vec2(float(i)*px.x,0.)).rgb;
            if(k>.0) c=max(c-k,vec3(0.));
            s+=c*g;
            w+=g;
          }
          gl_FragColor=vec4(s/w,1.);
        }
      `,
      { tX: { value: null }, px: { value: new THREE.Vector2() }, k: { value: 0 } },
    );
    this.scale = 1;
    this.god = true;
    this.mirror = new Mirror();
    this.surroundings = new Surroundings();
  }
  setSize(w, h) {
    if (this.W !== w || this.H !== h) {
      this.hi.forEach(t => t.setSize(w, h));
      this.kept = 0;
    }

    this.W = w;
    this.H = h;
    this.resize();
  }
  resize() {
    const w = Math.max(64, (this.W * this.scale) | 0);
    const h = Math.max(64, (this.H * this.scale) | 0);

    uniforms.uFine.value = clamp((w / this.W) * 0.85, 0.4, 1);
    if (this.w === w && this.h === h) return;
    this.w = w;
    this.h = h;
    this.sc.setSize(w, h);
    this.co.setSize(w, h);
    this.mo.setSize(w, h);
    this.bu.setSize(this.W >> 1, this.H >> 1);
    this.small.setSize(w >> 3, h >> 3);
    this.vo.setSize((w / 3) | 0, (h / 3) | 0); // soft light: smoothed to half size, then by the upscaler
    this.vo2.setSize(w >> 1, h >> 1);
    this.st.setSize(w >> 2, h >> 2);
    this.st2.setSize(w >> 2, h >> 2);
    this.mirror.setSize(w, h);
    this.ao.setSize(w >> 1, h >> 1);
    this.ao2.setSize(w >> 1, h >> 1);
    this.gr.setSize(w >> 2, h >> 2);
    this.bl.forEach((t, i) => t.setSize(Math.max(2, w >> (i + 1)), Math.max(2, h >> (i + 1))));
    this.up.forEach((t, i) => t.setSize(Math.max(2, w >> (i + 1)), Math.max(2, h >> (i + 1))));
  }
  /** Rain and snow go on after the smoothing, which would wipe out anything this thin and quick. */
  drawFront(o, camera, target, width, height) {
    if (!o.front) return;
    const { r } = this;
    uniforms.tDepth.value = this.u.tD.value;
    uniforms.uFront.value.set(width, height, o.exposure);
    const { autoClear } = r;
    r.autoClear = false;
    r.setRenderTarget(target);
    r.render(o.front, camera);
    r.autoClear = autoClear;
  }

  /** Bloom, streaks and sun shafts. All of it is a blur, so every other frame the last one does. */
  drawGlow(o) {
    const { r, u, x: X } = this;
    this.glowing = true;
    let src = this.co;
    this.bl.forEach((t, i) => {
      X.tX.value = src.texture;
      X.px.value.set(1 / src.width, 1 / src.height);
      X.k.value = i ? 0 : 1;
      drawPass(r, this.mDn, t);
      src = t;
    });
    for (let i = 4; i >= 0; i--) {
      X.tX.value = src.texture;
      X.tY.value = this.bl[i].texture;
      X.px.value.set(1 / src.width, 1 / src.height);
      drawPass(r, this.mUp, this.up[i]);
      src = this.up[i];
    }

    {
      const s = this.mSt.uniforms;
      s.tX.value = this.bl[1].texture;
      s.px.value.set(2.2 / this.st.width, 0);
      s.k.value = 2.4 / Math.max(0.05, o.exposure);
      drawPass(r, this.mSt, this.st);
      s.tX.value = this.st.texture;
      s.px.value.set(6 / this.st.width, 0);
      s.k.value = 0;
      drawPass(r, this.mSt, this.st2);
    }

    this.mGr.uniforms.uSc.value.z *= 0.4;
    if (this.god) drawPass(r, this.mGr, this.gr);
    u.uSc.value.z /= 0.4;
  }

  /**
   * Draws once, while loading, everything that only shows up later: speed blur, light in the air, rain and
   * snow. The graphics card prepares a shader on its first use, which would otherwise freeze a frame mid-drive.
   */
  async warmUp(front, camera) {
    const { r } = this;
    for (const [material, target] of [
      [this.mVo, this.vo],
      [this.mVb, this.vo2],
      [this.mBu, this.bu],
      [this.mGr, this.gr],
    ]) {
      drawPass(r, material, target);
    }
    r.setRenderTarget(null);
    await r.compileAsync(front, camera);
    const hidden = [];
    front.traverse(object => {
      if (!object.visible) hidden.push(object);
      object.visible = true;
    });
    this.drawFront({ front, exposure: 1 }, camera, null, this.W, this.H);
    for (const object of hidden) object.visible = false;
  }

  render(scene, cam, o) {
    const r = this.r;
    const u = this.u;
    const vp = this.vp;
    const taa = this.taa && !o.acc;

    uniforms.uRef.value = o.mirror ? 1 : 0;
    this.fr = (this.fr || 0) + 1;
    const turn = this.fr % TURN.of;
    if (o.mirror && (o.acc ? !o.acc[0] : turn === TURN.mirror || !this.has || !this.mOn)) {
      this.mirror.render(r, scene, cam, o.mirror);
    }

    if (!o.acc && turn === TURN.surroundings) this.surroundings.update(r, scene, o.around);
    this.mOn = !!o.mirror;
    u.uAir.value = this.vol ? o.air : 0;
    if (taa) {
      const i = (this.fr % 16) + 1;
      const hal = (k, b) => {
        let f = 1;
        let q = 0;
        while (k > 0) {
          f /= b;
          q += f * (k % b);
          k = (k / b) | 0;
        }

        return q - 0.5;
      };

      const jx = hal(i, 2);
      const jy = hal(i, 3);
      const e = cam.projectionMatrix.elements;

      u.uJit.value.set(jx, jy);
      e[8] -= (2 * jx) / this.w;
      e[9] -= (2 * jy) / this.h;
      cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    } else u.uJit.value.set(0, 0);
    uniforms.tFrame.value = this.small.texture;
    uniforms.uFrame.value =
      this.has && !o.dof && !o.acc && !o.showroom ? cam.projectionMatrix.elements[5] : 0;
    r.setRenderTarget(this.sc);
    r.render(scene, cam);
    uniforms.uFrame.value = 0;
    vp.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    u.iVP.value.copy(vp).invert();
    if (taa) {
      const e = cam.projectionMatrix.elements;
      e[8] += (2 * u.uJit.value.x) / this.w;
      e[9] += (2 * u.uJit.value.y) / this.h;
      cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
      vp.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
      u.iVP.value.copy(vp).invert();
    }

    if (!this.has) {
      u.pVP.value.copy(vp);
      u.pCar.value.copy(o.car);
    }

    u.uKeep.value = this.has && this.kept ? 1 : 0;
    this.has = 1;
    u.P.value.copy(cam.projectionMatrix);
    u.uCp.value.copy(cam.position);
    u.iCar.value.copy(o.car).invert();
    u.uExp.value = o.exposure;
    if (o.streak) u.uGo.value.copy(o.streak);
    else u.uGo.value.set(0, 0, 0);
    u.uSpd.value = o.speed;
    u.uNos.value = o.nitro || 0;
    u.uStreak.value = o.streaks ?? 1;
    u.uLens.value = o.dof ? 0 : o.lens || 0;
    u.uSharp.value = lerp(0.42, 0.2, clamp((this.scale - 0.5) / 0.4));
    u.uFog.value = o.fog;
    u.uHF.value = o.hf;
    u.uDof.value = o.dof || 0;
    u.uFl.value = o.flash || 0;
    u.uRew.value = o.rew || 0;
    const s = new THREE.Vector3()
      .copy(uniforms.uSun.value)
      .multiplyScalar(1000)
      .add(cam.position)
      .project(cam);

    const f = cam.getWorldDirection(new THREE.Vector3()).dot(uniforms.uSun.value);

    u.uSc.value.set(
      s.x * 0.5 + 0.5,
      s.y * 0.5 + 0.5,
      Math.max(0, f) *
        (1 - uniforms.uNight.value) *
        (o.over ? 0.15 : 1) *
        Math.min(1, Math.max(0, f - 0.3) * 3),
    );
    if (u.uAO.value) {
      u.uRes.value.set(this.ao.width, this.ao.height);
      drawPass(r, this.mAO, this.ao);
      drawPass(r, this.mAB, this.ao2);
    }

    if (u.uAir.value > 0.01) {
      u.uRes.value.set(this.vo.width, this.vo.height);
      drawPass(r, this.mVo, this.vo);
      u.uRes.value.set(this.vo2.width, this.vo2.height);
      drawPass(r, this.mVb, this.vo2);
    }

    u.uRes.value.set(this.w, this.h);
    drawPass(r, this.mCo, this.co);
    drawPass(r, this.mMo, this.mo);
    let res = this.co;
    if (taa) {
      const A = this.hi[this.hk];
      const B = this.hi[(this.hk ^= 1)];

      this.mTa.uniforms.tH.value = A.texture;
      u.uOut.value.set(this.W, this.H);
      drawPass(r, this.mTa, B);
      res = B;
      this.kept = 1;
    } else this.kept = 0;
    this.mF.uniforms.tX.value = res.texture;
    if (!o.dof && (u.uGo.value.lengthSq() > 1e-6 || o.nitro > 0.01)) {
      this.mBu.uniforms.tX.value = res.texture;
      drawPass(r, this.mBu, this.bu);
    }
    const X = this.x;
    if (!o.showroom) {
      X.tX.value = this.co.texture;
      X.px.value.set(1 / this.w, 1 / this.h);
      X.k.value = 0;
      drawPass(r, this.mDn, this.small);
    }
    if (turn % 2 === 0 || o.acc || !this.glowing) this.drawGlow(o);
    if (o.acc) {
      const [i, n] = o.acc;
      const S = this.w;
      const T = this.h;

      if (!this.fb || this.fb.width !== S || this.fb.height !== T) {
        for (const k of ['fb', 'ac']) {
          this[k]?.dispose();
          this[k] = new THREE.WebGLRenderTarget(S, T, { type: THREE.HalfFloatType, depthBuffer: false });
        }

        this.mAc ||= new THREE.ShaderMaterial({
          vertexShader: FULLSCREEN_VERTEX,
          fragmentShader: `
              varying vec2 vUv;
              uniform sampler2D tX;
              uniform float k;
              void main(){
                vec3 c=max(texture2D(tX,vUv).rgb,0.);
                gl_FragColor=vec4(k>0.?pow(c,vec3(2.2))*k:pow(c,vec3(1./2.2)),1.);
              }
            `,
          uniforms: { tX: { value: null }, k: { value: 1 } },
          depthTest: false,
          depthWrite: false,
          blending: THREE.CustomBlending,
          blendSrc: THREE.OneFactor,
          blendDst: THREE.OneFactor,
        });
        this.mAo ||= Object.assign(this.mAc.clone(), { blending: THREE.NoBlending });
      }

      drawPass(r, this.mF, this.fb);
      this.drawFront(o, cam, this.fb, this.w, this.h);
      const a = r.autoClear;
      r.setRenderTarget(this.ac);
      if (!i) {
        r.setClearColor(0, 0);
        r.clear(true, false, false);
      }

      r.autoClear = false;
      this.mAc.uniforms.tX.value = this.fb.texture;
      this.mAc.uniforms.k.value = 1 / n;
      drawPass(r, this.mAc, this.ac);
      r.autoClear = a;
      if (i === n - 1) {
        this.mAo.uniforms.tX.value = this.ac.texture;
        this.mAo.uniforms.k.value = -1;
        drawPass(r, this.mAo, null);
      }
    } else {
      if (taa) u.uRes.value.set(this.W, this.H);
      drawPass(r, this.mF, null);
      const [width, height] = [r.domElement.width, r.domElement.height];
      this.drawFront(o, cam, null, width, height);
    }

    u.pVP.value.copy(vp);
    u.pCar.value.copy(o.car);
  }
}
