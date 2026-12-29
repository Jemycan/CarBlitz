/**
 * One person, drawn thousands of times: every body part, hairstyle and garment is in a single
 * mesh, and each instance picks what it wears. Joints bend in the vertex shader.
 */
import * as THREE from 'three';
import { lerp } from '../core/math.js';
import { flattened, mergeParts } from '../render/geometry.js';
import { litMaterial } from '../render/materials.js';

/** Which joint chain moves a vertex. */
const BONE = { TORSO: 0, LEFT_LEG: 1, RIGHT_LEG: 2, LEFT_ARM: 3, RIGHT_ARM: 4, HEAD: 5, SKIRT: 6 };
const PAINT = { TOP: 0, BOTTOM: 1, SKIN: 2, HAIR: 3, DARK: 4, UMBRELLA: 5, BAG: 6, SCREEN: 7 };

/** Optional parts. An instance shows part n when one of its four slots equals n. */
export const HAIR = { SHORT: 10, LONG: 11, BUN: 12, CAP: 13 };
export const OUTFIT = { TROUSERS: 20, SKIRT: 21, COAT: 22 };
export const BAG = { NONE: 30, BACKPACK: 31, SHOULDER: 32 };
export const HELD = { NONE: 0.5, UMBRELLA: 1, PHONE: 2 };

const HIP = 0.9;
const KNEE = 0.48;
const SHOULDER = 1.41;
const ELBOW = 1.14;

/** Per-instance vec4s, in buffer order. */
export const INSTANCE = [
  'iTop', // shirt rgb, walk phase
  'iBottom', // trousers rgb, stride (hip swing in radians)
  'iSkin', // skin rgb, random seed
  'iArms', // right shoulder, right elbow, left shoulder, left elbow (radians forward)
  'iPose', // head turn, head nod, sitting 0..1, limpness 0..1
  'iWear', // hair, outfit, bag, held
];

export function personGeometry(simple) {
  const parts = [];
  const add = (geometry, bone, paint, option = 0) => {
    if (bone === BONE.HEAD) geometry.translate(0, -1.5, 0).scale(1.09, 1.07, 1.09).translate(0, 1.462, 0);
    const g = flattened(geometry);
    const count = g.attributes.position.count;
    const tags = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) tags.set([bone, paint, option], i * 3);
    g.setAttribute('part', new THREE.BufferAttribute(tags, 3));
    g.deleteAttribute('uv');
    g.deleteAttribute('color');
    parts.push(g);
  };
  const ball = (r, across, down, ...arc) => {
    const detail = simple ? 0.55 : 1;
    return new THREE.SphereGeometry(
      r,
      Math.max(5, (across * detail) | 0),
      Math.max(3, (down * detail) | 0),
      ...arc,
    );
  };
  /** An oval tube through rings of [height, half width, half depth, x, z]. */
  const tube = (rings, sides) => {
    const pieces = [];
    for (let i = 0; i < rings.length - 1; i++) {
      const [y0, w0, d0, x0 = 0, z0 = 0] = rings[i];
      const [y1, w1, d1, x1 = 0, z1 = 0] = rings[i + 1];
      const g = new THREE.CylinderGeometry(1, 1, y1 - y0, simple ? 6 : sides, 1, true);
      g.translate(0, (y0 + y1) / 2, 0);
      const p = g.attributes.position;
      const n = g.attributes.normal;
      for (let v = 0; v < p.count; v++) {
        const t = (p.getY(v) - y0) / (y1 - y0);
        const w = lerp(w0, w1, t);
        const d = lerp(d0, d1, t);
        const nx = n.getX(v) / w;
        const nz = n.getZ(v) / d;
        const l = Math.hypot(nx, nz);
        n.setXYZ(v, nx / l, ((w0 + d0 - w1 - d1) / 2 / (y1 - y0)) * 0.8, nz / l);
        p.setX(v, p.getX(v) * w + lerp(x0, x1, t));
        p.setZ(v, p.getZ(v) * d + lerp(z0, z1, t));
      }
      pieces.push(g);
    }
    return pieces;
  };
  const addAll = (list, ...tag) => list.forEach(g => add(g, ...tag));

  // torso, pelvis, neck
  addAll(
    tube(
      [
        [0.9, 0.158, 0.112],
        [1.08, 0.146, 0.102],
        [1.26, 0.178, 0.122, 0, 0.008],
        [1.37, 0.196, 0.112],
        [1.43, 0.168, 0.092],
        [1.47, 0.098, 0.074],
        [1.5, 0.056, 0.056],
      ],
      12,
    ),
    BONE.TORSO,
    PAINT.TOP,
  );
  addAll(
    tube(
      [
        [0.8, 0.15, 0.112],
        [0.92, 0.163, 0.115],
      ],
      12,
    ),
    BONE.TORSO,
    PAINT.BOTTOM,
  );
  addAll(
    tube(
      [
        [1.46, 0.052, 0.054],
        [1.58, 0.048, 0.05, 0, 0.008],
      ],
      8,
    ),
    BONE.HEAD,
    PAINT.SKIN,
  );

  // head and face
  add(ball(0.102, 12, 10).scale(0.86, 1.16, 1).translate(0, 1.665, 0.012), BONE.HEAD, PAINT.SKIN);
  if (!simple) {
    add(
      new THREE.ConeGeometry(0.018, 0.045, 4).rotateX(-0.35).translate(0, 1.655, 0.118),
      BONE.HEAD,
      PAINT.SKIN,
    );
    add(new THREE.BoxGeometry(0.044, 0.008, 0.01).translate(0, 1.605, 0.103), BONE.HEAD, PAINT.HAIR);
    for (const s of [-1, 1]) {
      add(ball(0.0125, 5, 4).translate(s * 0.034, 1.682, 0.103), BONE.HEAD, PAINT.DARK);
      add(
        new THREE.BoxGeometry(0.034, 0.007, 0.01).translate(s * 0.034, 1.705, 0.104),
        BONE.HEAD,
        PAINT.HAIR,
      );
      add(
        ball(0.02, 5, 4)
          .scale(0.5, 1.3, 1)
          .translate(s * 0.089, 1.665, 0.005),
        BONE.HEAD,
        PAINT.SKIN,
      );
    }
  }
  const scalp = () =>
    ball(0.112, 12, 7, 0, 6.3, 0, 1.7).rotateX(-0.42).scale(0.9, 1.12, 1.04).translate(0, 1.68, -0.004);
  add(scalp(), BONE.HEAD, PAINT.HAIR, HAIR.SHORT);
  add(scalp(), BONE.HEAD, PAINT.HAIR, HAIR.LONG);
  addAll(
    tube(
      [
        [1.4, 0.075, 0.03, 0, -0.092],
        [1.56, 0.1, 0.052, 0, -0.062],
        [1.7, 0.094, 0.06, 0, -0.042],
      ],
      10,
    ),
    BONE.HEAD,
    PAINT.HAIR,
    HAIR.LONG,
  );
  add(scalp(), BONE.HEAD, PAINT.HAIR, HAIR.BUN);
  add(ball(0.05, 8, 6).translate(0, 1.765, -0.085), BONE.HEAD, PAINT.HAIR, HAIR.BUN);
  add(
    ball(0.114, 12, 5, 0, 6.3, 0, 1.5).scale(0.92, 1.05, 1.05).translate(0, 1.695, 0),
    BONE.HEAD,
    PAINT.BAG,
    HAIR.CAP,
  );
  add(
    new THREE.CylinderGeometry(0.075, 0.075, 0.012, 10).translate(0, 1.705, 0.095),
    BONE.HEAD,
    PAINT.BAG,
    HAIR.CAP,
  );

  for (const s of [-1, 1]) {
    const leg = s > 0 ? BONE.LEFT_LEG : BONE.RIGHT_LEG;
    const arm = s > 0 ? BONE.LEFT_ARM : BONE.RIGHT_ARM;
    const x = s * 0.086;
    addAll(
      tube(
        [
          [0.07, 0.04, 0.045, x],
          [0.3, 0.052, 0.06, x, -0.012],
          [0.44, 0.052, 0.058, x],
          [0.52, 0.06, 0.066, x],
          [0.72, 0.078, 0.09, x],
          [0.88, 0.084, 0.104, x],
        ],
        9,
      ),
      leg,
      PAINT.BOTTOM,
    );
    // shoe: heel, instep, toe
    add(ball(0.05, 7, 5).scale(0.9, 0.95, 1.35).translate(x, 0.046, -0.012), leg, PAINT.DARK);
    add(ball(0.052, 7, 5).scale(0.92, 0.72, 1.9).translate(x, 0.04, 0.095), leg, PAINT.DARK);

    const a = s * 0.218;
    addAll(
      tube(
        [
          [0.9, 0.032, 0.036, s * 0.25],
          [1.12, 0.041, 0.045, s * 0.24],
          [1.18, 0.044, 0.048, s * 0.236],
          [1.35, 0.051, 0.058, a],
          [1.4, 0.043, 0.05, s * 0.204],
          [1.432, 0.02, 0.028, s * 0.18],
        ],
        8,
      ),
      arm,
      PAINT.TOP,
    );
    add(
      ball(0.04, 7, 6)
        .scale(0.75, 1.5, 1.1)
        .translate(s * 0.252, 0.85, 0.008),
      arm,
      PAINT.SKIN,
    );
  }

  // garments and things carried
  addAll(
    tube(
      [
        [0.52, 0.215, 0.185],
        [0.7, 0.195, 0.16],
        [0.92, 0.166, 0.118],
      ],
      14,
    ),
    BONE.SKIRT,
    PAINT.BOTTOM,
    OUTFIT.SKIRT,
  );
  addAll(
    tube(
      [
        [0.5, 0.21, 0.175],
        [0.78, 0.192, 0.15],
        [0.98, 0.172, 0.128],
        [1.2, 0.19, 0.135],
        [1.4, 0.205, 0.122],
      ],
      14,
    ),
    BONE.SKIRT,
    PAINT.TOP,
    OUTFIT.COAT,
  );
  add(new THREE.BoxGeometry(0.27, 0.36, 0.14).translate(0, 1.23, -0.16), BONE.TORSO, PAINT.BAG, BAG.BACKPACK);
  add(
    new THREE.BoxGeometry(0.19, 0.055, 0.05).translate(0, 1.42, -0.145),
    BONE.TORSO,
    PAINT.DARK,
    BAG.BACKPACK,
  );
  add(
    new THREE.BoxGeometry(0.09, 0.2, 0.26).translate(-0.245, 0.93, -0.02),
    BONE.TORSO,
    PAINT.BAG,
    BAG.SHOULDER,
  );
  add(
    new THREE.BoxGeometry(0.022, 0.6, 0.012).rotateZ(-0.55).translate(-0.09, 1.23, 0.122),
    BONE.TORSO,
    PAINT.DARK,
    BAG.SHOULDER,
  );
  add(
    new THREE.ConeGeometry(0.62, 0.24, 10, 1, true).translate(-0.14, 2.08, 0.2),
    BONE.TORSO,
    PAINT.UMBRELLA,
    HELD.UMBRELLA,
  );
  add(
    new THREE.CylinderGeometry(0.011, 0.011, 0.86, 5).translate(-0.24, 1.72, 0.24),
    BONE.TORSO,
    PAINT.DARK,
    HELD.UMBRELLA,
  );
  add(
    new THREE.BoxGeometry(0.075, 0.15, 0.012).translate(-0.245, 0.79, 0.05),
    BONE.RIGHT_ARM,
    PAINT.DARK,
    HELD.PHONE,
  );
  add(
    new THREE.PlaneGeometry(0.066, 0.138).rotateY(Math.PI).translate(-0.245, 0.79, 0.0425),
    BONE.RIGHT_ARM,
    PAINT.SCREEN,
    HELD.PHONE,
  );
  return mergeParts(parts);
}

export function personMaterial() {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.82, side: THREE.DoubleSide });
  return litMaterial(material, 'person', {
    vp: `
      attribute vec3 part; // bone, paint, option
      ${INSTANCE.map(name => `attribute vec4 ${name};`).join('\n')}
      varying vec3 vPaint;
      varying float vScreen;

      // turns the (up, forward) pair: positive swings a hanging limb forward
      vec2 swing(vec2 yz,float a){
        float c=cos(a),s=sin(a);
        return vec2(c*yz.x+s*yz.y,-s*yz.x+c*yz.y);
      }
      float bend; // total turn applied to this vertex, for its normal

      float standing(){
        return (1.-clamp(iBottom.w*9.,0.,1.))*(1.-iPose.z)*(1.-iPose.w);
      }

      vec3 legPose(vec3 p,float phase){
        float stride=iBottom.w,sit=iPose.z,limp=iPose.w;
        float side=step(1.5,part.x)*2.-1.;
        float hip=stride*(cos(phase)+.18)+sit*1.5;
        float knee=.07+stride*2.1*max(0.,-sin(phase+.35))+sit*1.52;
        // standing still, one leg takes the weight and the other rests bent
        float rest=standing()*step(0.,side*(fract(iSkin.w*53.)-.5));
        hip+=rest*.16;
        knee+=rest*.26;
        hip=mix(hip,.12+.24*side,limp);
        knee=mix(knee,.55+.3*side,limp);
        float ankle=clamp(knee-hip,-.5,.35)*.7*(1.-sit)*(1.-limp);
        float shin=smoothstep(${KNEE + 0.06},${KNEE - 0.06},p.y),foot=smoothstep(.13,.08,p.y);
        p.yz=swing(p.yz-vec2(.08,0.),ankle*foot)+vec2(.08,0.);
        p.yz=swing(p.yz-vec2(${KNEE},0.),-knee*shin)+vec2(${KNEE},0.);
        p.yz=swing(p.yz-vec2(${HIP},0.),hip)+vec2(${HIP},0.);
        bend=hip-knee*shin+ankle*foot;
        return p;
      }

      vec3 armPose(vec3 p,float phase,vec2 pose){
        float free=1.-smoothstep(.15,.5,pose.x+pose.y*.5),stride=iBottom.w,limp=iPose.w;
        float run=smoothstep(.45,.62,stride);
        float shoulder=pose.x+free*stride*.85*cos(phase);
        float elbow=pose.y+free*(.14+stride*.5+run*1.05);
        float side=sign(p.x);
        shoulder=mix(shoulder,-1.85+.55*side,limp);
        elbow=mix(elbow,.5,limp);
        float fore=smoothstep(${ELBOW + 0.05},${ELBOW - 0.05},p.y);
        p.yz=swing(p.yz-vec2(${ELBOW},0.),elbow*fore)+vec2(${ELBOW},0.);
        // raised forearms come in toward the middle of the body
        p.x-=side*smoothstep(.5,1.6,elbow)*fore*(${ELBOW}-min(p.y,${ELBOW})+max(p.z,0.))*.32;
        p.yz=swing(p.yz-vec2(${SHOULDER},0.),shoulder)+vec2(${SHOULDER},0.);
        bend=shoulder+elbow*fore;
        return p;
      }

      vec3 headPose(vec3 p){
        float c=cos(iPose.x),s=sin(iPose.x);
        p.xz=vec2(c*p.x+s*p.z,-s*p.x+c*p.z);
        p.yz=swing(p.yz-vec2(1.54,0.),-iPose.y)+vec2(1.54,0.);
        return p;
      }

      vec3 posed(vec3 p){
        bend=0.;
        float phase=iTop.w,stride=iBottom.w;
        bool shown=part.z<.4||abs(part.z-iWear.x)<.1||abs(part.z-iWear.y)<.1||abs(part.z-iWear.z)<.1||abs(part.z-iWear.w)<.1;
        if(!shown) return vec3(0.,1.,0.);
        float width=.9+.24*fract(iSkin.w*17.3);
        if(part.x>.5&&part.x<2.5) p=legPose(p,phase+step(1.5,part.x)*3.14159);
        else if(part.x>2.5&&part.x<4.5) p=armPose(p,phase+step(part.x,3.5)*3.14159,part.x>3.5?iArms.xy:iArms.zw);
        else if(part.x>4.5&&part.x<5.5) p=headPose(p);
        else if(part.x>5.5){
          // cloth follows the thighs, front and back
          float low=smoothstep(.95,.5,p.y);
          p.z*=1.+low*stride*.75;
          p.yz=mix(p.yz,swing(p.yz-vec2(${HIP},0.),iPose.z*1.4)+vec2(${HIP},0.),low);
        }
        if(part.x<.5||part.x>2.5){
          float high=smoothstep(.9,1.35,p.y);
          float twist=high*stride*.22*cos(phase);
          p.xz+=vec2(p.z,-p.x)*twist;
          p.z+=max(0.,p.y-.9)*(stride*.1+smoothstep(.4,.65,stride)*.16);
        }
        if(part.x<4.5||part.x>5.5) p.x*=width;
        // slow shifts of weight, and breathing
        float sway=uTime*(.5+.3*fract(iSkin.w*29.))+iSkin.w*60.;
        p.x+=standing()*(.022*sin(sway)+.012*sin(sway*2.3))*smoothstep(.1,.95,p.y);
        p.z*=1.+.025*sin(sway*3.)*smoothstep(1.05,1.25,p.y)*smoothstep(1.45,1.35,p.y);
        // the hips sink as the legs part, so the standing foot stays on the ground
        p.y-=${HIP}*(1.-cos(stride*abs(cos(phase))))*.92*(1.-iPose.w)+iPose.z*.42;
        return p;
      }
    `,
    n: `
      vec3 posedPosition=posed(position);
      vec3 objectNormal=normal;
      objectNormal.yz=swing(objectNormal.yz,bend);
    `,
    v: `
      transformed=posedPosition;
      float seed=iSkin.w;
      float hue=fract(seed*91.7);
      vec3 hair=hue>.86?vec3(.32,.3,.28):hue>.7?vec3(.3,.17,.06):hue>.6?vec3(.2,.05,.02):hue>.32?vec3(.05,.028,.014):vec3(.012,.01,.009);
      vec3 bag=fract(seed*37.1)>.5?iBottom.rgb*.6+.015:mix(vec3(.16,.05,.03),vec3(.03,.06,.12),fract(seed*7.7));
      vPaint=part.y<.5?iTop.rgb:part.y<1.5?iBottom.rgb:part.y<2.5?iSkin.rgb:part.y<3.5?hair:part.y<4.5?vec3(.018):part.y<5.5?mix(vec3(.02,.025,.03),iTop.bgr,step(.5,hue)):bag;
      vScreen=step(6.5,part.y);
    `,
    fp: 'varying vec3 vPaint; varying float vScreen;',
    f: [
      [
        '#include <map_fragment>',
        `
          {
            float far=distance(vWPos,cameraPosition);
            if(far>90.&&fract(52.9829*fract(dot(floor(gl_FragCoord.xy),vec2(.06711,.00584))))<(far-90.)/18.) discard;
          }
          diffuseColor.rgb=vPaint*(.85+.3*texture(tNoise,vWPos.xz*3.+vWPos.y*4.).r);
        `,
      ],
      [
        '#include <aomap_fragment>',
        'reflectedLight.indirectDiffuse*=.85; totalEmissiveRadiance+=vScreen*vec3(.35,.5,.7);',
      ],
    ],
  });
}
