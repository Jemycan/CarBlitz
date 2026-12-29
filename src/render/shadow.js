/**
 * Two-cascade sun shadow. The near cascade is drawn every frame, the far one every fourth (sooner if the view swings away).
 */
import * as THREE from 'three';
import { SunLightShadow } from 'three/addons/lights/SunLightShadow.js';

const centre = new THREE.Vector3();

const direction = new THREE.Vector3();

const inverse = new THREE.Quaternion();

export class SunShadow extends SunLightShadow {
  constructor() {
    super();
    this.frame = 0; // set by the loop, so shadows and the wet-road mirror never land on the same frame
    this.far1 = new THREE.Matrix4();
    this.vp = new THREE.Vector3(1e9);
    this.vd = new THREE.Vector3();
    this.full = true;
    this.view = null;
    this.sd = new THREE.Vector3();
  }
  getViewportCount() {
    if (!this.view || !this.draw) return 2;
    this.view.getWorldDirection(direction);
    this.full =
      this.frame % 4 === 0 ||
      this.w !== this.map?.width ||
      direction.dot(this.vd) < 0.985 ||
      this.view.position.distanceToSquared(this.vp) > 20;
    if (this.full) {
      this.vd.copy(direction);
      this.vp.copy(this.view.position);
      this.w = this.map?.width;
    }

    return this.full ? 2 : 1;
  }
  updateMatrices(light, cam) {
    if (cam === undefined) return;
    super.updateMatrices(light, cam);
    const res = this.mapSize.x;
    for (let i = 0; i < 2; i++) {
      const s = this._cameras[i];
      const R = Math.ceil(s.right * (i ? 1.12 : 1.015) * 4) / 4;
      const t = (2 * R) / (res * (1 - 2 * Math.min(0.25, (Math.ceil(this.radius) + 1) / res)));

      inverse.copy(s.quaternion).invert();
      centre.copy(s.position).applyQuaternion(inverse);
      centre.x = Math.round(centre.x / t) * t;
      centre.y = Math.round(centre.y / t) * t;
      s.position.copy(centre.applyQuaternion(s.quaternion));
      s.left = s.bottom = -R;
      s.right = s.top = R;
      s.updateProjectionMatrix();
      s.updateMatrixWorld();
      this._updateMatrix(s, this._matrices[i], this._frustums[i], this._viewports[i]);
    }

    if (!this.map) return;
    if (this.full) this.far1.copy(this._matrices[1]);
    else this._matrices[1].copy(this.far1);
    this.map.scissorTest = !this.full;
    this.map.scissor.set(0, 0, this.mapSize.x, this.mapSize.y);
  }
}
