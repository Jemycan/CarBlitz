/**
 * Wheel tracks pressed into snow, sand and soft ground.
 *
 * One texture covers a square around the player and repeats across the world, so moving only means
 * wiping the strip that comes into range. Red is how deep the wheels have pressed, green is what
 * they pushed up at the edges. The ground shaders read it through `trackAt` in uniforms.js.
 */
import * as THREE from 'three';
import { uniforms } from './uniforms.js';
import { TRACK_AREA } from '../world/constants.js';

const RESOLUTION = 2048;
const STEP = TRACK_AREA / 32; // metres the square moves at a time
const MAX_QUADS = 256; // stamped in one frame
const EDGE = 2.1; // width of a stamp compared with the tyre, to leave room for the pushed-up edges

export function makeTracks(renderer) {
  const target = new THREE.WebGLRenderTarget(RESOLUTION, RESOLUTION, {
    format: THREE.RGFormat,
    depthBuffer: false,
    wrapS: THREE.RepeatWrapping,
    wrapT: THREE.RepeatWrapping,
  });
  uniforms.tTrack.value = target.texture;

  const place = new Float32Array(MAX_QUADS * 8);
  const shape = new Float32Array(MAX_QUADS * 12);
  const index = new Uint16Array(MAX_QUADS * 6);
  for (let i = 0; i < MAX_QUADS; i++) {
    index.set(
      [0, 1, 2, 1, 3, 2].map(k => k + i * 4),
      i * 6,
    );
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('place', new THREE.BufferAttribute(place, 2).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('shape', new THREE.BufferAttribute(shape, 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  const material = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.CustomBlending,
    blendEquation: THREE.MaxEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    vertexShader: `
      attribute vec2 place; // position in the texture, 0..1
      attribute vec3 shape; // across -1..1, metres along, depth
      varying vec3 vShape;
      void main(){
        vShape=shape;
        gl_Position=vec4(place*2.-1.,0.,1.);
      }
    `,
    fragmentShader: `
      varying vec3 vShape;
      void main(){
        float x=abs(vShape.x)*${EDGE.toFixed(2)};
        float lug=.82+.18*step(.45,fract(vShape.y*4.2+x*.35));
        float rut=smoothstep(1.12,.8,x)*lug;
        float edge=smoothstep(.95,1.3,x)*smoothstep(${EDGE.toFixed(2)},1.4,x);
        gl_FragColor=vec4(rut*vShape.z,edge*vShape.z,0.,1.);
      }
    `,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(mesh);
  const camera = new THREE.Camera();
  const black = new THREE.Color(0);
  const oldColour = new THREE.Color();

  let quads = 0;
  let along = 0;
  let centre = null;

  /** The texture repeats, so a wheel outside the square would leave its marks next to the player. */
  const isInside = ([x, z]) =>
    centre !== null &&
    Math.abs(x - centre[0] * STEP) < TRACK_AREA / 2 - 2 &&
    Math.abs(z - centre[1] * STEP) < TRACK_AREA / 2 - 2;

  function addQuad(corners, from, to, depth, tileX, tileZ) {
    if (quads === MAX_QUADS) return;
    for (let k = 0; k < 4; k++) {
      const [x, z] = corners[k];
      place.set([x / TRACK_AREA - tileX, z / TRACK_AREA - tileZ], (quads * 4 + k) * 2);
      shape.set([k & 1 ? 1 : -1, k < 2 ? from : to, depth], (quads * 4 + k) * 3);
    }
    quads++;
  }

  /** Empties a band of the texture. `axis` 0 is x, 1 is z; `start` and `size` are in steps. */
  function wipe(axis, start, size) {
    const pixels = RESOLUTION / 32;
    for (let k = 0; k < size; k++) {
      const at = ((((start + k) % 32) + 32) % 32) * pixels;
      if (axis) target.scissor.set(0, at, RESOLUTION, pixels);
      else target.scissor.set(at, 0, pixels, RESOLUTION);
      renderer.setRenderTarget(target);
      renderer.clear(true, false, false);
    }
  }

  function follow(x, z) {
    const next = [Math.round(x / STEP), Math.round(z / STEP)];
    if (centre && next[0] === centre[0] && next[1] === centre[1]) return;
    target.scissorTest = true;
    for (const axis of [0, 1]) {
      const moved = centre ? next[axis] - centre[axis] : 32;
      const count = Math.min(32, Math.abs(moved));
      if (count) wipe(axis, moved > 0 ? next[axis] + 16 - count : next[axis] - 16, count);
    }
    target.scissorTest = false;
    target.scissor.set(0, 0, RESOLUTION, RESOLUTION);
    centre = next;
    uniforms.uTrack.value.set(next[0] * STEP, next[1] * STEP);
  }

  return {
    /**
     * Presses one length of track. `a` and `b` are [x, z] of the wheel's path, `sideA` and `sideB`
     * the unit vectors across it at either end, `width` the tyre's width.
     */
    stamp(a, b, sideA, sideB, width, depth) {
      if (!isInside(a) || !isInside(b)) return;
      const w = (width / 2) * EDGE;
      const corners = [
        [a[0] - sideA[0] * w, a[1] - sideA[1] * w],
        [a[0] + sideA[0] * w, a[1] + sideA[1] * w],
        [b[0] - sideB[0] * w, b[1] - sideB[1] * w],
        [b[0] + sideB[0] * w, b[1] + sideB[1] * w],
      ];
      const from = along;
      along += Math.hypot(b[0] - a[0], b[1] - a[1]);
      // draw it in every copy of the square it touches
      const tiles = axis => {
        const values = corners.map(c => Math.floor(c[axis] / TRACK_AREA));
        return [...new Set(values)];
      };
      for (const tx of tiles(0)) for (const tz of tiles(1)) addQuad(corners, from, along, depth, tx, tz);
      if (along > 500) along -= 500;
    },
    clear() {
      centre = null;
    },
    /** Moves the square with the player and draws everything stamped since the last frame. */
    update(position) {
      const before = renderer.getRenderTarget();
      const alpha = renderer.getClearAlpha();
      const autoClear = renderer.autoClear;
      renderer.getClearColor(oldColour);
      renderer.setClearColor(black, 0);
      renderer.autoClear = false;
      follow(position.x, position.z);
      if (quads) {
        geometry.setDrawRange(0, quads * 6);
        geometry.attributes.place.needsUpdate = geometry.attributes.shape.needsUpdate = true;
        renderer.setRenderTarget(target);
        renderer.render(scene, camera);
        quads = 0;
      }
      renderer.autoClear = autoClear;
      renderer.setClearColor(oldColour, alpha);
      renderer.setRenderTarget(before);
    },
  };
}
