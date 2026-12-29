/**
 * Uniforms shared by every shader, and the GLSL library they rely on.
 */
import * as THREE from 'three';
import { LIGHT_GRID } from './lights.js';
import { GRID, SIZE, TRACK_AREA } from '../world/constants.js';

export const uniforms = {
  uTime: { value: 0 },
  uSun: { value: new THREE.Vector3(0, 1, 0) },
  uSunCol: { value: new THREE.Color() },
  uWet: { value: 0 },
  uCloud: { value: 0.4 },
  uNight: { value: 0 },
  uCar: { value: new THREE.Vector3() },
  uCarV: { value: new THREE.Vector3() },
  uCarBox: { value: new THREE.Vector4(0, 1, 1, 2.2) }, // which way the player's car faces, its half width and length
  tHeight: { value: null },
  tMap: { value: null },
  tNorm: { value: null },
  tVis: { value: null },
  tNoise: { value: null },
  tAlb: { value: null },
  tNrm: { value: null },
  tSky: { value: null },
  tLI: { value: null },
  tLD: { value: null },
  tLC: { value: null },
  uCL: {
    value: Array.from({ length: 16 }, () => new THREE.Vector4()),
  },
  uCars: { value: 0 }, // how many entries of uCL are lit cars
  tRef: { value: null },
  uRef: { value: 0 },
  tFrame: { value: null }, // a small copy of the last frame, in scene light, for reflections in paint
  uFrame: { value: 0 }, // 1 / tan(half the camera's height angle), or 0 when there is no frame to use
  // pictures of the player's surroundings for paint to mirror; see surroundings.js
  tAroundNew: { value: null },
  tAroundOld: { value: null },
  uAroundNew: { value: new THREE.Vector3() }, // where each was taken from
  uAroundOld: { value: new THREE.Vector3() },
  uAroundFade: { value: 1 },
  uAround: { value: 0 }, // 1 once there is a picture
  uMist: { value: 0 }, // how thick the fog is
  uScr: { value: new THREE.Vector2(1, 1) },
  uLamp: { value: 0 },
  uMVP: { value: new THREE.Matrix4() },
  uMir: { value: 0 },
  uFine: { value: 1 }, // drawn size over shown size: surfaces keep the detail the upscaler can bring back
  uRain: { value: 0 },
  tDepth: { value: null }, // depth of the finished frame, for things drawn over it
  uFront: { value: new THREE.Vector3(1, 1, 1) }, // width and height of that frame, and the exposure
  tTrack: { value: null },
  uTrack: { value: new THREE.Vector2(1e6, 1e6) },
};

const chunk = THREE.ShaderChunk;

chunk.lights_fragment_begin = chunk.lights_fragment_begin.replace(
  'getSunLightInfo( sunLight, directLight );',
  'getSunLightInfo( sunLight, directLight );\n#ifdef EXTRA_SUN\nif ( sunIsOut ) directLight.color *= EXTRA_SUN;\n#endif\n',
);

// under a storm or in the dead of night there is no sun: skip its shadows and its shading altogether
chunk.lights_fragment_begin = chunk.lights_fragment_begin.replace(
  /sunLight = sunLights\[ i \];([\s\S]*?)(RE_Direct\([^;]*;)/,
  `sunLight = sunLights[ i ];
    bool sunIsOut = sunLight.color.r + sunLight.color.g + sunLight.color.b > 0.;$1if ( sunIsOut ) $2`,
);

// surfaces that face away from the sun are unlit whatever the shadow map says, so do not ask it
chunk.lights_fragment_begin = chunk.lights_fragment_begin.replace(
  /\( directLight\.visible && receiveShadow \) \? getSunShadow/,
  '( sunIsOut && receiveShadow && dot( geometryNormal, directLight.direction ) > 0. ) ? getSunShadow',
);

/*
 * Softer-for-less sun shadows: three filtered taps on a disc that turns every frame, which the
 * temporal upscaler then averages, in place of five fixed ones with a sine and cosine each.
 */
chunk.shadowmap_pars_fragment = chunk.shadowmap_pars_fragment.replace(
  /float phi = interleavedGradientNoise[\s\S]*?\) \* 0\.2;/,
  `
    #ifdef EXTRA_SUN
      float turn = interleavedGradientNoise( gl_FragCoord.xy + fract( uTime * 7.3 ) * 61. ) * PI2;
    #else
      float turn = interleavedGradientNoise( gl_FragCoord.xy ) * PI2;
    #endif
    vec2 a = vec2( cos( turn ), sin( turn ) ) * radius;
    vec2 b = vec2( - a.y, a.x );
    shadow = (
      texture( shadowMap, vec3( shadowCoord.xy + a * .85, shadowCoord.z ) ) +
      texture( shadowMap, vec3( shadowCoord.xy - a * .33 + b * .55, shadowCoord.z ) ) +
      texture( shadowMap, vec3( shadowCoord.xy - a * .3 - b * .75, shadowCoord.z ) )
    ) * .33333;
  `,
);

export const GLSL_COMMON = /* glsl */ `
  #define SIZE ${SIZE.toFixed(1)}
  uniform float uTime, uWet, uCloud, uNight;
  uniform vec3 uSun, uSunCol, uCar, uCarV;
  uniform vec4 uCarBox;
  uniform highp sampler2D tHeight;
  uniform sampler2D tMap, tNorm, tVis, tNoise, tSky;
  uniform highp sampler2DArray tAlb, tNrm;
  vec2 wuv(vec2 p){
    return (p/SIZE*${(GRID - 1).toFixed(1)}+.5)/${GRID.toFixed(1)}+.5*${((GRID - 1) / GRID).toFixed(8)};
  }
  float hAt(vec2 p){
    vec2 g=clamp((p/SIZE+.5)*${(GRID - 1).toFixed(1)},vec2(0.),vec2(${(GRID - 1.001).toFixed(3)}));
    ivec2 i=ivec2(g);
    vec2 f=g-vec2(i);
    float a=texelFetch(tHeight,i,0).r,b=texelFetch(tHeight,i+ivec2(1,0),0).r,c=texelFetch(tHeight,i+ivec2(0,1),0).r,d=texelFetch(tHeight,i+1,0).r;
    return f.x+f.y<1. ? a+(b-a)*f.x+(c-a)*f.y : d+(c-d)*(1.-f.x)+(b-d)*(1.-f.y);
  }
  vec3 nAt(vec2 p){
    vec2 n=texture(tNorm,wuv(p)).xy*2.-1.;
    return vec3(n.x,sqrt(max(.02,1.-dot(n,n))),n.y);
  }
  float sunVis(vec3 p){
    float v=texture(tVis,p.xz/SIZE+.5).r;
    vec2 q=p.xz-uSun.xz/max(uSun.y,.2)*(900.-p.y);
    float c=texture(tNoise,q/5200.+uTime*.0012).r+.35*(texture(tNoise,q/1300.+uTime*.0016).g-.5);
    return v*mix(1.,.3,smoothstep(.78-uCloud*.55,.98-uCloud*.5,c));
  }
  /** Warm light that sunny walls throw back into the shade of a city street. Multiplies indirect light. */
  vec3 streetBounce(vec3 p){
    float town=smoothstep(330.,270.,max(abs(p.x),abs(p.z)))*smoothstep(48.,24.,p.y);
    return mix(vec3(1.),vec3(1.5,1.22,.95),town*(1.-uNight)*min(uSunCol.r*.35,1.));
  }
  vec3 skyLUT(vec3 d){
    float u=atan(d.z,d.x)*.15915494+.5, v=.5+.5*sign(d.y)*sqrt(abs(d.y));
    return textureLod(tSky,vec2(u,clamp(v,.004,.996)),0.).rgb;
  }
  float paveM(vec2 p){
    vec2 e=abs(p);
    return step(e.x,291.)*step(e.y,251.);
  }
  float grassW(vec2 p, vec4 m, vec3 n, float h){
    float s=1.-n.y;
    float w=(1.-smoothstep(.3,.75,m.r))*(1.-smoothstep(.12,.45,m.g))*(1.-smoothstep(.2,.36,s))*smoothstep(2.2,5.,h)*smoothstep(.028,.075,m.a);
    return w*(1.-paveM(p));
  }
  vec3 grassTint(vec2 p, vec4 m){
    float a=texture(tNoise,p/900.).r,b=texture(tNoise,p/170.).g;
    vec3 c=mix(vec3(.05,.1,.02),vec3(.1,.122,.034),smoothstep(.35,.7,a*.65+b*.35));
    c=mix(c,vec3(.045,.135,.022),m.b*.75);
    c=mix(c,vec3(.24,.2,.085),smoothstep(.08,.5,m.r));
    c=mix(c,vec3(.13,.115,.06),smoothstep(.05,.35,m.g));
    return c*(.78+.44*b);
  }
  uniform highp usampler2D tLI;
  uniform highp sampler2D tLD;
  uniform sampler2D tLC;
  uniform vec4 uCL[16];
  uniform float uLamp,uRef,uMir,uRain,uFine;
  uniform int uCars;
  uniform sampler2D tRef;
  uniform mat4 uMVP;
  // closest lights only: every 10 m cell of the island stores the 8 lights that matter most there
  struct Lt {
    vec3 l;
    vec3 c;
  };
  // the lights of a cell, strongest first, four to a texel; zero ends the list
  uvec4 cellLights(vec3 p,int part){
    ivec2 c=ivec2((p.xz/SIZE+.5)*%LG%.);
    if(c.x<0||c.y<0||c.x>=%LG%||c.y>=%LG%) return uvec4(0u);
    return texelFetch(tLI,ivec2(c.x*2+part,c.y),0);
  }
  // where a lamp is, and how far it reaches
  vec4 lampAt(uint id){
    return texelFetch(tLD,ivec2(int(id)%256,int(id)/256),0);
  }
  bool lampLight(uint id,vec4 a,vec3 p,out Lt o){
    ivec2 t=ivec2(int(id)%256,int(id)/256);
    vec3 L=a.xyz-p;
    float r2=dot(L,L);
    float w=1.-r2*r2/(a.w*a.w*a.w*a.w);
    if(w<=0.) return false;
    t.y*=2;
    vec4 b=texelFetch(tLC,t,0);
    L*=inversesqrt(r2+1e-4);
    float at=w*w/(r2+.7);
    if(b.w>1.5) at*=smoothstep(-.15,.5,-dot(L,texelFetch(tLC,t+ivec2(0,1),0).xyz));
    else if(b.w>.5) at*=.22+.78*smoothstep(.3,.72,L.y);
    o.l=L;
    o.c=b.rgb*at*uLamp;
    return true;
  }
  bool lightFrom(uint id,vec3 p,out Lt o){
    return lampLight(id,lampAt(id),p,o);
  }
  bool gridLight(vec3 p,int k,out Lt o){
    o.l=vec3(0.,1.,0.);
    o.c=vec3(0.);
    uint id=cellLights(p,k/4)[k%4];
    if(id==0u) return false;
    lightFrom(id,p,o);
    return true;
  }
  // a: where its front is, and whether it is lit. b: which way it points, and how hard it brakes
  bool carBeam(vec3 p,vec4 a,vec4 b,out Lt o){
    if(a.w<.01) return false;
    vec3 L=a.xyz-p;
    float r2=dot(L,L);
    if(r2>14400.) return false;
    float z=-dot(L,b.xyz);
    if(z>1.6){
      float r=sqrt(r2);
      L/=r;
      float cs=(z)/r;
      if(cs<.6) return false; // outside the beam
      float bm=smoothstep(.86,.985,cs);
      bm=bm*bm+.09*smoothstep(.6,.95,cs);
      bm*=smoothstep(.09,-.03,-L.y-.0);
      o.l=L;
      o.c=vec3(1.,.93,.8)*a.w*bm*330./(r2*.3+95.)*smoothstep(14400.,4900.,r2)*smoothstep(1.6,3.2,z);
      return bm>.001;
    }
    vec3 q=L-b.xyz*4.3;
    r2=dot(q,q);
    if(r2>90.) return false;
    o.l=q*inversesqrt(r2+1e-4);
    o.c=vec3(1.,.05,.03)*(.09+.5*b.w)*mix(.3,1.,uLamp)*a.w/(r2+.8)*smoothstep(90.,20.,r2)*smoothstep(.0,-.6,-dot(o.l,b.xyz)-.2);
    return true;
  }
  bool carLight(vec3 p,int k,out Lt o){
    return carBeam(p,uCL[k*2],uCL[k*2+1],o);
  }
  // which of the four cars closest by can throw any light on p, all worked out in one go
  bvec4 carsLighting(vec3 p){
    vec4 x=vec4(uCL[0].x,uCL[2].x,uCL[4].x,uCL[6].x)-p.x;
    vec4 y=vec4(uCL[0].y,uCL[2].y,uCL[4].y,uCL[6].y)-p.y;
    vec4 z=vec4(uCL[0].z,uCL[2].z,uCL[4].z,uCL[6].z)-p.z;
    vec4 r2=x*x+y*y+z*z;
    vec4 ahead=-(x*vec4(uCL[1].x,uCL[3].x,uCL[5].x,uCL[7].x)+y*vec4(uCL[1].y,uCL[3].y,uCL[5].y,uCL[7].y)+z*vec4(uCL[1].z,uCL[3].z,uCL[5].z,uCL[7].z));
    vec4 r=sqrt(r2);
    // inside the beam and under its upper edge, or right behind the tail lights
    vec4 beam=step(1.6,ahead)*step(r*.6,ahead)*step(r2,vec4(14400.))*step(-r*.09,y);
    vec4 tail=step(ahead,vec4(1.6))*step(r2,vec4(192.));
    return greaterThan(beam+tail,vec4(0.));
  }
  // how much of a headlight gets past the player's car, which throws a long shadow down the road
  float pastPlayer(vec3 p,vec3 lamp){
    vec2 f=uCarBox.xy,a=lamp.xz-uCar.xz,b=p.xz-uCar.xz;
    a=vec2(a.x*f.y-a.y*f.x,dot(a,f));
    b=vec2(b.x*f.y-b.y*f.x,dot(b,f));
    vec2 box=uCarBox.zw;
    if(all(lessThan(abs(a),box+.1))) return 1.; // its own lamps
    vec2 d=b-a;
    d+=step(abs(d),vec2(1e-4))*1e-4;
    vec2 t1=(-box-a)/d,t2=(box-a)/d,lo=min(t1,t2),hi=max(t1,t2);
    float from=max(max(lo.x,lo.y),0.),until=min(min(hi.x,hi.y),1.);
    float through=(until-from)*length(d); // metres of car in the way
    if(through<=0.||mix(lamp.y,p.y,from)>uCar.y+.7) return 1.;
    return 1.-.9*smoothstep(0.,.9,through);
  }
  // highlight of one light; a2 and nv are the same for every light, so they are worked out once
  float glint(vec3 n,vec3 v,vec3 l,float nl,float a2,float nv){
    vec3 h=v+l;
    float hh=dot(h,h),nh=max(dot(n,h),0.);
    float k=nh*nh/hh*(a2-1.)+1.;
    float f=1.-sqrt(hh)*.5,f2=f*f; // half vector length gives the angle for free
    return a2/(12.57*k*k*mix(nv*nl,1.,.45+.5*sqrt(a2)))*(.04+.96*f2*f2*f)*nl;
  }
  // Everything a lamp needs to know about the surface it lights. n2 and nv2 are the clear coat's, which
  // has highlights of its own. a2 and nv are the same for every lamp, so they are worked out once.
  struct Lit {
    vec3 p,n,v,n2;
    float a2,nv,nv2;
    vec3 D,S,S2; // light collected so far: scattered, mirrored, and mirrored by the coat
  };
  #define COAT_A2 6.561e-5
  void addLamp(inout Lit s,uint id){
    vec4 lamp=lampAt(id);
    vec3 to=lamp.xyz-s.p;
  #ifdef USE_CLEARCOAT
    if(max(dot(s.n,to),dot(s.n2,to))<=0.) return;
  #else
    if(dot(s.n,to)<=0.) return; // behind the surface
  #endif
    Lt o;
    if(!lampLight(id,lamp,s.p,o)) return;
    float nl=dot(s.n,o.l);
    if(nl>0.){
      s.D+=o.c*nl;
      s.S+=o.c*glint(s.n,s.v,o.l,nl,s.a2,s.nv);
    }
  #ifdef USE_CLEARCOAT
    nl=dot(s.n2,o.l);
    if(nl>0.) s.S2+=o.c*glint(s.n2,s.v,o.l,nl,COAT_A2,s.nv2);
  #endif
  }
  void addCar(inout Lit s,vec4 a,vec4 b){
    Lt o;
    if(!carBeam(s.p,a,b,o)) return;
    float nl=dot(s.n,o.l),nl2=nl;
  #ifdef USE_CLEARCOAT
    nl2=dot(s.n2,o.l);
  #endif
  #ifdef BODYWORK
    if(max(nl,nl2)<=0.) return;
    // low lamps, set wide apart: a soft light on the panels they face, and a faint glint for each lamp
    if(nl>0.) s.D+=o.c*nl*nl*.5;
    vec3 apart=normalize(vec3(b.z,0.,-b.x)+1e-4)*.62,to=a.xyz-s.p;
    for(int side=-1;side<=1;side+=2){
      vec3 l=normalize(to+apart*float(side));
      if(nl>0.) s.S+=min(o.c*glint(s.n,s.v,l,max(dot(s.n,l),0.),max(s.a2,.0006),s.nv)*.05,vec3(.5));
    #ifdef USE_CLEARCOAT
      if(nl2>0.) s.S2+=min(o.c*glint(s.n2,s.v,l,max(dot(s.n2,l),0.),.0006,s.nv2)*.05,vec3(.5));
    #endif
    }
  #else
    if(o.c.r*max(nl,nl2)<.002) return; // too faint to see
    o.c*=pastPlayer(s.p,a.xyz);
    if(o.c.r*nl>0.){
      s.D+=o.c*sqrt(nl)*(1.+4.5*smoothstep(.6,.95,s.n.y));
      s.S+=o.c*glint(s.n,s.v,o.l,nl,s.a2,s.nv);
    }
  #ifdef USE_CLEARCOAT
    if(nl2>0.) s.S2+=o.c*glint(s.n2,s.v,o.l,nl2,COAT_A2,s.nv2);
  #endif
  #endif
  }
  // Each lamp is named outright. Looking them up in a loop makes some graphics chips copy the whole
  // list for every pixel.
  Lit cityLit(vec3 p,vec3 n,vec3 v,float r,vec3 n2){
    float a2=max(r*r,.004);
    Lit s=Lit(p,n,v,n2,a2*a2,max(dot(n,v),.03),max(dot(n2,v),.03),vec3(0.),vec3(0.),vec3(0.));
    float away=distance(p,cameraPosition);
    if(uLamp>.01){
      // the closest lamps only, and fewer of them on surfaces far from the camera
      uvec4 ids=cellLights(p,0);
      bool few=uMir>.5||away>55.;
      if(ids.x!=0u) addLamp(s,ids.x);
      if(ids.y!=0u) addLamp(s,ids.y);
      if(ids.z!=0u&&!few) addLamp(s,ids.z);
      if(ids.w!=0u&&!few&&away<=25.) addLamp(s,ids.w);
    }
    if(uCars==0||uMir>.5||away>85.) return s;
    bvec4 lit=carsLighting(p);
    if(lit.x) addCar(s,uCL[0],uCL[1]);
    if(lit.y&&uCars>1) addCar(s,uCL[2],uCL[3]);
    if(lit.z&&uCars>2) addCar(s,uCL[4],uCL[5]);
    if(lit.w&&uCars>3) addCar(s,uCL[6],uCL[7]);
    return s;
  }
  uniform sampler2D tTrack;
  uniform vec2 uTrack;
  // wheel tracks: x,y tilt of the surface, z how deep it is pressed, w how much is piled up
  vec4 trackAt(vec2 p){
    vec2 away=abs(p-uTrack);
    float near=smoothstep(49.,40.,max(away.x,away.y));
    if(near<=0.) return vec4(0.);
    const float e=.055;
    vec2 uv=p/${TRACK_AREA.toFixed(1)};
    vec2 c=texture(tTrack,uv).rg;
    vec2 x=texture(tTrack,uv+vec2(e/${TRACK_AREA.toFixed(1)},0.)).rg;
    vec2 z=texture(tTrack,uv+vec2(0.,e/${TRACK_AREA.toFixed(1)})).rg;
    float h=c.g*(1.-c.r)*.45-c.r;
    return vec4(h-(x.g*(1.-x.r)*.45-x.r),h-(z.g*(1.-z.r)*.45-z.r),c.r,c.g*(1.-c.r))*near;
  }
  // expanding rings where raindrops land: returns a surface tilt
  vec2 rings(vec2 p){
    vec2 T=vec2(0.);
    if(uRain<.02) return T;
    for(int k=0;k<3;k++){
      float sc=k==0?2.1:k==1?3.3:1.4;
      vec2 q=p*sc+float(k)*7.7,c=floor(q),f=fract(q)-.5;
      vec3 h=fract(sin(vec3(dot(c,vec2(127.1,311.7)),dot(c,vec2(269.5,183.3)),dot(c,vec2(113.5,271.9))))*43758.5);
      float t=uTime*(1.1+.5*h.z)+h.x*9.,a=fract(t);
      h.xy=fract(h.xy+floor(t)*vec2(.37,.61));
      if(h.z>uRain*.85) continue;
      vec2 d=f-(h.xy-.5)*.4;
      float r=length(d),R=a*.42;
      if(abs(r-R)<.07) T+=d/max(r,.01)*sin((r-R)*62.)*smoothstep(.07,.0,abs(r-R))*(1.-a)*(1.-a);
    }
    return T;
  }
  // planar mirror: near-sharp in puddles, on wet asphalt smeared towards the camera and broken by the bumps
  vec3 mirror(vec3 p,vec2 T,vec2 rg,float pud,vec3 v,out float F){
    vec4 q=uMVP*vec4(p,1.);
    vec2 uv=q.xy/q.w*.5+.5;
    float D=distance(p,cameraPosition);
    float c=clamp(-v.y,0.,1.);
    F=.035+.965*pow(1.-c,5.);
    vec2 br=T*mix(.075,.004,pud)+rg*.03;
    uv+=vec2(br.x,br.y*1.8)*smoothstep(0.,6.,D)/(1.+D*.03);
    vec3 sh=vec3(0.),s=vec3(0.);
    if(pud>0.) sh=textureLod(tRef,uv,.6).rgb;
    float w=0.,ln=.085*smoothstep(1.,22.,D)+.02;
    if(pud<1.) for(int i=-2;i<=2;i++){
      float k=1.-abs(float(i))*.28;
      s+=textureLod(tRef,uv+vec2(T.x*.02*float(i),float(i)*ln*.62),2.8+abs(float(i))*.5).rgb*k;
      w+=k;
    }
    s/=max(w,.01);
    F*=mix(.62,1.,pud);
    return min(mix(s,sh,pud),vec3(30.));
  }
`.replaceAll('%LG%', LIGHT_GRID);

/** For fragment shaders of things drawn over the finished picture. Goes after GLSL_COMMON. */
export const GLSL_FRONT = /* glsl */ `
  uniform highp sampler2D tDepth;
  uniform vec3 uFront;
  // is something in the scene in front of this?
  bool behindScene(){
    return gl_FragCoord.z>texture(tDepth,gl_FragCoord.xy/uFront.xy).r+2e-6;
  }
  // to the same exposure and curve as the picture
  vec3 graded(vec3 c){
    return pow(1.-exp(-c*uFront.z*1.4),vec3(1./2.2));
  }
`;
