/**
 * Patches three.js materials with terrain shadows, city lights and shared uniforms.
 */
import { GLSL_COMMON, uniforms } from './uniforms.js';

function patchMaterial(mat, key, fn) {
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, uniforms, mat.userData.u || {});
    fn(sh);
  };

  mat.customProgramCacheKey = () => key;
  return mat;
}

// adds vWPos + terrain/cloud sun occlusion to a standard material
export function litMaterial(mat, key, o = {}) {
  return patchMaterial(mat, key, sh => {
    sh.vertexShader = sh.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\n' + GLSL_COMMON + 'varying vec3 vWPos;\n' + (o.vp || ''),
      )
      .replace('#include <beginnormal_vertex>', o.n || '#include <beginnormal_vertex>')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + (o.v || ''))
      .replace(
        '#include <project_vertex>',
        `
          #include <project_vertex>
          {
            vec4 q=vec4(transformed,1.);
          #ifdef USE_INSTANCING
            q=instanceMatrix*q;
          #endif
            vWPos=(modelMatrix*q).xyz;
          }
        ` + (o.v2 || ''),
      );
    sh.fragmentShader = sh.fragmentShader.replace(
      '#include <common>',
      '#include <common>\n' +
        (o.bodywork ? '#define BODYWORK\n' : '') +
        GLSL_COMMON +
        'varying vec3 vWPos;\n#define EXTRA_SUN sunVis(vWPos)\n' +
        (o.fp || ''),
    );
    sh.fragmentShader = sh.fragmentShader.replace(
      '#include <lights_fragment_end>',
      `
        #include <lights_fragment_end>
        {
          vec3 cN=normalize((vec4(normal,0.)*viewMatrix).xyz),cV=normalize(cameraPosition-vWPos);
          float cR=material.roughness;
          vec3 coat=cN;
        #ifdef USE_CLEARCOAT
          coat=normalize((vec4(clearcoatNormal,0.)*viewMatrix).xyz);
        #endif
          Lit lamps=cityLit(vWPos,cN,cV,max(cR,.07),coat);
          reflectedLight.directDiffuse+=lamps.D*material.diffuseColor*.3183;
          reflectedLight.directSpecular+=lamps.S*mix(vec3(1.),diffuseColor.rgb*12.,metalnessFactor*.7);
        #ifdef USE_CLEARCOAT
          reflectedLight.directSpecular+=min(lamps.S2,vec3(8.))*material.clearcoat;
        #endif
        }
      `,
    );
    for (const [a, b] of o.f || []) sh.fragmentShader = sh.fragmentShader.replace(a, b);
  });
}
