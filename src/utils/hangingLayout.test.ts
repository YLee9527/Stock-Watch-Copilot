import { describe, expect, it } from "vitest";
import { hangingLayout } from "./hangingLayout";

describe("hangingLayout", () => {
  it.each([
    [2048, 340, 7], [1280, 340, 7], [800, 300, 12],
    [375, 220, 7], [1920, 340, 1], [1920, 340, 30]
  ])("keeps rotated cards on screen at %ix%i with %i pins", (width, height, count) => {
    const heights = Array.from({ length: count }, (_, i) => [120, 168, 220][i % 3]);
    const margin = Math.min(16, width / 20, height / 20);
    const { placements, sag } = hangingLayout(width, height, heights);
    placements.forEach((p, i) => {
      const pivotX = p.left + p.width - 22;
      const pivotY = p.top + 16;
      const t = pivotX / width;
      expect(pivotY).toBeCloseTo(4 * sag * t * (1 - t));
      for (let wind = -3; wind <= 3; wind += .1) {
        const angle = (p.restAngle + wind) * Math.PI / 180;
        for (const x of [22 - p.width, 22]) {
          for (const y of [-16, heights[i] - 16]) {
            const screenX = pivotX + p.scale * (x * Math.cos(angle) - y * Math.sin(angle));
            const screenY = pivotY + p.scale * (x * Math.sin(angle) + y * Math.cos(angle));
            expect(screenX).toBeGreaterThanOrEqual(margin - .01);
            expect(screenX).toBeLessThanOrEqual(width - margin + .01);
            expect(screenY).toBeGreaterThanOrEqual(margin - .01);
            expect(screenY).toBeLessThanOrEqual(height - margin + .01);
          }
        }
      }
    });
  });

  it("retains full card size when reducing gaps is sufficient", () => {
    const spacious = hangingLayout(2048, 600, Array(7).fill(136));
    const tighter = hangingLayout(1800, 600, Array(7).fill(136));
    expect(spacious.placements.every(p => p.scale === 1)).toBe(true);
    expect(tighter.placements.every(p => p.scale === 1)).toBe(true);
    expect(hangingLayout(375, 220, Array(7).fill(136)).placements[0].scale).toBeLessThan(1);
  });
});
