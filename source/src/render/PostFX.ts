// 0.7.0: edge blur for Rush and the avalanche's surges. The picture is drawn into a buffer and then onto the screen
// through a zoom blur that grows towards the edges and leaves Pema, in the middle, sharp. Only while it is
// needed: the rest of the time the scene is drawn straight to the screen as before, at no extra cost.

import * as THREE from 'three';

const VERT = `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const FRAG = `
uniform sampler2D tScene; uniform float uAmount; uniform vec2 uCentre; uniform float uAspect;
varying vec2 vUv;
void main() {
  vec2 d = vUv - uCentre;
  float r = length(vec2(d.x * uAspect, d.y));
  float edge = smoothstep(0.18, 0.75, r) * uAmount;
  vec4 c = vec4(0.0);
  for (int i = 0; i < 9; i++) c += texture2D(tScene, vUv - d * (float(i) * 0.008 * edge));
  gl_FragColor = c / 9.0;
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class PostFX {
  private target: THREE.WebGLRenderTarget | null = null;
  private quad: THREE.Mesh;
  private qScene = new THREE.Scene();
  private qCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private mat: THREE.ShaderMaterial;
  private size = new THREE.Vector2();
  /** 0..1: how strong the blur is now. */
  amount = 0;
  /** Off with Settings > Speed effects. */
  enabled = true;
  /** Where the sharp middle is (0..1 across, 0..1 up). */
  readonly centre = new THREE.Vector2(0.5, 0.42);

  constructor(private renderer: THREE.WebGLRenderer) {
    this.mat = new THREE.ShaderMaterial({
      uniforms: { tScene: { value: null }, uAmount: { value: 0 }, uCentre: { value: this.centre }, uAspect: { value: 1 } },
      vertexShader: VERT, fragmentShader: FRAG, depthTest: false, depthWrite: false,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat);
    this.quad.frustumCulled = false;
    this.qScene.add(this.quad);
  }

  private ensure(): THREE.WebGLRenderTarget {
    this.renderer.getDrawingBufferSize(this.size);
    const ext = this.renderer.extensions;
    if (!this.target) {
      const float = ext.has('EXT_color_buffer_float') || ext.has('EXT_color_buffer_half_float');
      this.target = new THREE.WebGLRenderTarget(this.size.x, this.size.y, { type: float ? THREE.HalfFloatType : THREE.UnsignedByteType, samples: 4 });
    } else if (this.target.width !== this.size.x || this.target.height !== this.size.y) this.target.setSize(this.size.x, this.size.y);
    return this.target;
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera): void {
    if (!this.enabled || this.amount < 0.02) { this.renderer.render(scene, camera); return; }
    const t = this.ensure();
    this.renderer.setRenderTarget(t);
    this.renderer.render(scene, camera);
    this.renderer.setRenderTarget(null);
    this.mat.uniforms.tScene.value = t.texture;
    this.mat.uniforms.uAmount.value = Math.min(1, this.amount);
    this.mat.uniforms.uAspect.value = camera.aspect;
    this.renderer.render(this.qScene, this.qCam);
  }
}
