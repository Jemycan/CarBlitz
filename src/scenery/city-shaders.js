/**
 * The city surface shader and its sign atlas.
 */
import * as THREE from 'three';
import { WINDOW_HOLE } from './city-kit.js';
import { SURFACE_ID } from './city-surfaces.js';

export function makeSignAtlas() {
  const c = document.createElement('canvas');
  c.width = c.height = 1024;
  const g = c.getContext('2d');
  g.fillStyle = '#000';
  g.fillRect(0, 0, 1024, 1024);
  g.fillStyle = '#fff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const H = [
    'NOODLE BAR',
    'Corner Books',
    'PHARMACY',
    'Luna Cafe',
    'RECORDS',
    'Bakery',
    'ARCADE',
    'Laundry',
    'PIZZA',
    'Flower Shop',
    'TAILOR',
    'Night Market',
    'CAMERAS',
    'Tea House',
    'HARDWARE',
    'Barber',
  ];

  const Vv = [
    'HOTEL',
    'JAZZ',
    'RAMEN',
    'BAR',
    'CINEMA',
    'KARAOKE',
    'SUSHI',
    'DINER',
    'LOANS',
    'DANCE',
    'TATTOO',
    'GRILL',
    'MOTEL',
    'BOWL',
    'SPA',
    'PIANO',
  ];

  const F = [
    '900 46px "Avenir Next Condensed","Arial Narrow",sans-serif',
    'italic 700 46px Georgia,serif',
    '800 44px "Courier New",monospace',
    '700 48px "Snell Roundhand","Brush Script MT",cursive',
  ];

  H.forEach((t, i) => {
    const x = (i % 2) * 512;
    const y = (i >> 1) * 64;

    g.font = F[i % 4];
    g.fillText(t, x + 256, y + 35, 440);
    g.strokeStyle = '#777';
    g.lineWidth = 4;
    if (i % 3 === 0) g.strokeRect(x + 14, y + 7, 484, 50);
  });
  Vv.forEach((t, i) => {
    const x = i * 64;
    const n = t.length;
    const s = Math.min(76, 480 / n);

    g.font = `900 ${Math.min(58, s * 0.92)}px "Avenir Next Condensed","Arial Narrow",sans-serif`;
    [...t].forEach((q, k) => g.fillText(q, x + 32, 768 + (k - (n - 1) / 2) * s));
    if (i % 2) {
      g.strokeStyle = '#999';
      g.lineWidth = 4;
      g.strokeRect(x + 5, 518, 54, 500);
    }
  });
  const t = new THREE.CanvasTexture(c);
  t.flipY = false;
  t.anisotropy = 8;
  return t;
}

export const CITY_FRAGMENT = /* glsl */ `
  varying vec3 vL,vVd,vWn;
  varying vec2 vPm,vU;
  varying vec4 vC,vPq,vQ;
  uniform sampler2D tSign;
  float hs(vec3 p){
    p=fract(p*.1031);
    p+=dot(p,p.zyx+31.32);
    return fract((p.x+p.y)*p.z);
  }
  vec3 mR; // rough, metal, height-fade
  // Fake room behind a window: intersect the view ray with a box and shade what it hits.
  vec3 room(vec3 p,vec3 d,vec2 sz,float dep,float s,bool lit,bool shop){
    d.z=min(d.z,-.02);
    // a ray exactly level with a wall never reaches it: nudge it, without turning it round to face away
    if(abs(d.x)<1e-4) d.x=1e-4;
    if(abs(d.y)<1e-4) d.y=1e-4;
    vec3 far=vec3(d.x>0.?sz.x*.5:-sz.x*.5, d.y>0.?sz.y:0., -dep);
    vec3 t3=(far-p)/d;
    float t=max(min(t3.x,min(t3.y,t3.z)),0.);
    vec3 h=p+d*t;
    float s1=fract(s*17.3),s2=fract(s*43.7),s3=fract(s*91.1);
    vec3 wc=mix(mix(vec3(.62,.52,.4),vec3(.45,.52,.55),step(.5,s1)),vec3(.6,.38,.3),step(.82,s1));
    vec3 c;
    if(t==t3.y) c=d.y>0.?vec3(.75)+3.*step(length(h.xz-vec2(0.,-dep*.5)),.35)*(lit?1.:0.):vec3(.28,.18,.11)*(.8+.4*step(.5,fract(h.x*2.)));
    else {
      c=wc;
      if(t==t3.z||shop){
        vec2 q=abs(vec2(h.x-sz.x*(s2-.5)*.5,h.y-sz.y*.55))-vec2(.38,.28);
        if(!shop&&max(q.x,q.y)<0.) c=mix(vec3(.1),.5+.5*cos(6.28*(s3+vec3(0.,.33,.67))),.6)*.7;
        if(shop){
          bool bk=t==t3.z;
          vec2 g=vec2((bk?h.x:h.z+9.)/mix(.2,.42,hs(vec3(floor(h.y/.52),s*5.,2.))),h.y/.52),gi=floor(g),gf=fract(g);
          float it=step(gf.y,.3+.55*hs(vec3(gi,s*31.)))*step(.08,gf.x)*step(gf.x,.92);
          vec3 ic=vec3(hs(vec3(gi,s*3.)),hs(vec3(gi,s*13.)),hs(vec3(gi,s*23.)));
          c=mix(wc*.22,ic*ic*.9+.04,it*step(h.y,2.7));
          c=mix(c,vec3(.3,.2,.12),step(.93,gf.y)*step(h.y,2.75));
        }
      }
      if(shop&&t!=t3.z) c*=.55;
      c*=.75+.25*h.y/sz.y;
    }
    float tm=(-dep*(shop?.35:.5)-p.z)/d.z;
    if(tm<t){
      vec3 q=p+d*tm;
      float o=0.;
      vec3 fc=.5+.5*cos(6.28*(s2+vec3(.1,.4,.6)));
      if(shop){
        float k=floor(q.x/.9);
        float hh=hs(vec3(k,s*77.,1.));
        o=step(abs(fract(q.x/.9)-.5),.42)*step(q.y,1.+hh*1.1);
        fc=.35+.65*vec3(hs(vec3(k,floor(q.y*3.5),s*9.)),hs(vec3(k,floor(q.y*3.5),s*19.)),hs(vec3(k,floor(q.y*3.5),s*29.)));
        fc*=.4+.6*step(.12,fract(q.y*3.5));
        fc=fc*fc*.8;
      } else {
        float x=q.x-(s3-.5)*sz.x*.4;
        o=step(abs(x),.7)*step(q.y,.75)+step(abs(x+.55),.16)*step(q.y,1.05)+step(abs(q.x-(s1-.5)*sz.x*.8),.045)*step(q.y,1.6)+step(length(vec2(q.x-(s1-.5)*sz.x*.8,(q.y-1.65)*1.2)),.2)*(lit?2.5:1.);
        fc*=.45;
      }
      if(o>.5){
        c=fc*min(o,3.);
        t=tm;
      }
    }
    if(!shop){
      float cw=.1+.32*s2;
      float e=sz.x*.5-abs(p.x);
      if(s1<.6&&e<sz.x*cw*.6) c=mix(vec3(.7,.62,.5),vec3(.5,.3,.28),step(.4,s3))*(.55+.45*sin(p.x*38.)*.5+.2);
      else if(s1>.8&&p.y>sz.y*(.3+.5*s3)) c=vec3(.7,.68,.6)*(.6+.4*step(.25,fract(p.y*14.)));
    }
    vec3 lc=mix(vec3(1.,.66,.36),mix(vec3(1.,.86,.66),vec3(.68,.84,1.),step(.85,s3)),step(.45,s2));
    return c*(lit?lc*(1.1-.09*t):skyLUT(vec3(0.,1.,0.))*.32*exp(-t*.22));
  }
  void wallTex(float st,vec2 u,vec3 base,float sd,out vec3 A,out vec2 N,out float R,out float ao){
    vec2 fw=fwidth(u);
    N=vec2(0.);
    ao=1.;
    float g=texture(tNoise,u/11.).g,g2=texture(tNoise,u/2.1+sd).r;
    float soot=texture(tNoise,vec2(u.x*.31,u.y*.035)+sd).g;
    if(st<.5){
      vec2 b=vec2(u.x/.25,u.y/.085);
      b.x+=.5*mod(floor(b.y),2.);
      vec2 id=floor(b),f=fract(b)-.5;
      vec2 k=vec2(.455,.42);
      float fd=smoothstep(.55,.15,max(fw.x/.25,fw.y/.085));
      vec2 e=smoothstep(k,k-vec2(.05,.12),abs(f));
      float br=e.x*e.y;
      float v=hs(vec3(id,3.));
      vec3 bc=base*(.62+.75*v)*mix(vec3(1.),vec3(.75,.7,.75),step(.88,v));
      A=mix(base*.8,mix(vec3(.34,.32,.29)*(.8+.4*g2),bc,br),fd);
      N=-sign(f)*(1.-e)*step(abs(f),vec2(.5))*.9*fd+ (vec2(v,fract(v*7.))-.5)*.14*fd;
      ao=mix(.88,.55+.45*br,fd);
      R=mix(.92,.8,br);
    } else if(st<1.5){
      vec2 q=vec2(u.x/2.4,u.y/1.7);
      vec2 f=abs(fract(q)-.5);
      float j=min((.5-f.x)*2.4,(.5-f.y)*1.7);
      float l=smoothstep(.0,.014,j-.006);
      vec2 hq=abs(f-vec2(.32,.3))*vec2(2.4,1.7);
      float hl=smoothstep(.035,.028,length(hq));
      A=base*(.75+.4*g)*(1.-.12*step(.5,hs(vec3(floor(q),9.))))*(1.-.35*(1.-l))*(1.-.6*hl);
      A*=mix(vec3(1.),vec3(.62,.57,.5),smoothstep(.5,.78,soot));
      N=vec2(g2-.5,g-.5)*.25;
      R=.84-.1*g2;
    } else if(st<2.5){
      A=base*(.85+.25*g)*mix(1.,.72,smoothstep(.55,.8,soot));
      vec3 nn=texture(tNoise,u/1.3).rgb;
      N=(nn.rg-.5)*.4;
      float ck=smoothstep(.006,.001,abs(texture(tNoise,u/13.).r-.5))*step(.55,g);
      A*=1.-.35*ck;
      R=.93;
    } else if(st<3.5){
      vec2 q=vec2(u.x/1.1,u.y/.55);
      q.x+=.5*mod(floor(q.y),2.);
      vec2 f=fract(q)-.5;
      vec2 e=smoothstep(vec2(.495,.49),vec2(.475,.45),abs(f));
      float l=e.x*e.y;
      float v=hs(vec3(floor(q),5.));
      A=base*(.8+.3*v)*(.85+.3*g2)*mix(.55,1.,l);
      N=-sign(f)*(1.-e)*.7+(vec2(g2,g)-.5)*.12;
      ao=.7+.3*l;
      R=.62+.2*g2;
    } else {
      A=vec3(.05,.055,.065)+base*.12;
      R=.32;
      N=vec2(0.);
    }
    A*=mix(1.,.62,smoothstep(3.,.0,u.y-21.)*smoothstep(.3,.7,g));
  }
  vec3 glassFrame(vec2 q,vec2 h,float st,out float fr){
    vec2 e=h-abs(q);
    float b=min(e.x,e.y);
    fr=step(b,.055);
    if(st<.5){
      fr=max(fr,step(abs(q.y-.02),.03));
      fr=max(fr,step(abs(q.x),.014)*step(.02,q.y));
    } else if(st<1.5) fr=max(fr,step(abs(q.x-h.x*.33),.028));
    else if(st<2.5) fr=max(fr,step(abs(q.x),.03));
    else if(st<3.5) fr=max(fr,max(step(abs(q.x),.022),step(abs(q.y-h.y*.45),.022)));
    return st<.5?vec3(.62,.6,.54):st<1.5?vec3(.03):st<2.5?vec3(.7):st<3.5?vec3(.05,.045,.04):vec3(.12,.13,.14);
  }
  float isLit(vec3 id,float sd){
    return step(.667,hs(id+sd*vec3(37.,71.,13.)));
  }
`;

export const CITY_BODY = /* glsl */ `
  vec3 A=vC.rgb,em=vec3(0.);
  float Rg=.8,Me=0.,AO=1.,Pane=0.;
  vec2 Nt=vec2(0.);
  int mt=int(vPm.x+.5);
  float sd=vC.w,st=vPq.x;
  vec3 vd=normalize(vVd);
  float wetF=uWet;
  if(mt==${SURFACE_ID.WALL}||mt==${SURFACE_ID.REVEAL}||mt==${SURFACE_ID.TRIM}){
    vec3 b=vC.rgb;
    if(mt==${SURFACE_ID.TRIM}) b=mix(vC.rgb,vec3(.55,.52,.47),st<.5?.75:.35);
    wallTex(mt==${SURFACE_ID.WALL}?st:1.+step(2.5,st)*2.,vU,b,sd,A,Nt,Rg,AO);
    if(mt==${SURFACE_ID.REVEAL}) A*=.72;
  } else if(mt==${SURFACE_ID.GLASS}){
    vec2 h=vQ.xy*vPq.yz,q=vL.xy-vec2(0.,.52*vPq.z);
    float fr;
    vec3 fc=glassFrame(q,h,st,fr);
    bool lit=uLamp>.01&&isLit(vec3(vQ.zw,1.),sd)>.5;
    float s=hs(vec3(vQ.zw,sd*53.));
    if(fr>.5){
      A=fc;
      Rg=.45;
    } else {
      A=vec3(.012,.015,.017);
      Rg=.05;
      Me=0.;
      Pane=1.;
      em=room(vec3(vL.x,vL.y,0.),vd,vPq.yz,3.6+s*2.,s,lit,false)*(lit?.3*uLamp:1.);
      Nt=(vec2(s,fract(s*9.))-.5)*.012;
    }
  } else if(mt==${SURFACE_ID.SHOP}){
    vec2 h=vQ.xy*vPq.yz,q=vL.xy-vec2(0.,.52*vPq.z);
    vec2 e=h-abs(q);
    float n=max(1.,floor(h.x*2./1.7));
    float mx=abs(fract((q.x/h.x*.5+.5)*n)-.5)*h.x*2./n;
    float fr=max(step(min(e.x,e.y),.07),max(step(h.x/n-.03,mx),step(abs(q.y-h.y*.55),.03)));
    if(fr>.5){
      A=mix(vec3(.04),vC.rgb,.4);
      Rg=.4;
      Me=.3;
    } else {
      bool lit=fract(sd*31.)>.12; // shops keep their lights on all day
      A=vec3(.012);
      Rg=.04;
      Pane=1.;
      em=room(vec3(vL.x,vL.y,0.),vd,vPq.yz,5.5,fract(sd*7.7),lit,true)*(lit?mix(.8,.42,uLamp):1.1);
    }
  } else if(mt==${SURFACE_ID.PAINT}){
    float g=texture(tNoise,vU/1.9).g;
    A=vC.rgb*(.8+.3*g);
    float rs=smoothstep(.62,.75,texture(tNoise,vU/.9+sd).r);
    rs*=step(fract(sd*5.),.25);
    A=mix(A,vec3(.09,.05,.03),rs*.22);
    Rg=mix(.42,.85,rs);
    Nt=(vec2(g,rs)-.5)*.1;
  } else if(mt==${SURFACE_ID.CLOTH}){
    float sp=step(.5,fract(vL.x/.5+.25));
    A=mix(vC.rgb,vec3(.72,.7,.64),sp*step(.35,fract(sd*3.)))*(vPm.y>.5?.35:1.);
    float w=sin(vL.x*420.)*sin(vL.y*420.);
    Nt=vec2(w)*.05+sin(vL.x*6.)*vec2(.1,0.);
    Rg=.95;
  } else if(mt==${SURFACE_ID.SIGN}){
    vec2 q;
    float id=vQ.x;
    if(vPm.y<.5){
      q=vec2(vL.x/vPq.y+.5,1.-clamp(vL.y/vPq.z,0.,1.));
      q=(q+vec2(mod(id,2.),floor(id/2.)))*vec2(.5,.0625);
    } else {
      q=vec2(clamp((vL.z-.28)/.94,0.,1.),1.-clamp(vL.y/vPq.z,0.,1.));
      if(vWn.x*0.+vL.x>0.) q.x=1.-q.x;
      q=(q+vec2(id,0.))*vec2(.0625,.5)+vec2(0.,.5);
    }
    float tx=texture(tSign,q).r;
    float fl=mix(1.,.55+.45*step(.15,fract(sin(floor(uTime*13.)+sd*90.)*43758.)),step(.93,fract(sd*11.)));
    if(vQ.y>.5){
      A=mix(vC.rgb*.75,vec3(.02),tx);
      em=mix(vC.rgb,vec3(.0),tx)*uLamp*2.1*fl;
    } else {
      A=mix(vec3(.025),vC.rgb*.6+.2,tx);
      em=(vC.rgb*1.1+.12)*tx*uLamp*6.*fl;
    }
    Rg=.35;
  } else if(mt==${SURFACE_ID.IRON}){
    float g=texture(tNoise,vWPos.xz*.7+vWPos.y*.9).r;
    A=mix(vec3(.028,.03,.032),vec3(.06,.042,.032),smoothstep(.6,.95,g)*.5);
    Rg=.5+.35*g;
    Me=.55;
  } else if(mt==${SURFACE_ID.WOOD}){
    float g=texture(tNoise,vec2(vU.x*4.,vU.y*.25)).g;
    float pl=fract(vU.x*6.);
    A=vec3(.2,.115,.06)*(.6+.8*g)*(.6+.4*smoothstep(0.,.08,min(pl,1.-pl)));
    Rg=.85;
    Nt=vec2(g-.5,0.)*.4;
  } else if(mt==${SURFACE_ID.LAMP}){
    A=vec3(.6);
    if(vPm.y>6.){
      // bus stop poster: a sun over hills, with two lines of lettering, in a dark frame
      vec2 q=vec2((vL.z+.1)/.7,(vL.y-1.25)/.95);
      vec3 ink=.5+.5*cos(6.28*(vC.a+vec3(0.,.33,.67)));
      float hill=step(q.y,-.25+.16*sin(q.x*3.+vC.a*9.)),sun=step(length(vec2(q.x-.2,(q.y-.2)*1.36)),.34);
      A=mix(mix(ink*.28+.05,vec3(.75,.6,.36),sun),ink.gbr*.16+.02,hill);
      float line=step(abs(q.y+.62),.07)*step(abs(q.x),.7)+step(abs(q.y+.8),.03)*step(abs(q.x+.15),.55);
      A=mix(A,vec3(.7),min(line,1.));
      A*=step(max(abs(q.x),abs(q.y)),.93);
    }
    vec3 lc=vPm.y<.5?vec3(1.,.74,.44)*26.:vPm.y>6.?A*2.6:(.5+.5*cos(6.28*(vPm.y*.21+vec3(0.,.33,.67))))*7.;
    em=lc*uLamp;
  } else if(mt==${SURFACE_ID.LENS}){
    float t=mod(uTime+vQ.y,28.);
    float ph=vQ.x<.5?t:mod(t+14.,28.);
    int on=ph<10.?2:ph<12.5?1:0;
    vec3 lc=vPm.y<.5?vec3(1.,.03,.015):vPm.y<1.5?vec3(1.,.42,.02):vec3(.05,1.,.35);
    bool act=int(vPm.y+.5)==on;
    A=lc*.06;
    em=act?lc*(3.+7.*uLamp):vec3(0.);
    Rg=.25;
  } else if(mt==${SURFACE_ID.ROOF}){
    float g=texture(tNoise,vWPos.xz/7.).g;
    A=vec3(.12,.118,.115)*(.7+.6*g);
    vec2 q=abs(vL.xz)-.5*vPq.yz;
    float pr=step(-.35,max(q.x,q.y));
    if(vPq.w>.5){
      // a roof garden: grass with a paved edge
      float lawn=texture(tNoise,vWPos.xz/1.7).r;
      A=mix(vec3(.05,.095,.022),vec3(.12,.15,.05),lawn)*(.7+.5*g);
    }
    A=mix(A,vC.rgb*.6+.08,pr);
    Rg=.95;
  } else if(mt==${SURFACE_ID.SLATE}){
    vec2 b=vec2(vU.x/.34,vU.y/.24);
    b.x+=.5*mod(floor(b.y),2.);
    vec2 id=floor(b),f=fract(b);
    float shown=smoothstep(.6,.2,max(fwidth(b.x),fwidth(b.y))),v=hs(vec3(id,7.));
    float gap=smoothstep(.0,.1,f.y)*smoothstep(.0,.05,min(f.x,1.-f.x));
    A=vec3(.075,.085,.1)*mix(1.,(.65+.7*v)*(.5+.5*gap),shown)*(.8+.4*texture(tNoise,vU/5.).g);
    Nt=vec2((v-.5)*.12,(f.y-.5)*.25)*shown;
    Rg=.55+.2*v;
  } else if(mt==${SURFACE_ID.LEAF}){
    float g=texture(tNoise,vWPos.xz*.9+vWPos.y*.7).r,g2=texture(tNoise,vWPos.zy*1.9+sd).g;
    A=mix(vec3(.028,.06,.014),vec3(.1,.16,.035),g*.6+g2*.5);
    Nt=(vec2(g,g2)-.5)*1.6;
    Rg=.9;
  } else if(mt==${SURFACE_ID.STAINED}){
    vec2 q=vec2(vU.x+vU.y*.5,vU.x-vU.y*.5)*2.6,id=floor(q),f=abs(fract(q)-.5);
    vec3 tint=.5+.5*cos(6.28*(hs(vec3(id,5.))*.7+.55+vec3(0.,.33,.67)));
    float lead=smoothstep(.5,.44,max(f.x,f.y));
    A=mix(vec3(.02),tint*tint*.12+.01,lead);
    em=tint*tint*lead*uLamp*1.5;
    Rg=.18;
  } else {
    // whole facade drawn by the shader: used for far blocks and for the towers behind the first row
    float gh=vPq.w;
    vec2 nb=vQ.xy;
    float bw=vPq.y/nb.x, y=vL.y-gh, fh=(vPq.z-gh)/nb.y;
    if(y<0.){
      float un=max(1.,floor(nb.x/2.));
      float cx=(vL.x/vPq.y+.5)*un;
      float f=fract(cx);
      float win=step(.05,f)*step(f,.95)*step(.35,vL.y)*step(vL.y,3.35);
      vec3 sg=.5+.5*cos(6.28*(fract(sd*7.+floor(cx)*.37)+vec3(0.,.33,.67)));
      if(win>.5){
        A=vec3(.012);
        Rg=.06;
        Pane=1.;
        bool lit=true;
        float sw=vPq.y/un;
        em=room(vec3((f-.5)*sw,vL.y,0.),vd,vec2(sw,3.4),5.5,fract(sd*7.7+floor(cx)*.13),lit,true)*mix(.8,.42,uLamp);
      } else {
        A=vC.rgb*.5;
        if(vL.y>3.4&&vL.y<4.25&&f>.06&&f<.94){
          A=sg*.3;
          em=sg*uLamp*1.4*step(.35,fract(f*9.));
        }
      }
      if(gh<1.) A=vC.rgb*.6;
    } else {
      vec2 c=vec2((vL.x/vPq.y+.5)*nb.x,y/fh),id=floor(c),f=fract(c);
      vec2 hw=st<.5?vec2(${WINDOW_HOLE[0]}):st<1.5?vec2(${WINDOW_HOLE[1]}):st<2.5?vec2(${WINDOW_HOLE[2]}):st<3.5?vec2(${WINDOW_HOLE[3]}):vec2(${WINDOW_HOLE[4]});
      vec2 q=(f-vec2(.5,.52))*vec2(bw,fh),h=hw*vec2(bw,fh);
      vec2 ew=fwidth(c);
      float far=smoothstep(.35,.9,max(ew.x,ew.y));
      vec2 e=smoothstep(h+ew*vec2(bw,fh)*.5,h-ew*vec2(bw,fh)*.5,abs(q));
      float win=e.x*e.y;
      vec3 wA;
      vec2 wN;
      float wR,wO;
      wallTex(st,vU,vC.rgb,sd,wA,wN,wR,wO);
      wA*=1.-.3*smoothstep(h.y+.0,h.y+.3,q.y)*step(abs(q.x),h.x+.1)*step(q.y,h.y+.35);
      float s=hs(vec3(id.x,id.y+vQ.z*64.,sd*53.));
      bool lit=uLamp>.01&&isLit(vec3(id.x,id.y+vQ.z*64.,1.),sd)>.5;
      float fr;
      vec3 fc=glassFrame(q,h,st,fr);
      vec3 gA=mix(vec3(.012,.015,.017),fc,fr*(1.-far));
      vec3 rm=room(vec3((f.x-.5)*bw,f.y*fh,0.),vd,vec2(bw,fh),3.6+s*2.,s,lit,false)*(lit?.3*uLamp:1.)*(1.-fr*(1.-far));
      vec3 av=vec3(.5,.36,.22)*.11*uLamp;
      float wF=mix(win,hw.x*hw.y*4.,far);
      A=mix(wA,gA,wF);
      em=mix(rm*win,av*wF+rm*win*.35,far);
      Rg=mix(wR,mix(.05,.45,fr*(1.-far)),wF);
      Nt=wN*(1.-win)+(vec2(s,fract(s*9.))-.5)*.02*win;
      AO=mix(wO,1.,win);
      Pane=win*(1.-fr*(1.-far));
    }
  }
  float up=smoothstep(.5,.9,vWn.y);
  A*=mix(1.,.62,wetF*(mt==${SURFACE_ID.GLASS}||mt==${SURFACE_ID.SHOP}||mt==${SURFACE_ID.SIGN}?0.:up+.45*(1.-up)));
  Rg=mix(Rg,Rg*.45,wetF*(up+.35));
  em+=A*uLamp*vec3(1.,.66,.4)*(.30*exp(-max(vWPos.y-23.,0.)*.11)+.035)*AO;
  diffuseColor.rgb=A;
`;

/**
 * What window glass mirrors by day: the buildings across the street, lit by the real sun, with sky
 * above their roofs. Worked out from the reflected ray, so it slides past as you drive.
 */
export const CITY_PANES = /* glsl */ `
  if(Pane>.01&&uLamp<.99){
    vec3 ray=normalize(vWPos-cameraPosition),side=normalize(vec3(vWn.x,0.,vWn.z)+vec3(1e-4,0.,0.));
    float facing=max(-dot(ray,side),.02);
    ray=reflect(ray,normalize(side+vec3(Nt.x,Nt.y,Nt.x)*.6));
    float away=max(dot(ray,side),.02);
    float reach=min(24./away,70.); // past that, more of the same street
    vec3 hit=vWPos+ray*reach;
    hit.y-=21.; // the streets are this far above the sea
    float along=dot(hit,vec3(-side.z,0.,side.x))/13.,lot=floor(along),pick=hs(vec3(lot,floor(sd*5.),3.));
    vec3 seen=skyLUT(normalize(vec3(ray.x,max(ray.y,.04),ray.z)))*1.15;
    float roof=13.+17.*pick;
    if(hit.y<roof){
      vec3 light=uSunCol*(max(-dot(side,uSun),0.)*.2+.03)*smoothstep(-6.,10.,hit.y)+skyLUT(vec3(0.,1.,0.))*.75;
      vec3 brick=mix(mix(vec3(.34,.13,.09),vec3(.5,.42,.31),step(.35,pick)),vec3(.3,.31,.33),step(.72,pick));
      vec2 cell=abs(fract(vec2(along*4.,hit.y/3.3))-.5);
      float open=step(cell.x,.26)*step(cell.y,.3)*smoothstep(240.,60.,24./away);
      seen=light*mix(brick,vec3(.06,.08,.1),open);
      seen=mix(light*.09,seen,smoothstep(-1.,.6,hit.y)); // street level
    }
    float F=.2+.8*pow(1.-facing,4.);
    reflectedLight.indirectSpecular=mix(reflectedLight.indirectSpecular,seen*F,Pane*(1.-uLamp));
    totalEmissiveRadiance*=1.-F*Pane*(1.-uLamp);
  }
`;

export const CITY_BUMP = /* glsl */ `
  {
    vec3 Tw=normalize(vec3(vWn.z,0.,-vWn.x)+vec3(1e-4,0.,0.));
    if(abs(vWn.y)>.7) Tw=vec3(1.,0.,0.);
    vec3 Bw=cross(vWn,Tw);
    vec3 nw=normalize(vWn+Tw*Nt.x+Bw*Nt.y);
    normal=normalize((viewMatrix*vec4(nw,0.)).xyz);
  }
`;
