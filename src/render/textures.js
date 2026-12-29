/**
 * Ground textures painted on the GPU at start-up. Nothing is downloaded.
 */
import * as THREE from 'three';
import { FULLSCREEN_VERTEX, drawPass } from './fullscreen.js';
import { uniforms } from './uniforms.js';
import { GRID } from '../world/constants.js';
import { biomeMap, height, normalMap } from '../world/heightfield.js';
import { setPuddleNoise } from '../world/puddles.js';

// grass, earth, rock, sand, snow, red rock, asphalt, gravel, water, dried mud
const GROUNDS = 10;

const GROUND_FRAGMENT = /* glsl */ `
  varying vec2 vUv;
  uniform int L;
  uniform int M;
  float h1(vec2 p){
    vec3 a=fract(vec3(p.xyx)*.1031);
    a+=dot(a,a.yzx+33.33);
    return fract((a.x+a.y)*a.z);
  }
  vec2 h2(vec2 p){
    vec3 a=fract(vec3(p.xyx)*vec3(.1031,.103,.0973));
    a+=dot(a,a.yzx+33.33);
    return fract((a.xx+a.yz)*a.zy);
  }
  float pn(vec2 p,vec2 P){
    vec2 i=floor(p),f=p-i;
    f=f*f*f*(f*(f*6.-15.)+10.);
  #define H(o) h1(mod(i+o,P)+7.)
    return mix(mix(H(vec2(0)),H(vec2(1,0)),f.x),mix(H(vec2(0,1)),H(vec2(1)),f.x),f.y);
  }
  float fb(vec2 u,float P,int o){
    float s=0.,a=.5;
    for(int i=0;i<o;i++){
      s+=a*pn(u*P+float(i)*3.,vec2(P));
      a*=.5;
      P*=2.;
    }
    return s/(1.-a*2.);
  }
  vec3 vo(vec2 u,float P){
    vec2 p=u*P,i=floor(p),f=p-i;
    float a=9.,b=9.,id=0.;
    for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
      vec2 g=vec2(x,y),c=mod(i+g,P);
      vec2 o=h2(c+3.);
      float d=length(g+o-f);
      if(d<a){
        b=a;
        a=d;
        id=h1(c+9.);
      } else if(d<b)b=d;
    }
    return vec3(a,b-a,id);
  }
  float hgt(int l,vec2 u){
    if(l==0){
      float s=0.;
      for(int i=0;i<5;i++){
        float fi=float(i);
        vec2 q=vec2(u.x*float(1+i-2*(i%2)*i)+u.y,u.y-u.x*float(i%3));
        s=max(s,pn(q*vec2(170.,14.)+fi*9.,vec2(170.,14.))*(.7+.3*fb(u+fi*.17,8.,2)));
      }
      return s*.75+fb(u,6.,4)*.3;
    }
    if(l==1){
      vec3 v=vo(u+fb(u,8.,3)*.03,34.),w=vo(u+.4,88.);
      float st=smoothstep(.42,.05,v.x)*step(.8,v.z), s2=smoothstep(.45,.05,w.x)*step(.6,w.z);
      return fb(u,6.,8)*.72+st*.22+s2*.13;
    }
    if(l==2){
      vec2 w=u+vec2(fb(u,3.,5),fb(u+.4,3.,5))*.16;
      float s=0.,a=.5,g=1.;
      float P=4.;
      for(int i=0;i<6;i++){
        float n=1.-abs(pn(w*P+float(i)*5.,vec2(P))*2.-1.);
        n*=n;
        s+=a*n*g;
        g=clamp(n*1.7,0.,1.);
        a*=.55;
        P*=2.;
      }
      float st=pn(vec2(w.x*3.+w.y*2.,w.y*24.+w.x*3.),vec2(3.,24.));
      return clamp(s*.72+st*.2+fb(u,64.,2)*.1,0.,1.);
    }
    if(l==3){
      float w=fb(u,4.,4);
      return .5+.24*sin((u.y*22.+w*5.)*6.2831)*(.35+.65*fb(u+.3,3.,2))+fb(u,90.,3)*.24-.1;
    }
    if(l==4){
      return fb(u,5.,5)*.6+fb(u,100.,2)*.16;
    }
    if(l==5){
      vec2 w=u+vec2(fb(u+.7,3.,4)*.05,fb(u,3.,5)*.1);
      float b1=pn(vec2(w.x*2.,w.y*14.),vec2(2.,14.)),b2=pn(vec2(w.x*5.,w.y*46.),vec2(5.,46.));
      float led=smoothstep(.35,.62,b1)*.38+b2*.2;
      float vr=1.-abs(pn(vec2(w.x*18.,w.y*4.),vec2(18.,4.))*2.-1.);
      return clamp(led+vr*vr*.12+fb(w,18.,5)*.38,0.,1.);
    }
    if(l==6){
      vec3 v=vo(u,150.),w=vo(u+.3,70.);
      float c=smoothstep(.0,.012,abs(fb(u,4.,6)-.5));
      return (1.-v.x)*.28+(1.-w.x)*.2*step(.5,w.z)+.3*fb(u,12.,3)+c*.14;
    }
    if(l==7){
      vec3 a=vo(u,64.),b=vo(u+.37,30.),c=vo(u+.61,140.);
      float s=(1.-c.x)*.26+fb(u,9.,5)*.34;
      s=max(s,(1.-a.x*1.25)*.62*step(.25,a.z));
      if(b.z>.72) s=max(s,(1.-b.x*1.7)*.85);
      return s;
    }
    if(l==9){
      // dried mud: plates that curl up a little at the edges, with finer cracks across them
      vec2 w=u+(vec2(fb(u,8.,3),fb(u+.5,8.,3))-.5)*.05;
      vec3 v=vo(w,13.),f=vo(w+.21,37.);
      float gap=smoothstep(.0,.1,v.y),fine=mix(1.,smoothstep(.0,.09,f.y),.35*step(.4,v.z));
      return gap*fine*(.62+.16*v.z+.14*smoothstep(.35,.1,v.y))+fb(u,48.,3)*.16;
    }
    float s=0.;
    for(int i=0;i<3;i++){
      float P=float(5+i*6);
      float n=1.-abs(pn(u*P+fb(u+.1*float(i),P,3)*.9,vec2(P))*2.-1.);
      s+=n*n/(1.+float(i));
    }
    return s*.45;
  }
  vec3 col(int l,vec2 u,float h){
    float a=fb(u+.2,9.,5),b=fb(u+.6,40.,3);
    if(l==0) return vec3(.55,.62,.5)*(.28+1.05*h)*mix(vec3(1.),vec3(1.25,1.,.62),smoothstep(.45,.7,a));
    if(l==1){
      vec3 v=vo(u+fb(u,8.,3)*.03,34.);
      float st=smoothstep(.42,.05,v.x)*step(.8,v.z);
      return mix(mix(vec3(.13,.09,.055),vec3(.3,.215,.14),a*.55+h*.6),vec3(.27,.24,.21)*(.6+v.z*.4),st*.8);
    }
    if(l==2) return mix(vec3(.1,.098,.095),vec3(.4,.38,.355),pow(h,.8))*mix(vec3(1.),vec3(.86,.9,.68),smoothstep(.5,.72,a)*.5)*mix(vec3(1.),vec3(1.12,1.,.84),smoothstep(.45,.7,b));
    if(l==3) return mix(vec3(.5,.35,.2),vec3(.78,.61,.4),h*.7+b*.3);
    if(l==4) return mix(vec3(.74,.81,.9),vec3(.95,.97,1.),h);
    if(l==5) return mix(vec3(.24,.095,.05),vec3(.62,.32,.18),h*.85+a*.2)*mix(vec3(1.),vec3(1.12,1.06,.95),smoothstep(.5,.75,b));
    if(l==6) return vec3(.052,.053,.056)*(.55+1.2*h)+smoothstep(.62,.9,h)*.035+(a-.5)*.018;
    if(l==7){
      vec3 v=vo(u,64.);
      return mix(vec3(.13,.1,.075),vec3(.33,.28,.225),h)*(.8+.4*v.z);
    }
    if(l==9) return mix(vec3(.13,.075,.045),vec3(.6,.43,.285),smoothstep(.1,.75,h))*(.82+.4*a);
    return vec3(h);
  }
  void main(){
    float e=1./1024.;
    vec2 u=vUv;
    if(M==2){
      gl_FragColor=vec4(fb(u,4.,7)*1.3-.15,fb(u+.31,8.,6)*1.3-.15,fb(u+.67,32.,4),h1(floor(u*512.)));
      return;
    }
    float h=hgt(L,u);
    if(M==0){
      gl_FragColor=vec4(sqrt(clamp(col(L,u,h),0.,1.)),clamp(h,0.,1.));
      return;
    }
    float k=L==0?5.:L==2?11.:L==5?10.:L==3?5.:L==4?4.:L==6?3.2:L==7?7.:L==8?9.:L==9?6.:8.;
    vec2 g=vec2(hgt(L,u-vec2(e,0.))-hgt(L,u+vec2(e,0.)),hgt(L,u-vec2(0.,e))-hgt(L,u+vec2(0.,e)))*k;
    vec3 n=normalize(vec3(g,1.));
    float r=L==4?.55+.3*h:L==6?.93-.2*h:L==8?.1:L==2||L==5?.88-.14*h:.95-.1*h;
    gl_FragColor=vec4(n.xy*.5+.5,r,clamp(.35+h*1.1,0.,1.));
  }
`;

export function makeTextures(r) {
  const T = (a, f, t, lin) => {
    const x = new THREE.DataTexture(a, GRID, GRID, f, t);
    x.magFilter = x.minFilter = lin ? THREE.LinearFilter : THREE.NearestFilter;
    x.needsUpdate = true;
    return x;
  };

  uniforms.tHeight.value = T(height, THREE.RedFormat, THREE.FloatType);
  uniforms.tMap.value = T(biomeMap, THREE.RGBAFormat, THREE.UnsignedByteType, 1);
  uniforms.tNorm.value = T(normalMap, THREE.RGBAFormat, THREE.UnsignedByteType, 1);
  const m = new THREE.ShaderMaterial({
    vertexShader: FULLSCREEN_VERTEX,
    fragmentShader: GROUND_FRAGMENT,
    uniforms: { L: { value: 0 }, M: { value: 0 } },
    depthTest: false,
    depthWrite: false,
  });

  const o = {
    depthBuffer: false,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
    magFilter: THREE.LinearFilter,
    wrapS: THREE.RepeatWrapping,
    wrapT: THREE.RepeatWrapping,
    anisotropy: Math.min(4, r.capabilities.getMaxAnisotropy()),
  };

  for (const [k, mode] of [
    ['tAlb', 0],
    ['tNrm', 1],
  ]) {
    const rt = new THREE.WebGLArrayRenderTarget(1024, 1024, GROUNDS, o);
    m.uniforms.M.value = mode;
    for (let l = 0; l < GROUNDS; l++) {
      rt.texture.generateMipmaps = l === GROUNDS - 1;
      m.uniforms.L.value = l;
      drawPass(r, m, rt, l);
    }

    uniforms[k].value = rt.texture;
  }

  const nr = new THREE.WebGLRenderTarget(512, 512, { ...o, anisotropy: 1 });

  m.uniforms.M.value = 2;
  drawPass(r, m, nr);
  uniforms.tNoise.value = nr.texture;
  const pixels = new Uint8Array(512 * 512 * 4);
  r.readRenderTargetPixels(nr, 0, 0, 512, 512, pixels);
  setPuddleNoise(pixels, 512);
  r.setRenderTarget(null);
}
