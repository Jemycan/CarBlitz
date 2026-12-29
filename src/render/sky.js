/**
 * Physically based sky (Rayleigh + Mie + ozone LUT), clouds, sun/moon light, image based lighting, terrain-scale shadows.
 */
import * as THREE from 'three';
import { SunLight } from 'three/addons/lights/SunLight.js';
import { clamp, lerp, smoothstep } from '../core/math.js';
import { FULLSCREEN_VERTEX, drawPass } from './fullscreen.js';
import { SunShadow } from './shadow.js';
import { GLSL_COMMON, uniforms } from './uniforms.js';

const ATMOSPHERE_FRAGMENT = /* glsl */ `
  varying vec2 vUv;
  uniform vec3 S;
  uniform float cl,dark;
  const vec3 bR=vec3(5.8e-6,13.5e-6,33.1e-6), bO=vec3(.65e-6,1.88e-6,.085e-6);
  const float bM=5.e-6, Re=6.36e6, Ra=6.44e6;
  vec2 sph(vec3 o,vec3 d,float r){
    float b=dot(o,d),c=dot(o,o)-r*r,h=b*b-c;
    if(h<0.)return vec2(-1.);
    h=sqrt(h);
    return vec2(-b-h,-b+h);
  }
  vec3 dens(vec3 p){
    float h=length(p)-Re;
    return vec3(exp(-h/8000.),exp(-h/1200.),max(0.,1.-abs(h-25000.)/15000.));
  }
  vec3 ext(vec3 od){
    return exp(-(bR*od.x+vec3(bM*1.1)*od.y+bO*od.z));
  }
  void main(){
    float a=(vUv.x-.5)*6.2831853, v=(vUv.y-.5)*2., y=v*abs(v);
    vec3 d=vec3(cos(a)*sqrt(1.-y*y),y,sin(a)*sqrt(1.-y*y));
    float g=d.y;
    d.y=abs(d.y)+.002;
    d=normalize(d);
    vec3 o=vec3(0.,Re+200.,0.);
    float T=sph(o,d,Ra).y, dt=T/20.;
    vec3 od=vec3(0.),sR=vec3(0.),sM=vec3(0.),ms=vec3(0.);
    for(int i=0;i<20;i++){
      vec3 p=o+d*(float(i)+.5)*dt,q=dens(p)*dt;
      od+=q;
      vec2 e=sph(p,S,Re-3000.);
      float vis=e.x>0.?0.:1.;
      float L=sph(p,S,Ra).y/6.;
      vec3 ol=vec3(0.);
      for(int j=0;j<6;j++) ol+=dens(p+S*(float(j)+.5)*L)*L;
      vec3 t=ext(od+ol)*vis;
      sR+=t*q.x;
      sM+=t*q.y;
      ms+=ext(od)*(q.x*bR+q.y*bM)*exp(-ol.y*bM)*smoothstep(-.14,.25,S.y);
    }
    float mu=dot(d,S),k=.78;
    float pR=.0596831*(1.+mu*mu),pM=.1193662*((1.-k*k)*(1.+mu*mu))/((2.+k*k)*pow(1.+k*k-2.*k*mu,1.5));
    vec3 c=22.*(sR*bR*pR+sM*bM*pM)+ms*vec3(.9,1.05,1.25)*.9;
    c+=mix(vec3(.0065,.0105,.022),vec3(.017,.027,.05),dark)*(1.-.6*d.y); // airglow and moonlit haze
    float l=dot(c,vec3(.3,.5,.2));
    c=mix(c,vec3(l)*vec3(.92,.98,1.05)*.85,cl);
    if(g<0.) c*=mix(1.,.55,smoothstep(0.,-.3,g));
    gl_FragColor=vec4(c,1.);
  }
`;

/** Brightness of the full moon. Real moonlight would be far too dark to drive by. */
const MOONLIGHT = 0.95;

/** Height of the sun at which the moon takes over as the light that casts shadows. */
const MOONRISE = -0.035;

/** Extra light while the sun is just out of sight: how far eyes adjust, and how much the sky gives. */
const TWILIGHT = { exposure: 0.35, skylight: 1.5 };

/** How far the clock or the clouds move before the sky is painted again. */
const SKY_STEP = { hours: 0.05, cloud: 0.02 };

const CLOUD_GLSL = /* glsl */ `
  float cden(vec2 p,float th){
    float a=texture(tNoise,p/5200.+uTime*.0012).r, b=texture(tNoise,p/1300.+uTime*.0016).g, c=texture(tNoise,p/420.-uTime*.002).g;
    float e=texture(tNoise,p/137.+vec2(.3,.7)).r;
    return smoothstep(th,th+.3,a+.35*(b-.5)+.17*(c-.5)+.09*(e-.5));
  }
  vec4 clouds(vec3 d){
    if(d.y<.015) return vec4(0.);
    float th=.78-uCloud*.55;
    vec3 L=uSunCol;
    float a=0.,lit=0.,w=0.;
    float jt=fract(52.9829189*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715)))+uTime*7.3);
    for(int i=0;i<5;i++){
      float hh=900.+(float(i)+jt)*34.;
      vec2 p=d.xz/(d.y+.03)*hh;
      float q=cden(p,th+abs(float(i)-1.5)*.045);
      vec2 s=uSun.xz/max(uSun.y,.25);
      float o=cden(p+s*130.,th)+cden(p+s*330.,th);
      float t=q*.5*(1.-a);
      a+=t;
      lit+=t*exp(-o*1.25-float(4-i)*.12);
      w+=t;
    }
    lit/=max(w,.001);
    float mu=max(dot(d,uSun),0.);
    vec3 amb=skyLUT(vec3(d.x*.3,.8,d.z*.3))*1.15+skyLUT(normalize(vec3(d.x,.12,d.z)))*.55;
    vec3 c=amb*(.55+.45*lit)+L*lit*(.23+.9*pow(mu,14.)*(1.-a*.6)+.08*mu);
    return vec4(c,a*smoothstep(.015,.16,d.y));
  }
`;

const SUN_CUTOFF = 0.02;

/*
 * Behind full cloud there is no sun to speak of. Skipping it, and the shadow look-ups that come with
 * it, saves about 3 ms a frame at full screen in the rain.
 */
{
  const chunk = THREE.ShaderChunk.lights_fragment_begin;
  const [from, to] = ['getSunLightInfo( sunLight, directLight );', 'RE_Direct( directLight,'];
  const start = chunk.indexOf(from);
  const end = chunk.indexOf(';', chunk.indexOf(to, start)) + 1;
  if (start > 0 && end > start) {
    THREE.ShaderChunk.lights_fragment_begin =
      chunk.slice(0, start) +
      `if ( max( sunLight.color.r, max( sunLight.color.g, sunLight.color.b ) ) > ${SUN_CUTOFF} ) {` +
      chunk.slice(start, end) +
      '}' +
      chunk.slice(end);
  }
}

export class Sky {
  constructor(r, scene) {
    this.r = r;
    this.scene = scene;
    const o = { type: THREE.HalfFloatType, depthBuffer: false, wrapS: THREE.RepeatWrapping };

    this.lut = new THREE.WebGLRenderTarget(256, 128, o);
    uniforms.tSky.value = this.lut.texture;
    this.am = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERTEX,
      fragmentShader: ATMOSPHERE_FRAGMENT,
      uniforms: { S: { value: new THREE.Vector3() }, cl: { value: 0 }, dark: { value: 0 } },
      depthTest: false,
    });
    this.vis = new THREE.WebGLRenderTarget(1024, 1024, { depthBuffer: false, format: THREE.RedFormat });
    uniforms.tVis.value = this.vis.texture;
    this.vm = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERTEX,
      fragmentShader:
        GLSL_COMMON +
        `
          varying vec2 vUv;
          void main(){
            vec2 p=(vUv-.5)*SIZE;
            float h=hAt(p)+1.5, v=1.;
            vec3 d=uSun;
            float t=14.;
            for(int i=0;i<56;i++){
              float y=h+d.y*t;
              if(y>640.)break;
              v=min(v,.5+(y-hAt(p+d.xz*t))/(t*.022+2.));
              t*=1.085;
            }
            gl_FragColor=vec4(smoothstep(0.,1.,clamp(v,0.,1.)),0.,0.,1.);
          }
        `,
      uniforms,
      depthTest: false,
    });
    this.mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: { ...uniforms, uDisc: { value: 1 } },
      vertexShader: `
          varying vec3 vD;
          void main(){
            vD=position;
            vec4 p=projectionMatrix*vec4(mat3(modelViewMatrix)*position,1.);
            gl_Position=p.xyww;
          }
        `,
      fragmentShader:
        GLSL_COMMON +
        CLOUD_GLSL +
        `
          varying vec3 vD;
          uniform float uDisc;
          float hs(vec3 p){
            p=fract(p*.1031);
            p+=dot(p,p.zyx+31.32);
            return fract((p.x+p.y)*p.z);
          }
          void main(){
            vec3 d=normalize(vD);
            vec3 c=skyLUT(d);
            vec4 k=clouds(d);
            float mu=dot(d,uSun);
            if(uNight>.01&&uCloud<.8){
              vec3 q=d*190.;
              vec3 i=floor(q);
              float s=hs(i);
              float st=smoothstep(.9975,1.,s)*smoothstep(.55,.1,length(fract(q)-.5));
              c+=st*uNight*vec3(.8,.9,1.)*.7*smoothstep(0.,.2,d.y);
              c+=uNight*vec3(.02,.022,.035)*smoothstep(.45,.8,texture(tNoise,d.xz*.6+d.y*.4).r)*smoothstep(0.,.3,d.y);
            }
            c+=uDisc*uSunCol*(smoothstep(.99985,.99995,mu)*mix(40.,9.,uNight)+.35*pow(max(mu,0.),900.)+.05*pow(max(mu,0.),60.))*smoothstep(-.02,.01,d.y);
            c=mix(c,k.rgb,k.a);
            gl_FragColor=vec4(c,1.);
          }
        `,
    });
    this.dome = new THREE.Mesh(new THREE.IcosahedronGeometry(10, 3), this.mat);
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -1;
    this.dome.layers.enable(1);
    scene.add(this.dome);
    this.envScene = new THREE.Scene();
    const ed = new THREE.Mesh(
      new THREE.IcosahedronGeometry(10, 4),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        uniforms: { ...uniforms, uG: { value: new THREE.Color() } },
        vertexShader: `
            varying vec3 vD;
            void main(){
              vD=position;
              gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
            }
          `,
        fragmentShader:
          GLSL_COMMON +
          CLOUD_GLSL +
          `
            varying vec3 vD;
            uniform vec3 uG;
            void main(){
              vec3 d=normalize(vD);
              vec3 c=skyLUT(d);
              vec4 k=clouds(d);
              c=mix(c,k.rgb,k.a);
              float hz=.03+.05*textureLod(tNoise,vec2(atan(d.z,d.x)*.4775,.3),0.).r;
              c=mix(uG,c,smoothstep(hz-.02,hz+.015,d.y));
              gl_FragColor=vec4(c,1.);
            }
          `,
      }),
    );

    this.envG = ed.material.uniforms.uG.value;
    this.envScene.add(ed);
    this.pm = new THREE.PMREMGenerator(r);
    this.sun = new SunLight(0xffffff, 3);
    this.sun.shadow = new SunShadow();
    this.sun.castShadow = true;
    this.sun.layers.enable(1);
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.camera.far = 170;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.05;
    this.sun.shadow.radius = 1.6;
    scene.add(this.sun);
    this.time = 9.5;
    this.cloud = 0.4;
    this.last = -99;
    this.lastC = -1;
    this.exposure = 1;
    this.sunlight = new THREE.Color(); // sun or moon, before the town drowns it out
  }
  /** `town` is 1 in the middle of the city, where street lights drown out the moon. */
  shine(town) {
    const colour = uniforms.uSunCol.value.copy(this.sunlight).multiplyScalar(1 - town * this.night);
    this.sun.color.copy(colour);
    // hidden by cloud or drowned out: no shadows to draw
    this.sunless = Math.max(colour.r, colour.g, colour.b) < SUN_CUTOFF;
    if (this.sunless) this.sun.color.setScalar(0); // tells the shaders to leave the sun out
  }
  /** Every frame: where the sun is and how bright. The painted sky and its reflections follow in steps. */
  update(cam, force) {
    this.dome.position.copy(cam.position);
    this.moveSun();
    if (
      force ||
      Math.abs(this.time - this.last) >= SKY_STEP.hours ||
      Math.abs(this.cloud - this.lastC) >= SKY_STEP.cloud
    ) {
      this.paint();
    }
  }
  moveSun() {
    const angle = ((this.time - 6) / 12) * Math.PI;
    const up = Math.sin(angle);
    const sun = this.am.uniforms.S.value;
    // rises east, sets west
    sun.set(Math.cos(angle) * 0.9, up * 0.9, 0.45 * Math.max(0.3, Math.abs(up)) + 0.1).normalize();
    const height = sun.y;
    const night = smoothstep(0.02, -0.12, height);
    const over = smoothstep(0.6, 0.95, this.cloud);

    // how much air the light crosses on its way here, which is what turns it red
    const degrees = 93.9 - Math.acos(clamp(height, -1, 1)) * 57.3;
    const air = 1 / (Math.max(height, 0) + 0.15 * Math.pow(Math.max(degrees, 0.5), -1.253));
    const colour = this.sunlight;
    const direction = uniforms.uSun.value;
    if (height < MOONRISE) {
      direction.set(-0.45, 0.62, 0.5).normalize();
      const moon = MOONLIGHT * smoothstep(MOONRISE, MOONRISE - 0.08, height) * (1 - over);
      colour.setRGB(0.55 * moon, 0.72 * moon, 1.05 * moon);
    } else {
      const strength = 7 * smoothstep(MOONRISE, 0.06, height) * (1 - over);
      const through = blue => Math.exp(-blue * air) * strength;
      colour.setRGB(through(0.046), through(0.108), through(0.265));
      direction.copy(sun).setY(Math.max(height, 0.035)).normalize();
    }

    uniforms.uNight.value = this.night = night;
    uniforms.uCloud.value = this.cloud;
    this.over = over;
    this.sun.position.copy(direction);
    this.sun.intensity = 1;
    // Between sunset and moonrise only the sky gives light, and eyes open up to make the most of it.
    this.twilight = smoothstep(-0.16, -0.03, height) * smoothstep(0.12, 0.0, height);
    const clearDay = lerp(1.0, 1.6, smoothstep(0.35, 0.02, height));
    this.exposure =
      lerp(clearDay, 2.7, night) *
      lerp(1, 1.25, over * (1 - night)) *
      (1 + TWILIGHT.exposure * this.twilight);
    this.scene.environmentIntensity =
      lerp(lerp(1.12, 1, night), lerp(1.6, 1.25, night), over) * (1 + TWILIGHT.skylight * this.twilight); // overcast light comes from everywhere
  }
  /** Redraws the sky, the hills' shadows and the light the sky casts on everything. */
  paint() {
    this.last = this.time;
    this.lastC = this.cloud;
    this.am.uniforms.cl.value = this.over * 0.85;
    this.am.uniforms.dark.value = this.night;
    drawPass(this.r, this.am, this.lut);
    drawPass(this.r, this.vm, this.vis);
    const c = this.sunlight;
    const bounce = Math.max(0.02, uniforms.uSun.value.y) * 0.16;
    this.envG.setRGB(c.r * bounce + 0.012, c.g * bounce + 0.014, c.b * bounce + 0.012);
    const e = this.pm.fromScene(this.envScene, 0, 0.1, 100, { size: 128 });

    if (this.env) this.env.dispose();
    this.env = e;
    this.scene.environment = e.texture;
    this.r.setRenderTarget(null);
  }
}
