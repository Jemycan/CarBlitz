/**
 * Car paint, glass, lamps and trim shaders.
 */
import * as THREE from 'three';
import { curve } from '../core/math.js';
import { litMaterial } from '../render/materials.js';
import { DENT_GLSL } from './damage.js';

export const trimDepthMaterial = dm => {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true });

  m.userData.u = {
    uDt: dm.uDt,
    uDd: dm.uDd,
    uOff: dm.uOff,
    uGlow: (dm.uGlow ||= { value: new THREE.Vector4() }),
  };
  return litMaterial(m, 'partd', {
    bodywork: true,
    vp: 'attribute vec2 aM; attribute float aI; uniform float uOff; varying vec2 vM;' + DENT_GLSL,
    v: `
      vM=aM;
      vDm=dent(transformed);
      if(aI>.5&&mod(floor(uOff/exp2(aI-1.)),2.)>.5) transformed=vec3(0.,.3,0.);
    `,
    fp: 'varying vec2 vM; varying float vDm;',
    f: [
      ['#include <roughnessmap_fragment>', 'float roughnessFactor=vM.y;'],
      ['#include <metalnessmap_fragment>', 'float metalnessFactor=vM.x;'],
      ['#include <normal_fragment_maps>', DENT_NORMAL_GLSL],
    ],
  });
};

const trimMaterial = () => {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true });

  return litMaterial(m, 'part', {
    bodywork: true,
    vp: 'attribute vec2 aM; varying vec2 vM;',
    v: 'vM=aM;',
    fp: 'varying vec2 vM;',
    f: [
      ['#include <roughnessmap_fragment>', 'float roughnessFactor=vM.y;'],
      ['#include <metalnessmap_fragment>', 'float metalnessFactor=vM.x;'],
    ],
  });
};

let trimShared;

let trimInstanced;

export function sharedTrim() {
  return (trimShared ||= trimMaterial());
}

export function sharedTrimInstanced() {
  return (trimInstanced ||= litMaterial(new THREE.MeshStandardMaterial({ vertexColors: true }), 'tpart', {
    bodywork: true,
    vp:
      'attribute vec2 aM; attribute vec3 aW; attribute vec4 iLt,iCol; attribute vec2 aB; varying vec2 vM; ' +
      IDENTITY_GLSL.replaceAll('uBox', 'aB'),
    n: `
        vec3 objectNormal=normal;
        float wc=cos(iLt.w),ws=sin(iLt.w);
        if(aW.x>.5) objectNormal.yz=vec2(wc*normal.y-ws*normal.z,ws*normal.y+wc*normal.z);
      `,
    v: `
        vM=aM;
        if(aW.x>.5){
          vec2 q=transformed.yz-aW.yz;
          transformed.yz=aW.yz+vec2(wc*q.x-ws*q.y,ws*q.x+wc*q.y);
        } else vDm=dent(transformed);
      `,
    fp: 'varying vec2 vM;',
    f: [
      ['#include <roughnessmap_fragment>', 'float roughnessFactor=vM.y;'],
      ['#include <metalnessmap_fragment>', 'float metalnessFactor=vM.x;'],
    ],
  }));
}

const HIDE = 1;

const IDENTITY_GLSL = `
  varying float vDm;
  float dent(inout vec3 p){
    if(iCol.w<.01) return 0.;
    float a=iLt.z;
    vec2 d=vec2(sin(a),cos(a));
    float t=min(uBox.x/max(abs(d.x),.001),uBox.y/max(abs(d.y),.001));
    vec3 q=p-vec3(d.x*t,.6,d.y*t);
    q.y*=.6;
    float l=length(q)/(.7+iCol.w*1.7);
    if(l>=1.) return 0.;
    float f=1.-l*l;
    f*=f;
    float c=sin(p.x*17.+p.z*13.+p.y*9.)*.5+sin(p.x*31.-p.z*27.+p.y*23.)*.3;
    p-=vec3(d.x,.1,d.y)*f*iCol.w*(.85+.5*c);
    p.y+=sin(p.x*23.+p.z*19.)*f*iCol.w*.12;
    return f*iCol.w;
  }
`;

const DENT_NORMAL_GLSL = `
  if(vDm>.004){
    vec3 fn=normalize(cross(dFdx(vViewPosition),dFdy(vViewPosition)));
    normal=normalize(mix(normal,fn,clamp(vDm*9.,0.,.8)));
  }
`;

/*
 * What the paint and glass mirror. The sky comes from the environment map, which knows nothing of the
 * street, so buildings, signs and lamps come from the last frame. The direction is read as an angle
 * from the way the camera looks. One pointing back past the camera sees the street ahead instead:
 * nobody can tell, and it never runs out of picture.
 */
const STREET_REFLECTION_GLSL = `
  #define ROOM 24. // metres to the walls the picture is thought to be painted on
  uniform sampler2D tFrame;
  uniform float uFrame;
  vec4 streetMirror(vec3 d){
    vec3 right=vec3(viewMatrix[0].x,viewMatrix[1].x,viewMatrix[2].x);
    vec3 ahead=-vec3(viewMatrix[0].z,viewMatrix[1].z,viewMatrix[2].z);
    float pitch=asin(clamp(ahead.y,-1.,1.)),rise=asin(clamp(d.y,-1.,1.));
    vec2 flat2=normalize(ahead.xz+1e-5);
    float side=atan(dot(d.xz,right.xz),abs(dot(d.xz,flat2))+1e-4)/1.5708;
    vec2 uv=vec2(.5+.47*side,.5+.5*tan(clamp(max(rise*.55,.012)-pitch,-1.2,1.2))*uFrame);
    float seen=smoothstep(-.03,.03,rise)*smoothstep(1.,.86,uv.y)*step(.01,uFrame);
    vec2 at=clamp(uv,.002,.998);
    // where the bodywork curves away the street is squeezed thin: read it blurred, or it breaks into threads
    vec3 c=texture(tFrame,at).rgb;
    return vec4(min(c,vec3(4.)),seen);
  }
  uniform samplerCube tAroundNew,tAroundOld;
  uniform vec3 uAroundNew,uAroundOld;
  uniform float uAround,uAroundFade,uMist;
  // the way to look from the middle of the picture to see what a ray from p along d meets, on a sphere round it
  vec3 aimFrom(vec3 at,vec3 p,vec3 d){
    vec3 o=p-at;
    float b=dot(o,d);
    return o+d*(sqrt(max(b*b-dot(o,o)+ROOM*ROOM,0.))-b);
  }
  // the real surroundings, blurred to level lod; alpha is how far to trust them here
  vec4 surroundings(vec3 p,vec3 d,float lod){
    float near=uAround*smoothstep(42.,26.,distance(p,uAroundNew))*(1.-.7*uMist);
    if(near<=0.) return vec4(0.);
    vec3 a=aimFrom(uAroundNew,p,d),b=aimFrom(uAroundOld,p,d);
    vec3 c=lod<0.?mix(texture(tAroundOld,b).rgb,texture(tAroundNew,a).rgb,uAroundFade)
      :mix(textureLod(tAroundOld,b,lod).rgb,textureLod(tAroundNew,a,lod).rgb,uAroundFade);
    return vec4(min(c,vec3(12.)),near);
  }
`;

export function bodyMaterial(c, paint, inst, dm) {
  const u = {
    uPaint: { value: new THREE.Color(paint || '#fff') },
    uL: { value: new THREE.Vector4(0, 0, 0, 0) },
    uWB: { value: new THREE.Vector4(c.wb[0], c.wb[1], c.rw, c.rw + (c.truck ? 0.1 : 0.055)) },
    uHL: { value: new THREE.Vector4(...c.HL) },
    uHr: { value: c.HL[4] },
    uTL: { value: new THREE.Vector4(...c.TL) },
    uGR: { value: new THREE.Vector4(...c.GR, c.L) },
    uGH: { value: new THREE.Vector4(c.gh.ws, c.gh.bl, c.gh.bp, c.bus ? 2 : c.cargo ? 1 : 0) },
    uDr: { value: new THREE.Vector4(c.door[0], c.door[1], curve(c.bot)(0), curve(c.belt)(0)) },
    uIn: { value: new THREE.Vector4(...(c.intake || [0, -9, 0.01, 0.01])) },
    uSt: { value: c.stripe || 0 },
    uDirt: { value: 0 },
  };

  const m = new THREE.MeshPhysicalMaterial({
    clearcoat: 1,
    clearcoatRoughness: 0.035,
    metalness: 0.5,
    roughness: 0.36,
  });

  if (!inst) {
    Object.assign(u, {
      uDt: dm.uDt,
      uDd: dm.uDd,
      uOff: dm.uOff,
      uBrk: dm.uBrk,
      uBurn: dm.uBurn,
      uTint: { value: 0 },
      uFin: { value: 0 },
      uP2: { value: new THREE.Color(1, 1, 1) },
      uLiv: { value: 0 },
    });
  } else {
    u.uBox = { value: new THREE.Vector2(c.hw, c.L) };
  }

  m.userData.u = u;
  const o = {
    bodywork: true,
    vp: (inst ? '' : DENT_GLSL) + 'attribute vec2 aG; varying vec2 vG; varying vec3 vO,vOn;',
    v: 'vG=aG; vO=position; vOn=normal; vDm=dent(transformed);',
    fp: /* glsl */ `
      varying float vDm;
      ${STREET_REFLECTION_GLSL}
      ${inst ? 'const float uBrk=0.,uBurn=0.,uTint=0.,uFin=0.,uLiv=0.,uOff=0.; const vec3 uP2=vec3(1.);' : 'uniform float uBrk,uBurn,uTint,uFin,uLiv,uOff; uniform vec3 uP2;'} varying vec2 vG;
      varying vec3 vO,vOn;
      uniform vec3 uPaint;
      uniform vec4 uL,uWB,uHL,uTL,uGR,uGH,uDr,uIn;
      uniform float uHr,uSt,uDirt;
      float rb(vec2 p,vec2 b,float r){
        vec2 q=abs(p)-b+r;
        return length(max(q,0.))+min(max(q.x,q.y),0.)-r;
      }
      float aa(float d){
        float f=max(fwidth(d),.0008);
        return smoothstep(f,-f,d);
      }
      float li(float d,float w){
        return aa(abs(d)-w);
      }
    `,
    f: [
      [
        '#include <map_fragment>',
        /* glsl */ `
          vec3 o=vO,on=normalize(vOn),em=vec3(0.);
          float ax=abs(o.x), met=.5, rou=.36, cc=1.;
          vec3 col=uPaint;
          if(uFin>.5){
            if(uFin<1.5){
              met=.85;
              rou=.24;
            } else if(uFin<2.5){
              met=.1;
              rou=.62;
              cc=.04;
            } else if(uFin<3.5){
              met=1.;
              rou=.09;
              col=mix(col,vec3(.92),.35);
            } else {
              met=.55;
              rou=.3;
              float fr=pow(1.-abs(dot(normalize(vNormal),normalize(vViewPosition))),1.6);
              col=mix(col,uP2,fr);
            }
          }
          if(uLiv>.5&&vG.x<.5){
            float lm=0.;
            if(uLiv<1.5) lm=step(abs(ax-.21),.13)*step(.2,on.y+abs(on.z)*.6);
            else if(uLiv<2.5) lm=smoothstep(.0,.012,.13-abs(o.y-.52-o.z*.045))*step(.45,abs(on.x));
            else if(uLiv<3.5) lm=smoothstep(0.,.012,o.y*1.1-o.z*.55-.55+.2*sin(o.z*2.));
            else {
              float q=texture(tNoise,o.zy*.42+ax*.3).r;
              lm=smoothstep(.49,.495,q);
            }
            col=mix(col,uP2,lm);
          }
          if(uLiv>.5&&uLiv<1.5&&vG.x>.5) col=mix(col,uP2,step(abs(ax-.21),.13));
          float dF=length(vec2(o.z-uWB.x,o.y-uWB.z)), dR=length(vec2(o.z-uWB.y,o.y-uWB.z));
          float dw=min(dF,dR);
          if(vG.x<.5){
            if(dw<uWB.w&&ax>.6) discard;
            float st=uSt*aa(abs(ax-.21)-.13)*step(.2,on.y+abs(on.z)*.6);
            col=mix(col,vec3(.75),st);
            float side=smoothstep(.45,.7,abs(on.x)), top=smoothstep(.55,.8,on.y), L=uGR.w;
            float gl=0.;
            float inD=step(uDr.z+.13,o.y);
            gl=max(gl,side*(li(o.z-uDr.y+(o.y-.5)*.12,.0028)+li(o.z-uDr.x-(o.y-.5)*.16,.0028))*inD);
            gl=max(gl,side*li(o.y-uDr.z-.13,.0028)*step(uDr.x,o.z)*step(o.z,uDr.y));
            gl=max(gl,top*step(uDr.y+.42,o.z)*li(ax-.62+(o.z-uDr.y)*.09,.003)*step(o.z,L-.42));
            gl=max(gl,top*li(o.z-(L-.42)+ax*ax*.22,.003)*step(ax,.62));
            gl=max(gl,top*li(o.z+L-.32,.003)*step(ax,.7));
            gl=max(gl,side*step(o.z,L-.2)*li(o.z-(uWB.x+uWB.w+.12)-(o.y-.5)*.2,.0025)*step(uWB.z+.12,o.y));
            float hd=rb(vec2(o.z-uDr.x-.17,o.y-uDr.w+.16),vec2(.085,.016),.012);
            col*=1.-.5*li(hd,.003)*side;
            float blk=aa(o.y-uDr.z-.075);
            blk=max(blk,aa(dw-uWB.w-.022)*step(.6,ax)*step(.3,abs(on.x)));
            float ind=rb(vec2(o.z-uIn.x+(o.y-uIn.y)*.5,o.y-uIn.y),uIn.zw,.05);
            float grl=aa(ind)*step(.3,abs(on.x));
            // indicators: uL.w is 1 for the left side, 2 for the right, 3 for both
            float blinks=step(.5,uL.w)*(uL.w>2.5?1.:step(0.,o.x*(1.5-uL.w)));
            if(o.z>L-.75){
              float g=rb(vec2(o.x,o.y-uGR.x),uGR.yz,.04)+.0;
              float g2=aa(g)*smoothstep(.1,.3,on.z);
              grl=max(grl,g2);
              vec2 h=vec2(ax-uHL.x,o.y-uHL.y);
              float cs=cos(uHr),sn=sin(uHr);
              h=vec2(cs*h.x-sn*h.y,sn*h.x+cs*h.y);
              float hl=rb(h,uHL.zw,.022);
              float hm=aa(hl)*step(-.1,on.z+on.y*.4);
              float glw=0.;
              if(hm>0.){
                float drl=aa(abs(hl+.012)-.0045)*step(h.y,uHL.w*.4);
                vec2 pc=vec2(mod(h.x+uHL.z,uHL.z*.66)-uHL.z*.33,h.y);
                float pr=length(pc);
                float bl=aa(pr-min(uHL.w*.62,.034));
                col=mix(col,mix(vec3(.012),vec3(.5),bl*.6),hm);
                em+=hm*(1.-uOff*0.)*(drl*vec3(.9,.95,1.)*(1.2+5.*uL.x)+bl*vec3(1.,.96,.88)*smoothstep(.05,0.,pr)*uL.x*26.);
                em+=hm*step(uHL.x,ax)*blinks*vec3(11.,3.4,.08);
                rou=mix(rou,.12,hm);
                met=mix(met,.1,hm);
              }
            }
            if(o.z<-L+.6&&on.z<-.12){
              float tl=rb(vec2(o.x,o.y-uTL.y),vec2(uTL.x,uTL.z),.015);
              float tm=aa(tl)*step(uTL.w,ax);
              float pn=aa(rb(vec2(o.x,o.y-uTL.y),vec2(uTL.x+.02,uTL.z+.022),.03))*step(uTL.w-.02,ax);
              col=mix(col,vec3(.01),pn);
              float sg=.72+.28*step(.12,fract(o.x*22.));
              em+=tm*sg*vec3(1.,.018,.012)*(.25+1.1*uL.x+7.*uL.y);
              em=mix(em,vec3(9.,2.6,.05),tm*step(uTL.x*.62,ax)*blinks);
              float rv=aa(rb(vec2(ax-uTL.x*.6,o.y-uTL.y+uTL.z+.045),vec2(.07,.012),.01));
              col=mix(col,vec3(.5),rv);
              em+=rv*uL.z*vec3(4.);
              float pl=rb(vec2(o.x,o.y-uTL.y+.2),vec2(.26,.058),.01);
              col=mix(col,vec3(.7),aa(pl));
              col=mix(col,vec3(.02,.03,.1),aa(pl+.012)*step(.45,fract(o.x*13.))*step(abs(o.y-uTL.y+.2),.032)*step(.3,fract(sin(floor(o.x*13.)*7.+floor(o.y*60.)*3.)*43.7)));
              float rl=o.y-(uTL.y-.3-.05*smoothstep(.3,.75,ax));
              blk=max(blk,aa(rl));
              gl=max(gl,li(rl-.012,.004));
              float vent=aa(rb(vec2(ax-uTL.x*.9,o.y-uTL.y+.2),vec2(.05,.075),.02));
              grl=max(grl,vent);
              gl=max(gl,li(o.y-uTL.y-uTL.z-.075,.003)*step(ax,uTL.x+.05));
            }
            vec2 hx=o.xy*38.;
            if(abs(on.x)>.6) hx=o.zy*38.;
            hx.x+=.5*floor(hx.y);
            float mesh=smoothstep(.3,.42,length(fract(hx)-.5));
            col=mix(col,vec3(.004)+.028*mesh,grl);
            cc=mix(cc,.0,grl);
            rou=mix(rou,.55,grl);
            col=mix(col,vec3(.012),blk);
            met=mix(met,.1,blk);
            rou=mix(rou,.45,blk);
            cc=mix(cc,.25,blk);
            col*=1.-.93*gl;
            cc*=1.-gl;
            float dv=uDirt*smoothstep(.95,.2,o.y+(texture(tNoise,o.zy*.7+o.x).g-.5)*.9);
            vec3 dc=mix(vec3(.2,.135,.08),vec3(.75,.78,.82),texture(tMap,wuv(vWPos.xz)).g);
            col=mix(col,dc,dv*.8);
            rou=mix(rou,.95,dv);
            met*=1.-dv;
            cc*=1.-dv*.95;
            col*=mix(.55,1.,smoothstep(uWB.w,uWB.w+.05,dw));
          } else {
            float s=vG.y;
            float roof=step(.52,s)*smoothstep(uGH.y-.006,uGH.y+.006,o.z)*smoothstep(uGH.x+.006,uGH.x-.006,o.z);
            float pil=aa(abs(s-.5)-.052)+aa(abs(o.z-uGH.z)-.035)*step(s,.5);
            if(uGH.w>1.5) pil+=aa(abs(mod(o.z+.2,1.55)-.775)-.045)*step(s,.5)*step(o.z,5.2)+aa(s-.13)*step(o.z,5.2)+aa(-(o.z+5.3)*-1.);
            float g=(1.-roof)*(1.-min(pil,1.));
            if(uGH.w>.5&&uGH.w<1.5) g*=smoothstep(uGH.z-.004,uGH.z+.004,o.z);
            float st=uSt*aa(abs(ax-.21)-.13);
            col=mix(col,vec3(.75),st);
            col=mix(col,vec3(.006,.008,.01)*(1.-uTint),g);
            met=mix(met,0.,g);
            rou=mix(rou,.04,g);
            float bp=aa(abs(o.z-uGH.z)-.035)*step(s,.45);
            col=mix(col,vec3(.01),bp);
            if(g>.5&&s<.16) col=vec3(.01);
            float df=g*step(o.z,uGH.y)*step(.55,s)*li(fract(o.y*24.)-.5,.03);
            col+=df*.015;
          }
          {
            float gs=texture(tNoise,vec2(o.z*1.3+o.y*4.,o.y*7.+o.x)).g;
            float wear=smoothstep(.07,.34,vDm+(gs-.5)*.2)*step(.004,vDm);
            if(vG.x<.5){
              em*=1.-smoothstep(.06,.12,vDm);
              col=mix(col,col*.35+mix(vec3(.05),vec3(.012),smoothstep(.4,.68,texture(tNoise,o.zy*1.7+o.x).r)),wear*.8);
              rou=mix(rou,.6,wear);
              met=mix(met,.55,wear);
              cc*=1.-wear;
            } else {
              float ck=max(uBrk,smoothstep(.02,.1,vDm));
              if(ck>.01&&met<.05){
                vec2 g=abs(on.x)>.6?o.zy:o.xy;
                float a=abs(texture(tNoise,g*.55).r-.5),b=abs(texture(tNoise,g*1.3+.3).g-.5),d2=abs(texture(tNoise,g*2.6).r-.5);
                float fw=length(fwidth(g))*.35;
                float ln=smoothstep(.004+fw,.0,min(a,b*1.3))*clamp(.006/(.004+fw),.15,1.);
                ln=max(ln,.18*step(.6,fract(a*37.+b*11.)));
                col=mix(col,vec3(.4,.45,.47),ln*ck*.6);
                rou=mix(rou,.4,ln*ck);
              }
            }
          }
          float burnt=max(uBurn,step(uPaint.r,-.5)); // traffic marks it with a paint below zero
          if(burnt>.5){
            float soot=texture(tNoise,o.zy*.8+o.x*.6).r,ash=texture(tNoise,o.zy*2.9+o.x).g;
            col=mix(vec3(.008),mix(vec3(.05,.03,.02),vec3(.16,.15,.14),smoothstep(.55,.8,ash)),smoothstep(.45,.75,soot));
            em=vec3(3.,.55,.05)*smoothstep(.66,.8,ash)*smoothstep(.55,.35,soot)*.5;
            rou=.95;
            met=.05;
            cc=0.;
          }
          diffuseColor.rgb=col;
        `,
      ],
      ['#include <roughnessmap_fragment>', 'float roughnessFactor=rou;'],
      ['#include <metalnessmap_fragment>', 'float metalnessFactor=met;'],
      ['#include <emissivemap_fragment>', 'totalEmissiveRadiance+=em;'],
      [
        '#include <normal_fragment_maps>',
        `
          {
            vec3 fc=vO*520.;
            float fd=length(fwidth(fc));
            vec3 ci=floor(fc);
            vec3 hh=fract(sin(vec3(dot(ci,vec3(127.1,311.7,74.7)),dot(ci,vec3(269.5,183.3,246.1)),dot(ci,vec3(113.5,271.9,124.6))))*43758.5453)-.5;
            normal=normalize(normal+hh*.34*step(.1,cc)*(1.-uDirt*.8)*smoothstep(2.2,.5,fd));
          }
          ${DENT_NORMAL_GLSL}
        `,
      ],
      [
        '#include <clearcoat_normal_fragment_maps>',
        `
          if(vDm>.004) clearcoatNormal=normal;
          if(uWet>.02&&cc>.1){
            vec3 bp=vO*46.;
            float fd=length(fwidth(bp));
            if(fd<1.2){
              vec2 q=abs(on.y)>.6?bp.xz:abs(on.x)>.6?bp.zy:bp.xy;
              vec2 c=floor(q);
              float h1=fract(sin(dot(c,vec2(12.9,78.2)))*43758.5),h2=fract(h1*57.3);
              vec2 d=fract(q)-.5-(vec2(h1,h2)-.5)*.5;
              float r=.1+.2*h2,l=length(d);
              if(l<r&&h1>.35) clearcoatNormal=normalize(clearcoatNormal+vec3(d/r,0.)*.7*uWet*smoothstep(1.2,.4,fd));
              // beads that grow too heavy run down the sides and back over the glass
              if(abs(on.y)<.75){
                vec2 run=vec2((abs(on.x)>.6?vO.z:vO.x)*17.,vO.y*3.);
                float lane=floor(run.x),h3=fract(sin(lane*91.7)*43758.5);
                float y=fract(run.y+uTime*(.25+.5*h3)+h3*7.),x=fract(run.x)-.5-(h3-.5)*.5+.05*sin(vO.y*40.+h3*20.);
                float trail=smoothstep(.1,.0,abs(x))*smoothstep(0.,.06,y)*smoothstep(.7,.1,y)*step(.45,h3);
                clearcoatNormal=normalize(clearcoatNormal+vec3(sign(x)*trail*.55*uWet*smoothstep(1.2,.4,fd),0.,0.));
              }
            }
            // drops landing: rings spreading in the film of water on the flat panels
            float away=distance(vWPos,cameraPosition);
            if(on.y>.45&&uRain>.02&&uMir<.5&&away<16.){
              vec2 hit=rings(vO.xz*4.5)*smoothstep(16.,8.,away);
              clearcoatNormal=normalize(clearcoatNormal+(viewMatrix*vec4(hit.x,0.,hit.y,0.)).xyz*.5);
            }
          }
        `,
      ],
      ['#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.clearcoat*=cc;'],
      [
        '#include <lights_fragment_maps>',
        `
          #include <lights_fragment_maps>
          {
            vec3 mirrored=reflect(-geometryViewDir,geometryClearcoatNormal);
            if(uMir<.5&&material.clearcoat>.02){
              vec3 way=normalize((vec4(mirrored,0.)*viewMatrix).xyz);
              vec4 around=surroundings(vWPos,way,-1.);
              if(around.a<1.){
                vec4 street=streetMirror(way);
                clearcoatRadiance=mix(clearcoatRadiance,street.rgb*(1.5+uWet),street.a*.9);
              }
              clearcoatRadiance=mix(clearcoatRadiance,around.rgb*(2.2+.6*uWet),around.a);
              // the paint under the lacquer shines too, only softer
              if(around.a>0.){
                vec3 under=normalize((vec4(reflect(-geometryViewDir,geometryNormal),0.)*viewMatrix).xyz);
                radiance=mix(radiance,surroundings(vWPos,under,1.+7.*material.roughness).rgb,around.a*.85);
              }
            }
          }
        `,
      ],
      [
        '#include <aomap_fragment>',
        `
          float uo=smoothstep(-.75,.1,on.y)*.75+.25;
          uo*=mix(.6,1.,smoothstep(.05,.55,o.y));
          reflectedLight.indirectDiffuse*=uo;
          reflectedLight.indirectSpecular*=uo;
          #ifdef USE_CLEARCOAT
          clearcoatSpecularIndirect*=uo;
          #endif
        `,
      ],
    ],
  };

  if (inst) {
    o.vp = o.vp.replace(
      'attribute vec2 aG;',
      'attribute vec2 aG; attribute vec4 iCol,iLt; uniform vec2 uBox; ' + IDENTITY_GLSL,
    );
    const sw = t => t.replaceAll('uPaint', 'vIP').replace(/\buL\b/g, 'vIL');
    o.vp += 'varying vec3 vIP; varying vec4 vIL;';
    o.v += 'vIP=iCol.rgb; vIL=vec4(mod(iLt.x,2.),iLt.y*step(iCol.w,9.),0.,floor(iLt.x*.5));';
    o.fp =
      'varying vec3 vIP; varying vec4 vIL;' +
      sw(o.fp.replace('uniform vec3 uPaint;', '').replace('uniform vec4 uL,uWB', 'uniform vec4 uWB'));
    o.f = o.f.map(([a, b]) => [a, sw(b)]);
    u.uDirt.value = 0.22;
  }

  litMaterial(m, inst ? 'tcar' : 'body', o);
  return { m, u };
}
