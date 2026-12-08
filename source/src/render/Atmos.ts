// 0.7.0 (Philip 7 Dec: "add all 10" visual, speed and avalanche ideas): shader additions shared by the snow, the
// scenery and Pema. Three things, all driven by a few uniforms set once a frame:
//  - the avalanche's shadow: a cold blue dusk that spreads down the snow ahead of the front and reaches her first
//  - the air blast: trees, flags, wands and tents bend away from the wave just before it arrives, and flutter in
//    the wind the rest of the time (decor only; the amount per vertex is its `bend` attribute)
//  - sparkle: glints in the snow that twinkle as the camera moves past (snow only)

import * as THREE from 'three';

export const ATMOS = {
  uAvPos: { value: new THREE.Vector3(0, -1e5, 0) },
  uAvFwd: { value: new THREE.Vector3(0, 0, -1) },
  /** How far ahead of the front its shadow reaches (m). */
  uAvReach: { value: 20 },
  /** 0..1: how dark the shadow is. */
  uAvDark: { value: 0 },
  /** 0..1: the air blast ahead of the wave. */
  uBlast: { value: 0 },
  uTime: { value: 0 },
  /** 0 or 1: snow sparkle on. */
  uGlint: { value: 1 },
};

type Kind = 'snow' | 'decor' | 'plain';

const HEAD = `
uniform vec3 uAvPos; uniform vec3 uAvFwd; uniform float uAvReach; uniform float uAvDark; uniform float uBlast; uniform float uTime; uniform float uGlint;
varying vec3 vAtW;
`;

/** Add the shadow (and the blast or the sparkle) to a built-in material. */
export function atmos<M extends THREE.Material>(mat: M, kind: Kind): M {
  mat.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, ATMOS);
    let vs = HEAD + (kind === 'decor' ? 'attribute float bend;\n' : '') + shader.vertexShader;
    let move = '';
    if (kind === 'decor') move = `
      {
        vec3 w0 = (modelMatrix * vec4(transformed, 1.0)).xyz;
        float ahead = dot(w0 - uAvPos, uAvFwd);
        float k = uBlast * (1.0 - smoothstep(4.0, 34.0, ahead)) * step(-8.0, ahead);
        float b = min(bend, 3.0);
        float flick = sin(uTime * 9.0 + w0.x * 0.9 + w0.z * 0.6);
        // calm: a little sway in the wind; blast: bent hard down the run, shaking
        transformed += uAvFwd * (k * b * b * (0.2 + 0.05 * flick));
        transformed.y -= k * b * b * 0.07;
        transformed.xz += vec2(sin(uTime * 5.3 + w0.z * 0.8), cos(uTime * 4.7 + w0.x * 0.8)) * b * (0.012 + k * 0.1);
      }`;
    vs = vs.replace('#include <begin_vertex>', `#include <begin_vertex>${move}`)
      // after skinning, so Pema's model is shaded where she really is
      .replace('#include <project_vertex>', `#include <project_vertex>
      vAtW = (modelMatrix * vec4(transformed, 1.0)).xyz;`);
    shader.vertexShader = vs;
    const glint = kind === 'snow' ? `
      {
        vec2 gc = vAtW.xz * 3.0; vec2 cell = floor(gc);
        float h = fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453);
        float spot = smoothstep(0.26, 0.0, length(fract(gc) - 0.5 + (h - 0.5) * 0.4));
        vec3 view = normalize(vAtW - cameraPosition);
        float tw = smoothstep(0.88, 0.95, fract(h * 37.0 + dot(view, vec3(3.1, 1.7, 2.3)) * 2.0));
        float near = 1.0 - smoothstep(8.0, 40.0, length(vAtW - cameraPosition));
        gl_FragColor.rgb += vec3(1.0, 0.97, 0.88) * (uGlint * spot * tw * near * 1.2);
      }` : '';
    shader.fragmentShader = HEAD + shader.fragmentShader.replace('#include <dithering_fragment>', `#include <dithering_fragment>${glint}
      {
        float ahead = dot(vAtW - uAvPos, uAvFwd);
        float sh = uAvDark * (1.0 - smoothstep(uAvReach * 0.72, uAvReach, ahead));
        gl_FragColor.rgb *= mix(vec3(1.0), vec3(0.52, 0.6, 0.82), sh);
      }`);
  };
  mat.customProgramCacheKey = () => 'atmos-' + kind;
  return mat;
}
