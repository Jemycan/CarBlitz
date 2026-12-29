/**
 * The sea.
 */
import * as THREE from 'three';
import { GLSL_COMMON, uniforms } from './uniforms.js';

export function makeWater(scene) {
  const m = new THREE.ShaderMaterial({
    transparent: true,
    uniforms: { ...uniforms },
    vertexShader: `
        varying vec3 vP;
        void main(){
          vP=(modelMatrix*vec4(position,1.)).xyz;
          gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.);
        }
      `,
    fragmentShader:
      GLSL_COMMON +
      `
        varying vec3 vP;
        vec2 wn(vec2 p,float s,vec2 v){
          return texture(tNrm,vec3(p/s+v*uTime,8.)).xy*2.-1.;
        }
        void main(){
          vec3 V=cameraPosition-vP;
          float D=length(V);
          V/=D;
          vec2 p=vP.xz;
          vec2 e=abs(p);
          float dep=max(e.x,e.y)<SIZE*.5-8.?-hAt(p):34.;
          if(dep<-.25) discard;
          float fd=1.-smoothstep(150.,2600.,D)*.8;
          vec2 n=wn(p,17.,vec2(.014,.01))*.5+wn(p.yx,43.,vec2(-.007,.006))*.6+wn(p,5.3,vec2(-.03,.036))*.35*(1.-smoothstep(40.,260.,D));
          vec3 N=normalize(vec3(n.x*.3*fd,1.,n.y*.3*fd));
          float F=.02+.98*pow(1.-max(dot(N,V),0.),5.);
          F=min(F,.9);
          vec3 r=reflect(-V,N);
          r.y=abs(r.y)+.01;
          vec3 sk=skyLUT(normalize(r));
          float vis=sunVis(vP);
          float k=1.-exp(-max(dep,0.)*.16);
          vec3 body=mix(vec3(.055,.27,.25),vec3(.004,.035,.06),k)*(uSunCol*max(uSun.y,.06)*.3*vis+skyLUT(vec3(0.,1.,0.))*1.3);
          vec3 c=mix(body,sk,F);
          vec3 h=normalize(V+uSun);
          float a=mix(.05,.12,smoothstep(100.,2500.,D));
          float nh=max(dot(N,h),0.);
          float d=nh*nh*(a*a*a*a-1.)+1.;
          c+=uSunCol*vis*min(a*a*a*a/(3.14*d*d),60.)*F*.6;
          float sh=dep*.55+(texture(tNoise,p/23.+uTime*.01).g-.5)*1.1;
          float wv=sin(uTime*.9-dep*1.9+texture(tNoise,p/90.).r*9.);
          float fo=smoothstep(.75,.1,sh)+smoothstep(.72,1.,wv)*smoothstep(3.4,.5,dep)*.7;
          fo*=smoothstep(.32,.7,texture(tNoise,p/4.7+n*.05).g+.12);
          c=mix(c,(uSunCol*max(uSun.y,.05)*.26*vis+skyLUT(vec3(0.,1.,0.)))*.9,clamp(fo,0.,1.)*(1.-smoothstep(200.,900.,D)*.6));
          float al=clamp(smoothstep(-.25,.35,dep)*(.55+k)+F+fo*.6,0.,1.);
          gl_FragColor=vec4(c,al);
        }
      `,
  });

  const g = new THREE.RingGeometry(1, 14000, 48, 6).rotateX(-Math.PI / 2);
  const w = new THREE.Mesh(g, m);
  w.frustumCulled = false;
  w.renderOrder = 3;
  w.scale.setScalar(1);
  scene.add(w);
  return {
    update(c) {
      w.position.set(Math.round(c.x / 8) * 8, 0, Math.round(c.z / 8) * 8);
    },
  };
}
