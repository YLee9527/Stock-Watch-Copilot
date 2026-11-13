const WIDTH = 250;
const PIVOT_X = WIDTH - 22;
const PIVOT_Y = 16;
const radians = Math.PI / 180;

export type HangingPlacement = {
  left: number;
  top: number;
  width: number;
  scale: number;
  restAngle: number;
  ropeAngle: number;
};

// Include all corner extrema across the whole wind animation, not just its rest angle.
function bounds(height: number) {
  const restAngle = Math.atan2(22 - WIDTH / 2, height / 2 - PIVOT_Y) / radians;
  const low = (restAngle - 3) * radians;
  const high = (restAngle + 3) * radians;
  const points: { x: number; y: number }[] = [];
  for (const x of [-PIVOT_X, WIDTH - PIVOT_X]) {
    for (const y of [-PIVOT_Y, height - PIVOT_Y]) {
      const angles = [low, high];
      for (let k = -4; k <= 4; k++) {
        const angle = k * Math.PI / 2 - Math.atan2(y, x);
        if (angle >= low && angle <= high) angles.push(angle);
      }
      for (const angle of angles) points.push({
        x: x * Math.cos(angle) - y * Math.sin(angle),
        y: x * Math.sin(angle) + y * Math.cos(angle)
      });
    }
  }
  return {
    restAngle,
    minX: Math.min(...points.map(p => p.x)), maxX: Math.max(...points.map(p => p.x)),
    minY: Math.min(...points.map(p => p.y)), maxY: Math.max(...points.map(p => p.y))
  };
}

export function hangingLayout(width: number, height: number, heights: number[]) {
  width = Math.max(1, width);
  height = Math.max(1, height);
  const margin = Math.min(16, width / 20, height / 20);
  const cards = heights.map(bounds);
  const totalWidth = cards.reduce((sum, card) => sum + card.maxX - card.minX, 0);
  const availableWidth = width - margin * 2;
  const maxScale = Math.min(1, availableWidth / Math.max(1, totalWidth));
  function arrange(scale: number) {
    // Consume spare space with gaps first; scale only after those gaps reach zero.
    const gap = cards.length > 1 ? Math.min(24, Math.max(0,
      (availableWidth - totalWidth * scale) / (cards.length - 1))) : 0;
    let cursor = (width - totalWidth * scale - gap * Math.max(0, cards.length - 1)) / 2;
    const pivots = cards.map(card => {
      const pivot = cursor - card.minX * scale;
      cursor += (card.maxX - card.minX) * scale + gap;
      return pivot;
    });
    let sag = Math.min(64, height / 4);
    cards.forEach((card, i) => {
      const t = pivots[i] / width;
      sag = Math.max(sag, (margin - card.minY * scale) / Math.max(.0001, 4 * t * (1 - t)));
    });
    const placements = cards.map((card, i) => {
      const t = pivots[i] / width;
      return {
        left: pivots[i] - PIVOT_X,
        top: 4 * sag * t * (1 - t) - PIVOT_Y,
        width: WIDTH, scale, restAngle: card.restAngle,
        ropeAngle: Math.atan(4 * sag * (1 - 2 * t) / width) / radians
      };
    });
    const fits = placements.every((p, i) =>
      p.top + PIVOT_Y + cards[i].maxY * scale <= height - margin);
    return { placements, sag, fits };
  }
  let result = arrange(maxScale);
  if (!result.fits) {
    let low = 0, high = maxScale;
    for (let i = 0; i < 32; i++) {
      const mid = (low + high) / 2;
      if (arrange(mid).fits) low = mid;
      else high = mid;
    }
    result = arrange(low);
  }
  return result;
}
