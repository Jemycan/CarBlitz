/**
 * Replay clip: the last few seconds, rendered again off the clock.
 */
import * as THREE from 'three';
import { byId, show, vec3 } from '../core/dom.js';
import { lerp } from '../core/math.js';
import { save } from '../core/save.js';
import { updateCamera } from '../game/camera.js';
import { tick } from '../game/loop.js';
import { setMode } from '../game/modes.js';
import { resize } from '../game/settings.js';
import { game } from '../game/state.js';
import { uniforms } from '../render/uniforms.js';
import { recordVideo } from './recorder.js';
import { toast } from '../ui/toast.js';
import { terrainHeight } from '../world/heightfield.js';
import { updateVisibility } from '../render/visibility.js';

let clipUrl;

export async function recordClip() {
  if (game.clipBusy || game.history.length < 45) {
    toast('Drive for a few seconds first.');
    return;
  }

  game.sound.start();
  const h = game.history.slice(-240);
  const h0 = game.history[game.history.length - 1];
  const back = game.race ? 'race' : 'free';
  const live = game.cars.map(c => c.v.snap());
  const lw = game.traffic.snapshot();
  const T0 = uniforms.uTime.value;
  const sc = game.post.scale;

  setMode('replay');
  show('over', 1);
  show('clip', 1);
  show('cv', 0);
  show('cs', 0);
  byId('cx').textContent = 'Cancel';
  byId('ct').textContent =
    'Rendering each frame eight times for real motion blur. This takes about a minute.';
  game.clipBusy = true;
  game.clipStop = false;
  game.effects.clear();
  const w = save.q === 'ultra' ? 1920 : 1280;
  const H9 = (w * 9) / 16;
  const fps = 30;
  const subs = 8;
  const n = h.length - 2;
  const pr = game.renderer.getPixelRatio();
  const tq = new THREE.Quaternion();
  const pA = vec3();
  const SH = [
    [-5.6, 1.5, 1.0, 46, 3, 0.5],
    [4.6, -2.3, 0.55, 40, 0, 0.35],
    [-0.4, 2.9, 0.35, 52, 3.2, 0.35],
    [-7.5, -0.6, 2.3, 50, 6, 0.6],
  ];

  let blob;
  let msg = '';
  try {
    game.renderer.setPixelRatio(1);
    game.renderer.setSize(w, H9, false);
    game.camera.aspect = 16 / 9;
    game.post.scale = 1;
    game.post.setSize(w, H9);
    game.post.has = 0;
    blob = await recordVideo({
      canvas: game.renderer.domElement,
      w,
      h: H9,
      frames: n,
      fps,
      subs,
      stopped: () => game.clipStop,
      progress: k => (byId('cb').firstChild.style.width = k * 100 + '%'),
      draw(i, s) {
        const f = (s / subs) * 0.5;
        const a = h[i];
        const b = h[i + 1];

        game.cars.forEach((c, k) => {
          const A = a.cars[k];
          const B = b.cars[k];

          c.v.restore(A);
          if (A[0].distanceTo(B[0]) < 8) {
            c.v.p.lerp(B[0], f);
            c.v.q.slerp(tq.copy(B[1]), f);
          }

          c.v.steer = lerp(A[6], B[6], f);
          c.v.W.forEach((q, j) => {
            q.spin = lerp(A[7][j], B[7][j], f);
            q.off = lerp(A[8][j], B[8][j], f);
          });
          c.v.brk = A[9];
          c.v.in.h = 0;
          c.v.basis();
        });
        game.traffic.restore(a.world, b.world, f);
        const dt = 0.5 / fps / subs;
        uniforms.uTime.value = lerp(a.clock, b.clock, f) - dt;
        game.stepRemainder = 0;
        const S = SH[((i / 72) | 0) % SH.length];
        const v = game.player.v;
        const y = Math.atan2(v.fwd.x, v.fwd.z);
        const cs = Math.cos(y);
        const sn = Math.sin(y);
        const up = v.p.y - v.c.hcg;
        const L = v.c.L / 2.27;

        pA.set(v.p.x + sn * S[0] * L + cs * S[1], up + S[2], v.p.z + cs * S[0] * L - sn * S[1]);
        pA.y = Math.max(pA.y, terrainHeight(pA.x, pA.z) + 0.3);
        game.fixedCamera = { p: pA.toArray(), t: [v.p.x + sn * S[4], up + S[5], v.p.z + cs * S[4]], f: S[3] };
        if (i % 72 === 0 && !s) {
          updateCamera(0);
          game.city.update(game.camera);
          game.scatter.update(game.camera);
          updateVisibility(game.camera, true);
          game.terrain.update(game.camera.position);
          game.renderer.shadowMap.needsUpdate = true;
        }

        game.subFrame = [s, subs];
        game.shadowFrame = s ? 1 : 3;
        tick(dt);
      },
    });
    if (!blob) msg = 'Cancelled.';
  } catch (e) {
    msg = e.message;
  }

  game.subFrame = null;
  game.fixedCamera = null;
  game.clipBusy = false;
  game.cars.forEach((c, i) => {
    c.v.restore(live[i]);
    c.v.steer = live[i][6];
  });
  game.traffic.restore(lw);
  uniforms.uTime.value = T0;
  game.renderer.setPixelRatio(pr);
  game.post.scale = sc;
  resize();
  game.post.has = 0;
  game.previousMode = back;
  if (game.clipStop) {
    setMode('pause');
    return;
  }

  byId('ct').textContent =
    msg ||
    `${(n / fps).toFixed(1)} seconds, ${w} by ${H9}, ${(blob.size / 1e6).toFixed(1)} MB. The video has no sound.`;
  byId('cx').textContent = 'Close';
  if (blob) {
    if (clipUrl) URL.revokeObjectURL(clipUrl);
    clipUrl = URL.createObjectURL(blob);
    byId('cv').src = clipUrl;
    byId('cs').href = clipUrl;
    show('cv', 1);
    show('cs', 1);
    byId('cv')
      .play()
      .catch(() => {});
  }
}
