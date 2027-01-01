import { useState, useRef, useLayoutEffect } from 'preact/hooks';
import { fmt } from './lib.js';

function useWidth() {
  const ref = useRef(), [w, setW] = useState(600);
  useLayoutEffect(() => { const o = new ResizeObserver(([e]) => setW(Math.max(220, e.contentRect.width))); o.observe(ref.current); return () => o.disconnect(); }, []);
  return [ref, w];
}
function ticks(max, min = 0) {
  const span = max - min || 1, raw = span / 3, mag = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= raw), out = [];
  for (let v = Math.floor(min / step) * step; v < max + step * 0.999; v += step) out.push(v);
  return out;
}
const Table = ({ head, rows }) => <details class="tableview"><summary>Show as table</summary><div class="scroll"><table><thead><tr>{head.map(h => <th key={h}>{h}</th>)}</tr></thead><tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody></table></div></details>;

/** series: [{ name, points: [number|null], muted }]. All series share the x labels of the first. */
export function LineChart({ labels, series, format = fmt, height = 220, fromZero = true, label }) {
  const [ref, w] = useWidth(), [hover, setHover] = useState(null);
  const vals = series.flatMap(s => s.points).filter(v => v !== null && v !== undefined);
  if (!vals.length) return <p class="muted" ref={ref}>No figures for this period.</p>;
  const lo = fromZero ? Math.min(0, ...vals) : Math.min(...vals), hi = Math.max(...vals, lo + 1), t = ticks(hi, lo), y0 = t[0], y1 = t.at(-1);
  const L = 46, R = 10, T = 10, B = 24, n = labels.length, x = i => L + (n < 2 ? (w - L - R) / 2 : i * (w - L - R) / (n - 1)), y = v => T + (height - T - B) * (1 - (v - y0) / (y1 - y0 || 1));
  const path = pts => { let d = '', pen = false; pts.forEach((v, i) => { if (v === null || v === undefined) pen = false; else { d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`; pen = true; } }); return d; };
  const alone = (pts, i) => pts[i] !== null && pts[i] !== undefined && (pts[i - 1] ?? null) === null && (pts[i + 1] ?? null) === null;
  const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor((w - L) / 76))));
  const at = e => { const b = e.currentTarget.getBoundingClientRect(); setHover(Math.max(0, Math.min(n - 1, Math.round((e.clientX - b.left - L) / ((w - L - R) / Math.max(1, n - 1)))))); };
  return <div class="chart" ref={ref}>
    {series.length > 1 && <div class="legend">{series.map(s => <span key={s.name}><i class={s.muted ? 'muted' : ''} />{s.name}</span>)}</div>}
    <svg width={w} height={height} role="img" aria-label={label} onPointerMove={at} onPointerLeave={() => setHover(null)}>
      {t.map(v => <g key={v}><line class="grid" x1={L} x2={w - R} y1={y(v)} y2={y(v)} /><text x={L - 8} y={y(v) + 4} text-anchor="end">{format(v)}</text></g>)}
      {labels.map((l, i) => i % every === 0 && <text key={i} x={x(i)} y={height - 5} text-anchor={i === 0 ? 'start' : i > n - 1 - every / 2 ? 'end' : 'middle'}>{l}</text>)}
      {[...series].reverse().map(s => <g key={s.name} class={s.muted ? 's muted' : 's'}><path d={path(s.points)} />{s.points.map((v, i) => alone(s.points, i) && <circle key={i} cx={x(i)} cy={y(v)} r="4" />)}</g>)}
      {hover !== null && <g><line class="cross" x1={x(hover)} x2={x(hover)} y1={T} y2={height - B} />{series.map(s => (s.points[hover] ?? null) !== null && <circle key={s.name} class={s.muted ? 'dot muted' : 'dot'} cx={x(hover)} cy={y(s.points[hover])} r="5" />)}</g>}
    </svg>
    {hover !== null && <div class="tip" style={{ left: `${Math.min(w - 160, Math.max(0, x(hover) - 75))}px` }}><small>{labels[hover]}</small>{series.map(s => <div key={s.name}><b>{(s.points[hover] ?? null) === null ? 'no data' : format(s.points[hover])}</b> {s.name}</div>)}</div>}
    <Table head={['Date', ...series.map(s => s.name)]} rows={labels.map((l, i) => [l, ...series.map(s => (s.points[i] ?? null) === null ? '–' : format(s.points[i]))])} />
  </div>;
}
/** items: [{ name, value, text, note, faint }] */
export function Bars({ items, format = fmt, max }) {
  const top = max || Math.max(...items.map(i => i.value || 0), 1e-9);
  return <div class="bars">{items.map(i => <div key={i.name} class={i.faint ? 'bar faint' : 'bar'} title={`${i.name}: ${format(i.value)}${i.title ? `, ${i.title}` : ''}`}><span class="barname">{i.name}</span><span class="track"><i style={{ width: `${Math.max(1, (i.value || 0) / top * 100)}%` }} /></span><b>{i.text ?? format(i.value)}</b>{i.note && <small class="muted">{i.note}</small>}</div>)}</div>;
}
export function Columns({ items, format = fmt, height = 150, label }) {
  const [ref, w] = useWidth(), [hover, setHover] = useState(null), top = Math.max(...items.map(i => i.value || 0), 1e-9), best = items.reduce((a, b) => ((b.value || 0) > (a.value || 0) ? b : a), items[0]), step = w / items.length, bw = Math.min(24, step - 2), h = height - 40;
  return <div class="chart" ref={ref}><svg width={w} height={height} role="img" aria-label={label} onPointerLeave={() => setHover(null)}>
    {items.map((i, n) => { const bh = (i.value || 0) / top * h, x = n * step + (step - bw) / 2, yy = 18 + h - bh, r = Math.min(4, bh); return <g key={i.name} onPointerEnter={() => setHover(n)}><rect x={n * step} y="0" width={step} height={height} fill="transparent" />{bh > 0 && <path class={i === best ? 'col best' : 'col'} d={`M${x},${18 + h}V${yy + r}q0,${-r} ${r},${-r}H${x + bw - r}q${r},0 ${r},${r}V${18 + h}Z`} />}{i === best && bh > 0 && <text class="strong" x={Math.max(16, Math.min(w - 16, x + bw / 2))} y={yy - 5} text-anchor="middle">{format(i.value)}</text>}{(items.length <= 12 || n % 3 === 0) && <text x={n * step + step / 2} y={height - 5} text-anchor="middle">{i.name}</text>}</g>; })}
    <line class="grid" x1="0" x2={w} y1={18 + h} y2={18 + h} /></svg>
    {hover !== null && <div class="tip" style={{ left: `${Math.min(w - 150, Math.max(0, hover * step - 50))}px` }}><small>{items[hover].full || items[hover].name}</small><div><b>{items[hover].value === null ? 'no data' : format(items[hover].value)}</b> {items[hover].note}</div></div>}
    <Table head={['', 'Value', '']} rows={items.map(i => [i.full || i.name, i.value === null ? '–' : format(i.value), i.note || ''])} /></div>;
}
