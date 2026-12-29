/**
 * Driving line: the racing line painted on the track, wide into a corner, tight at the apex and wide
 * out. It stays put wherever the car goes. Blue means keep your foot in, yellow means lift, red means
 * brake; the colours use the player's own car and speed, upgrades included.
 *
 * It is drawn over the finished picture at the full output resolution, so its edges stay sharp
 * whatever the graphics level, and works out for itself what stands in front of it.
 */
import * as THREE from 'three';
import { clamp, lerp } from '../core/math.js';
import { save } from '../core/save.js';
import { game } from '../game/state.js';
import { GLSL_COMMON, GLSL_FRONT, uniforms } from '../render/uniforms.js';
import { pointOnRoad } from '../world/road-network.js';

const SAMPLES = 340;
const SPACING = 1; // metres; samples sit at fixed places on the track, so the line never swims
const BEHIND = 12; // metres of line left behind the car
const FADE = [90, 12]; // samples over which the far and near ends fade
const ARROWS = 6; // metres from one arrow to the next
const HALF_WIDTH = 0.75;
const COMFORT = 0.93; // share of the car's limit the colours are based on
const TYPICAL_PULL = 3.2; // m/s2, for guessing how fast you will be when you get there

export function makeDrivingLine(scene) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SAMPLES * 6), 3));
  geometry.setAttribute('info', new THREE.BufferAttribute(new Float32Array(SAMPLES * 8), 4));
  const index = [];
  for (let i = 0; i < SAMPLES - 1; i++) {
    const a = i * 2;
    index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  geometry.setIndex(index);
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    depthTest: false,
    uniforms: { ...uniforms },
    vertexShader: `
      attribute vec4 info; // brake demand, opacity, side -1..1, metres along
      varying vec4 vInfo;
      varying float vAway;
      varying vec2 vLens;
      void main(){
        vInfo=info;
        vec4 seen=viewMatrix*vec4(position,1.);
        vAway=-seen.z;
        vLens=vec2(projectionMatrix[2].z,projectionMatrix[3].z);
        gl_Position=projectionMatrix*seen;
      }
    `,
    fragmentShader:
      GLSL_COMMON +
      GLSL_FRONT +
      `
        varying vec4 vInfo;
        varying float vAway;
        varying vec2 vLens;
        // metres to the scene behind this pixel; the depth picture is smaller, so blend its pixels
        float sceneAway(){
          vec2 size=vec2(textureSize(tDepth,0)),at=gl_FragCoord.xy/uFront.xy*size-.5;
          ivec2 c=ivec2(floor(at)),most=ivec2(size)-1;
          vec2 f=fract(at);
          float a=texelFetch(tDepth,clamp(c,ivec2(0),most),0).r,b=texelFetch(tDepth,clamp(c+ivec2(1,0),ivec2(0),most),0).r;
          float d=texelFetch(tDepth,clamp(c+ivec2(0,1),ivec2(0),most),0).r,e=texelFetch(tDepth,clamp(c+1,ivec2(0),most),0).r;
          return vLens.y/(mix(mix(a,b,f.x),mix(d,e,f.x),f.y)*2.-1.+vLens.x);
        }
        void main(){
          // far off, a few centimetres of road surface are many metres along the line of sight
          float slack=.22+vAway*vAway*.0014+fwidth(vAway)*1.6;
          float clear=1.-smoothstep(slack,slack*1.8,vAway-sceneAway());
          float side=abs(vInfo.z),soft=fwidth(vInfo.z);
          vec3 go=vec3(.12,.55,1.),lift=vec3(1.,.8,.1),brake=vec3(1.,.16,.12);
          vec3 colour=mix(mix(go,lift,smoothstep(.05,.45,vInfo.x)),brake,smoothstep(.5,.95,vInfo.x));
          // solid chevrons between two thin rails, over a faint band
          float saw=fract(vInfo.w/${ARROWS.toFixed(1)}+side*.2);
          float step1=clamp(fwidth(vInfo.w)/${ARROWS.toFixed(1)}+soft*.2,.002,.5);
          float arrow=smoothstep(0.,step1,saw)*smoothstep(.34+step1,.34,saw)*smoothstep(.74+soft,.74,side);
          float rail=smoothstep(.86-soft,.86,side)*smoothstep(1.,1.-soft,side);
          float band=smoothstep(1.,1.-soft,side);
          float alpha=max(max(band*.2,arrow*.8),rail*.85)*vInfo.y*clear;
          if(alpha<.01) discard;
          gl_FragColor=vec4(mix(colour,vec3(1.),.12*arrow),alpha);
        }
      `,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 2.8;
  mesh.visible = false;
  scene.add(mesh);
  return mesh;
}

export function updateDrivingLine() {
  const { race, playerDriver: driver, lineMesh: mesh } = game;
  const racing = game.mode === 'race' || game.mode === 'count';
  mesh.visible = !!(+save.line && race && racing && driver && !race.done);
  if (!mesh.visible) return;

  const { R, speeds } = driver;
  const v = game.player.v;
  const position = mesh.geometry.attributes.position;
  const info = mesh.geometry.attributes.info;
  const here = driver.i * R.step + driver.along;
  const first = Math.floor((here - BEHIND) / SPACING);
  const wholeArrows = (Math.round(R.len / ARROWS) * ARROWS) / R.len; // so they meet up at the start line
  let last = pointOnRoad(R, (first - 1) * SPACING, offsetAt(driver, (first - 1) * SPACING));
  for (let q = 0; q < SAMPLES; q++) {
    const s = (first + q) * SPACING;
    const d = s - here;
    const f = s / R.step;
    const i = Math.floor(f);
    const t = f - i;
    const point = pointOnRoad(R, s, offsetAt(driver, s));
    const dx = point.x - last.x;
    const dz = point.z - last.z;
    const l = Math.hypot(dx, dz) || 1;
    const arriving = Math.min(v.c.top, Math.sqrt(v.speed * v.speed + 2 * TYPICAL_PULL * clamp(d, 0, 60)));
    const allowed = lerp(speeds[R.w(i)], speeds[R.w(i + 1)], t) * COMFORT;
    const demand = clamp((arriving - allowed * 0.97) / (allowed * 0.16));
    const offTrack = !R.closed && (s < 4 || s > R.len - 4);
    const opacity = offTrack ? 0 : clamp((SAMPLES - 1 - q) / FADE[0]) * clamp(q / FADE[1]);
    for (const side of [0, 1]) {
      const w = (side ? 1 : -1) * HALF_WIDTH;
      position.setXYZ(q * 2 + side, point.x + (dz / l) * w, point.y + 0.09, point.z - (dx / l) * w);
      info.setXYZW(q * 2 + side, demand, opacity, side ? 1 : -1, s * wholeArrows);
    }
    last = point;
  }
  position.needsUpdate = true;
  info.needsUpdate = true;
}

/** Metres left of the centre line that the racing line runs at, `s` metres along: a smooth curve. */
function offsetAt({ R, line }, s) {
  const f = s / R.step;
  const i = Math.floor(f);
  const t = f - i;
  const [a, b, c, d] = [-1, 0, 1, 2].map(k => line.offset[R.w(i + k)]);
  return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
}
