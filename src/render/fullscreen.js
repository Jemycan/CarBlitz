/**
 * Draws a full-screen pass into a render target.
 */
import * as THREE from 'three';

const quadMesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));

quadMesh.frustumCulled = false;

const quadScene = new THREE.Scene();

quadScene.add(quadMesh);

const quadCamera = new THREE.Camera();

export function drawPass(r, mat, rt, layer = 0) {
  quadMesh.material = mat;
  r.setRenderTarget(rt, layer);
  r.render(quadScene, quadCamera);
}

export const FULLSCREEN_VERTEX =
  'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }';
