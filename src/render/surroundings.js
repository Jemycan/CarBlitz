/**
 * What the bodywork of the cars mirrors: the sky, hills and buildings around the player, drawn into
 * a small cube. One side is drawn every fourth frame, all six from the same spot, so there are no
 * seams. The shader slides the picture along as the car moves on, and fades to the next one.
 */
import * as THREE from 'three';
import { uniforms } from './uniforms.js';
import { drawEverything } from './visibility.js';

const LAYER = 2;
const SEEN = /^(terrain|citykit|road|pave|tree|imp)$/; // materials worth mirroring
const SIDES = 6;
const NEAR = 0.6;
const FAR = 3000;
const ABOVE = 0.9; // metres over the ground the picture is taken from
const LOST = 45; // metres from where it was taken that a picture stops being any use

const isWorthSeeing = object =>
  object.isMesh && !object.material.length && SEEN.test(object.material.customProgramCacheKey?.() || '');

export class Surroundings {
  constructor() {
    this.size = 0;
    this.side = 0;
    this.taken = 0; // finished pictures since the last jump
    this.at = new THREE.Vector3();
  }

  /** Call once everything is in the scene. */
  include(scene, ...others) {
    scene.traverse(object => isWorthSeeing(object) && object.layers.enable(LAYER));
    for (const object of others) object.layers.enable(LAYER);
  }

  /** Size of a side in pixels, or 0 for none. */
  setSize(size) {
    if (size === this.size) return;
    this.size = size;
    this.targets?.forEach(target => target.dispose());
    this.targets = null;
    this.restart();
    if (!size) return;
    this.targets = [0, 1, 2].map(
      () =>
        new THREE.WebGLCubeRenderTarget(size, {
          type: THREE.UnsignedInt101111Type,
          format: THREE.RGBFormat,
          minFilter: THREE.LinearMipmapLinearFilter,
          generateMipmaps: true,
        }),
    );
    this.rig = new THREE.CubeCamera(NEAR, FAR, this.targets[0]);
    this.rig.coordinateSystem = THREE.WebGLCoordinateSystem;
    this.rig.updateCoordinateSystem();
    for (const camera of this.rig.children) camera.layers.set(LAYER);
    uniforms.tAroundNew.value = uniforms.tAroundOld.value = this.targets[2].texture;
  }

  restart() {
    this.side = 0;
    this.taken = 0;
    uniforms.uAround.value = 0;
  }

  /** Draws the next side. `position` is the car's. */
  update(renderer, scene, position) {
    if (!this.targets) return;
    if (this.at.distanceTo(position) > LOST) this.restart();
    if (this.side === 0) {
      this.at.copy(position);
      this.at.y += ABOVE;
      this.rig.position.copy(this.at);
      this.rig.updateMatrixWorld(true);
    }
    const target = this.targets[this.taken % this.targets.length];
    target.texture.generateMipmaps = this.side === SIDES - 1;
    this.draw(renderer, scene, target);
    this.side++;
    uniforms.uAroundFade.value = this.taken > 1 ? this.side / SIDES : 1;
    if (this.side === SIDES) this.show(target);
  }

  /** The finished picture fades in over the last one while the next is drawn. */
  show({ texture }) {
    this.side = 0;
    this.taken++;
    const { tAroundNew, tAroundOld, uAroundNew, uAroundOld, uAround, uAroundFade } = uniforms;
    tAroundOld.value = this.taken > 1 ? tAroundNew.value : texture;
    uAroundOld.value.copy(this.taken > 1 ? uAroundNew.value : this.at);
    tAroundNew.value = texture;
    uAroundNew.value.copy(this.at);
    uAroundFade.value = this.taken > 1 ? 0 : 1;
    uAround.value = 1;
  }

  draw(renderer, scene, target) {
    const { shadowMap } = renderer;
    const { autoUpdate, needsUpdate } = shadowMap;
    const wet = uniforms.uRef.value;
    shadowMap.autoUpdate = shadowMap.needsUpdate = false;
    uniforms.uMir.value = 1;
    uniforms.uRef.value = 0;
    drawEverything(true);
    renderer.setRenderTarget(target, this.side);
    renderer.render(scene, this.rig.children[this.side]);
    drawEverything(false);
    uniforms.uMir.value = 0;
    uniforms.uRef.value = wet;
    Object.assign(shadowMap, { autoUpdate, needsUpdate });
  }
}
