export type ChartDrawTool = "cursor" | "trend" | "level" | "box" | "measure" | "text";
export type ChartAnchor = { time: string; price: number };
export type ChartDrawing = {
  id: string;
  kind: Exclude<ChartDrawTool, "cursor">;
  start: ChartAnchor;
  end?: ChartAnchor;
  text?: string;
};

const kinds = new Set(["trend", "level", "box", "measure", "text"]);

function validAnchor(value: ChartAnchor | undefined) {
  return typeof value?.time === "string" && Number.isFinite(value.price);
}

export function readChartDrawings(key: string): ChartDrawing[] {
  try {
    const entries: ChartDrawing[] = JSON.parse(window.localStorage.getItem(key) ?? "[]");
    if (!Array.isArray(entries)) return [];
    return entries.filter(item => item && typeof item.id === "string" && kinds.has(item.kind)
      && validAnchor(item.start) && (item.end === undefined || validAnchor(item.end))
      && (item.text === undefined || typeof item.text === "string"));
  } catch {
    return [];
  }
}

export function writeChartDrawings(key: string, drawings: ChartDrawing[]) {
  try {
    if (drawings.length) window.localStorage.setItem(key, JSON.stringify(drawings));
    else window.localStorage.removeItem(key);
  } catch {
    // A storage restriction does not prevent drawing within the open chart.
  }
}

export function ChartDrawingShape({ drawing, xAt, yAt, barIndex, left, right, selected, preview, onPointerDown }: {
  drawing: ChartDrawing;
  xAt: (time: string) => number | null;
  yAt: (price: number) => number;
  barIndex: (time: string) => number | undefined;
  left: number;
  right: number;
  selected?: boolean;
  preview?: boolean;
  onPointerDown?: React.PointerEventHandler<SVGGElement>;
}) {
  const x1 = xAt(drawing.start.time);
  const y1 = yAt(drawing.start.price);
  if (drawing.kind !== "level" && x1 === null) return null;
  const x2 = drawing.end ? xAt(drawing.end.time) : x1;
  const y2 = drawing.end ? yAt(drawing.end.price) : y1;
  const delta = drawing.end ? drawing.end.price - drawing.start.price : 0;
  const percent = drawing.start.price ? delta / drawing.start.price * 100 : null;
  const bars = drawing.end ? Math.abs((barIndex(drawing.end.time) ?? 0) - (barIndex(drawing.start.time) ?? 0)) + 1 : 1;
  const sign = delta > 0 ? "+" : "";
  return (
    <g className={`chart-drawing${selected ? " selected" : ""}${preview ? " preview" : ""}`}
      data-drawing-kind={drawing.kind} onPointerDown={onPointerDown}>
      {drawing.kind === "level" ? <>
        <line className="chart-drawing-hit" x1={left} x2={right} y1={y1} y2={y1} />
        <line x1={left} x2={right} y1={y1} y2={y1} />
        <text x={right - 5} y={y1 - 5} textAnchor="end">{drawing.start.price.toFixed(2)}</text>
      </> : drawing.kind === "text" && x1 !== null ? <text x={x1} y={y1}>{drawing.text}</text>
        : x1 !== null && x2 !== null ? <>
          {drawing.kind === "trend" ? <>
            <line className="chart-drawing-hit" x1={x1} x2={x2} y1={y1} y2={y2} />
            <line x1={x1} x2={x2} y1={y1} y2={y2} />
          </> : <>
            <rect x={Math.min(x1, x2)} y={Math.min(y1, y2)} width={Math.max(1, Math.abs(x2 - x1))} height={Math.max(1, Math.abs(y2 - y1))} />
            {drawing.kind === "measure" && <text x={(x1 + x2) / 2} y={Math.min(y1, y2) - 7} textAnchor="middle">
              {`${sign}${delta.toFixed(2)}${percent === null ? "" : ` (${sign}${percent.toFixed(2)}%)`} · ${bars} K`}
            </text>}
          </>}
          {(selected || preview) && <><circle cx={x1} cy={y1} r={3} /><circle cx={x2} cy={y2} r={3} /></>}
        </> : null}
    </g>
  );
}
