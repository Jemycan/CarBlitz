/**
 * Fuel stations: canopy, pumps, shop and price sign, built once and placed at every site.
 */
import * as THREE from 'three';
import { FUEL } from '../config/fuel.js';
import { boxPart, cylinderPart, mergeParts, vertexColorMaterial } from '../render/geometry.js';
import { addLight } from '../render/lights.js';
import { litMaterial } from '../render/materials.js';
import { uniforms } from '../render/uniforms.js';
import { FORECOURT, fuelStations } from '../world/fuel-stations.js';
import { addObstacle } from '../world/obstacles.js';

/*
 * Everything is laid out in the station's own frame: +Z faces the road, X runs along it.
 */
const CANOPY = { width: 20, depth: 9, height: 5.1, z: 2 };
const SHOP = { width: 15, depth: 5, height: 3.8, z: -7.6 };
const PUMPS = [
  [-5, CANOPY.z],
  [5, CANOPY.z],
];
const SIGN = { x: 17.5, z: 9.2 };

const PINK = '#e0246c';
const WHITE = '#eef0f1';

export function makeFuelStations(scene) {
  const solid = structure();
  const paint = vertexColorMaterial({ roughness: 0.55, metalness: 0.1 });
  const slab = litMaterial(
    new THREE.MeshStandardMaterial({ map: concreteTexture(), roughness: 0.9 }),
    'forecourt',
  );
  const glow = glowMaterial();
  for (const s of fuelStations) {
    const group = new THREE.Group();
    const yaw = Math.atan2(-s.ox, -s.oz);
    const slope = s.grade * (Math.cos(yaw) * s.tx - Math.sin(yaw) * s.tz);
    group.position.set(s.x, s.y, s.z);
    group.rotation.set(0, yaw, Math.atan(slope), 'YXZ');
    const { halfLength, halfDepth } = FORECOURT;
    const base = new THREE.BoxGeometry(halfLength * 2, 0.5, halfDepth * 2).translate(0, -0.245, 0);
    group.add(new THREE.Mesh(base, slab), new THREE.Mesh(solid, paint), new THREE.Mesh(litPanels(), glow));
    group.add(...signFaces());
    group.traverse(o => {
      o.castShadow = o.material !== slab && o.material !== glow;
      o.receiveShadow = true;
    });
    scene.add(group);
    group.updateMatrixWorld(true);
    addCollision(group, yaw);
    addLamps(group);
  }
}

function structure() {
  const { width, depth, height, z } = CANOPY;
  const parts = [
    boxPart(width, 0.55, depth, 0, height + 0.3, z, WHITE),
    boxPart(width + 0.1, 0.22, depth + 0.1, 0, height + 0.3, z, PINK),
    // shop: walls, roof edge, window frames
    boxPart(SHOP.width, SHOP.height, SHOP.depth, 0, SHOP.height / 2, SHOP.z, '#d9dcdd'),
    boxPart(SHOP.width + 0.3, 0.5, SHOP.depth + 0.3, 0, SHOP.height, SHOP.z, '#23272d'),
    boxPart(SHOP.width - 0.8, 2.5, 0.1, 0, 1.55, SHOP.z + SHOP.depth / 2, '#23272d'),
    // price sign
    boxPart(2.6, 6.4, 0.42, SIGN.x, 3.2, SIGN.z, '#23272d'),
    boxPart(2.62, 0.3, 0.44, SIGN.x, 0.5, SIGN.z, PINK),
  ];
  for (const [x, pz] of PUMPS) {
    parts.push(
      boxPart(5.6, 0.18, 1.3, x, 0.09, pz, '#a9adb0'),
      boxPart(0.42, height, 0.42, x, height / 2, pz, WHITE),
      boxPart(0.3, 0.9, 1.1, x - 2.65, 0.55, pz, '#ffc21a'),
      boxPart(0.3, 0.9, 1.1, x + 2.65, 0.55, pz, '#ffc21a'),
    );
    for (const side of [-1.35, 1.35]) {
      parts.push(
        boxPart(0.95, 1.75, 0.6, x + side, 1.05, pz, WHITE),
        boxPart(0.97, 0.3, 0.62, x + side, 1.86, pz, PINK),
        boxPart(0.7, 0.42, 0.64, x + side, 1.42, pz, '#11151a'),
        cylinderPart(0.035, 0.035, 1, 6, x + side + 0.55, 1.05, pz + 0.2, '#15181c'),
        boxPart(0.1, 0.26, 0.2, x + side + 0.54, 1.5, pz + 0.2, '#15181c'),
      );
    }
  }
  return mergeParts(parts);
}

/** Lamps under the canopy and the lit shop front. */
function litPanels() {
  const parts = [boxPart(SHOP.width - 1, 2.2, 0.06, 0, 1.6, SHOP.z + SHOP.depth / 2 + 0.06, '#ffdca8')];
  for (const x of [-7.5, -2.5, 2.5, 7.5]) {
    for (const z of [-1.8, 1.8]) {
      parts.push(boxPart(1.5, 0.05, 0.5, x, CANOPY.height + 0.01, CANOPY.z + z, '#ffffff'));
    }
  }
  return mergeParts(parts);
}

function glowMaterial() {
  return new THREE.ShaderMaterial({
    uniforms,
    vertexShader: `
      attribute vec3 color;
      varying vec3 vColour;
      varying vec3 vPlace;
      void main(){
        vColour=color;
        vPlace=position;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }
    `,
    fragmentShader: `
      uniform float uLamp;
      varying vec3 vColour, vPlace;
      void main(){
        bool shop=vPlace.y<4.;
        vec3 c=vColour*mix(shop?.12:.7,shop?1.2:7.,uLamp);
        if(shop){
          // shelves of goods behind glass, divided by frames
          vec2 cell=floor(vPlace.xy*vec2(5.,2.6));
          float pick=fract(sin(dot(cell,vec2(12.98,78.2)))*43758.5);
          vec3 goods=.3+.35*cos(6.283*(pick+vec3(0.,.33,.67)));
          c*=mix(vec3(1.),goods,step(.18,fract(vPlace.y*2.6))*.75);
          c*=step(.04,fract(vPlace.x/2.33+.5));
        }
        gl_FragColor=vec4(c,1.);
      }
    `,
  });
}

let signMaterial;

function signFaces() {
  signMaterial ||= makeSignMaterial();
  return [0, Math.PI].map(turn => {
    const face = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 5.2), signMaterial);
    face.position.set(SIGN.x, 3.55, SIGN.z);
    face.rotation.y = turn;
    face.translateZ(0.23);
    return face;
  });
}

function makeSignMaterial() {
  const map = drawTexture(256, 580, (g, w, h) => {
    g.fillStyle = '#14181d';
    g.fillRect(0, 0, w, h);
    g.fillStyle = PINK;
    g.fillRect(0, 0, w, 230);
    g.textAlign = 'center';
    g.fillStyle = '#fff';
    const font = (px, style = 'italic 900') =>
      (g.font = `${style} ${px}px "Avenir Next Condensed","Arial Narrow",sans-serif`);
    font(88);
    g.fillText('BLITZ', w / 2, 110);
    font(74);
    g.fillText('FUEL', w / 2, 186);
    font(34, '700');
    g.fillText('CR per litre', w / 2, 300);
    font(190);
    g.fillStyle = '#ffd23c';
    g.fillText(FUEL.price, w / 2, 480);
  });
  const m = new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: '#ffffff', roughness: 0.4 });
  m.onBeforeRender = () => (m.emissiveIntensity = 0.12 + uniforms.uNight.value * 0.9);
  return litMaterial(m, 'fuel sign');
}

/** Concrete bays with joints, oil stains and a painted border. */
function concreteTexture() {
  return drawTexture(1024, 536, (g, w, h) => {
    g.fillStyle = '#8d8f8e';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 9000; i++) {
      const shade = 120 + Math.random() * 60;
      g.fillStyle = `rgba(${shade},${shade},${shade - 4},.35)`;
      g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 3, 1 + Math.random() * 2);
    }
    for (let i = 0; i < 26; i++) {
      const [x, y, r] = [Math.random() * w, Math.random() * h, 8 + Math.random() * 34];
      const stain = g.createRadialGradient(x, y, 0, x, y, r);
      stain.addColorStop(0, 'rgba(30,30,32,.32)');
      stain.addColorStop(1, 'rgba(30,30,32,0)');
      g.fillStyle = stain;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    g.strokeStyle = 'rgba(50,52,54,.7)';
    g.lineWidth = 2;
    for (let x = 0; x <= w; x += w / 8) g.strokeRect(x, -4, 0.1, h + 8);
    for (let y = 0; y <= h; y += h / 4) g.strokeRect(-4, y, w + 8, 0.1);
  });
}

function drawTexture(width, height, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d'), width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function addCollision(group, yaw) {
  const at = (x, z) => new THREE.Vector3(x, 0, z).applyMatrix4(group.matrixWorld);
  const box = (x, z, a, b, tall) => {
    const p = at(x, z);
    addObstacle({ t: 2, x: p.x, z: p.z, a, b, c: Math.cos(yaw), s: Math.sin(yaw), y: p.y + tall });
  };
  box(0, SHOP.z, SHOP.width / 2, SHOP.depth / 2, SHOP.height);
  box(SIGN.x, SIGN.z, 1.3, 0.25, 6);
  for (const [x, z] of PUMPS) box(x, z, 2.8, 0.55, 5);
}

function addLamps(group) {
  for (const x of [-6, 0, 6]) {
    const p = new THREE.Vector3(x, CANOPY.height - 0.1, CANOPY.z).applyMatrix4(group.matrixWorld);
    addLight(p.x, p.y, p.z, 24, [44, 46, 48], 1);
  }
}
