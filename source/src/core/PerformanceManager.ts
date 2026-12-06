// Performance manager: measures frame time and trims the render resolution
// when the device cannot hold the target frame rate, then restores it when
// there is headroom. Quality presets (shadows, reflections) are set in the
// renderer; this only handles the automatic part.

import type { Renderer } from '../render/Renderer';

export class PerformanceManager {
  fps = 60;
  frameMs = 16.7;
  drawCalls = 0;
  triangles = 0;
  adaptive = true;
  private acc = 0;
  private frames = 0;
  private slowSeconds = 0;
  private fastSeconds = 0;

  constructor(private renderer: Renderer) {}

  /** Call once per rendered frame with the real elapsed time in seconds. */
  frame(dt: number): void {
    this.acc += dt;
    this.frames++;
    if (this.acc < 1) return;
    this.frameMs = (this.acc / this.frames) * 1000;
    this.fps = Math.round(this.frames / this.acc);
    this.acc = 0; this.frames = 0;
    const info = this.renderer.renderer.info.render;
    this.drawCalls = info.calls; this.triangles = info.triangles;
    if (!this.adaptive || document.hidden) return;

    if (this.frameMs > 21) { this.slowSeconds++; this.fastSeconds = 0; }
    else if (this.frameMs < 17.5) { this.fastSeconds++; this.slowSeconds = 0; }
    else { this.slowSeconds = 0; this.fastSeconds = 0; }

    if (this.slowSeconds >= 2) {
      this.renderer.setPixelRatio(this.renderer.pixelRatio - 0.15);
      this.slowSeconds = 0;
    } else if (this.fastSeconds >= 6) {
      this.renderer.setPixelRatio(this.renderer.pixelRatio + 0.1);
      this.fastSeconds = 0;
    }
  }
}
