/**
 * Hidden cash cases and roadside speed cameras.
 */
import * as THREE from 'three';
import { REWARDS } from '../config/rewards.js';
import { vec3 } from '../core/dom.js';
import { seededRandom } from '../core/math.js';
import { save, writeSave } from '../core/save.js';
import { game } from './state.js';
import { toast } from '../ui/toast.js';
import { terrainHeight } from '../world/heightfield.js';
import { obstaclesAt } from '../world/obstacles.js';
import { inJumpLane } from '../world/ramps.js';
import { roadById, roads } from '../world/road-network.js';

// cash cases hidden around the island, and speed cameras on the open roads
const CASE_COUNT = 40;

const cashCases = [];

const speedCameras = [];

let caseMesh;

let beamMesh;

export function makeCollectibles() {
  const rnd = seededRandom(606);
  const rs = roads.filter(r => r.n > 200);

  let i = 0;
  while (cashCases.length < CASE_COUNT && i++ < 4000) {
    const r = rs[(rnd() * rs.length) | 0];
    const k = (rnd() * r.n) | 0;
    const off = (r.hw + 5 + rnd() * rnd() * 70) * (rnd() < 0.5 ? -1 : 1);
    const x = r.x[k] + r.tz[k] * off;
    const z = r.z[k] - r.tx[k] * off;
    const h = terrainHeight(x, z);
    const sl = Math.hypot(terrainHeight(x + 3, z) - h, terrainHeight(x, z + 3) - h) / 3;

    if (
      h < 3 ||
      sl > 0.4 ||
      (Math.abs(x) < 300 && Math.abs(z) < 260) ||
      inJumpLane(x, z) ||
      cashCases.some(q => Math.hypot(q.x - x, q.z - z) < 160) ||
      (obstaclesAt(x, z) || []).some(o => Math.hypot(o.x - x, o.z - z) < 4)
    ) {
      continue;
    }

    cashCases.push({ x, z, y: h });
  }

  const g = new THREE.BoxGeometry(0.95, 0.62, 0.3);
  const m = new THREE.MeshStandardMaterial({
    color: '#c9a24a',
    metalness: 0.9,
    roughness: 0.28,
    emissive: '#ff9d1e',
    emissiveIntensity: 0.35,
  });

  caseMesh = new THREE.InstancedMesh(g, m, CASE_COUNT);
  caseMesh.castShadow = true;
  const bg = new THREE.CylinderGeometry(0.35, 0.5, 26, 10, 1, true).translate(0, 13, 0);
  const bm = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    vertexShader: `
          varying float h;
          void main(){
            h=position.y/26.;
            gl_Position=projectionMatrix*viewMatrix*instanceMatrix*vec4(position,1.);
          }
        `,
    fragmentShader: 'varying float h; void main(){ gl_FragColor=vec4(vec3(1.,.62,.12)*pow(1.-h,2.)*.5,1.); }',
  });

  beamMesh = new THREE.InstancedMesh(bg, bm, CASE_COUNT);
  for (const q of [caseMesh, beamMesh]) {
    q.frustumCulled = false;
    game.scene.add(q);
  }

  for (const [id, f] of [
    ['highway', 0.12],
    ['highway', 0.36],
    ['highway', 0.6],
    ['highway', 0.85],
    ['ns', 0.2],
    ['ew', 0.25],
    ['ew', 0.8],
    ['pass', 0.35],
  ]) {
    const r = roadById[id];
    const k = (r.n * f) | 0;
    const o = r.hw + 1.6;
    const x = r.x[k] + r.tz[k] * o;
    const z = r.z[k] - r.tx[k] * o;

    speedCameras.push({
      x: r.x[k],
      z: r.z[k],
      tx: r.tx[k],
      tz: r.tz[k],
      hw: r.hw,
      id: speedCameras.length,
      last: 0,
    });
    const G = new THREE.Group();
    const mt = new THREE.MeshStandardMaterial({ color: '#d9c21a', roughness: 0.5 });

    const dk = new THREE.MeshStandardMaterial({ color: '#16181b', roughness: 0.4 });

    const p = new THREE.Mesh(new THREE.BoxGeometry(0.14, 3, 0.14).translate(0, 1.5, 0), dk);
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.75, 0.5).translate(0, 3.1, 0), mt);
    const l = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 0.06).translate(0, 3.15, 0.27), dk);

    G.add(p, b, l);
    G.position.set(x, terrainHeight(x, z) - 0.1, z);
    G.rotation.y = Math.atan2(-r.tx[k], -r.tz[k]);
    G.traverse(q => (q.castShadow = true));
    game.scene.add(G);
  }
}

const tempMatrix = new THREE.Matrix4();

const tempQuat = new THREE.Quaternion();

const UNIT_SCALE = vec3(1, 1, 1);

const tempPosition = vec3();

const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);

export function updateCollectibles(t, on) {
  const far = 1e9;
  cashCases.forEach((c, i) => {
    const d = Math.hypot(c.x - game.player.v.p.x, c.z - game.player.v.p.z);
    const gone = save.got.includes(i);

    if (gone) {
      caseMesh.setMatrixAt(i, HIDDEN);
      beamMesh.setMatrixAt(i, HIDDEN);
      return;
    }

    tempMatrix.compose(
      tempPosition.set(c.x, c.y + 1.05 + Math.sin(t * 2 + i) * 0.12, c.z),
      tempQuat.setFromAxisAngle(vec3(0, 1, 0), t * 1.4 + i),
      UNIT_SCALE,
    );
    caseMesh.setMatrixAt(i, tempMatrix);
    beamMesh.setMatrixAt(i, tempMatrix.makeTranslation(c.x, c.y, c.z));
    if (on && d < 2.9 && Math.abs(game.player.v.p.y - c.y) < 4) {
      save.got.push(i);
      const n = save.got.length;
      const all = n === CASE_COUNT;

      save.cr += REWARDS.cashCase + (all ? REWARDS.allCashCases : 0);
      writeSave();
      game.sound.chime([784, 988, 1319]);
      toast(
        all
          ? `All ${CASE_COUNT} cash cases found. ${REWARDS.allCashCases.toLocaleString()} CR bonus!`
          : `Cash case ${n} of ${CASE_COUNT}. ${REWARDS.cashCase.toLocaleString()} CR.`,
        3,
      );
    }
  });
  caseMesh.instanceMatrix.needsUpdate = beamMesh.instanceMatrix.needsUpdate = true;
  if (on) {
    for (const c of speedCameras) {
      const dx = game.player.v.p.x - c.x;
      const dz = game.player.v.p.z - c.z;
      const a = dx * c.tx + dz * c.tz;
      const s = Math.sign(a) || 1;

      if (
        dx * dx + dz * dz < 900 &&
        Math.abs(dx * c.tz - dz * c.tx) < c.hw + 3 &&
        c.side &&
        s !== c.side &&
        t - c.last > 4 &&
        game.player.v.speed > 12
      ) {
        c.last = t;
        const k = game.player.v.speed * (save.unit === 'mph' ? 2.23694 : 3.6);
        const b = (save.trap ||= {})[c.id] || 0;

        game.flash = 0.35;
        game.sound.chime([1568]);
        const { base, perMetrePerSecond } = REWARDS.speedCamera;
        if (game.player.v.speed > b) {
          const r = Math.round((base + (game.player.v.speed - b) * perMetrePerSecond) / 10) * 10;
          save.trap[c.id] = game.player.v.speed;
          save.cr += r;
          writeSave();
          toast(`Speed camera: ${k | 0} ${save.unit}. New best, ${r.toLocaleString()} CR.`, 3);
        } else toast(`Speed camera: ${k | 0} ${save.unit}`, 2);
      }

      c.side = s;
    }
  }
}
