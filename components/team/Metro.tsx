"use client";

// 주제별 노선도(설계 §6.1). 직접 그린 SVG(라이브러리 없음).
// 노트북: 주제마다 가로 한 줄, 시간은 왼쪽 → 오른쪽(역이 있는 날만 칸으로). 휴대폰: 주제마다 세로 한 줄(HTML 목록).
// 접근성: 가로 SVG는 장식(aria-hidden)이고, 같은 내용을 '노선도를 글로 보기' 목록으로 준다. 휴대폰 세로 목록은 그 자체가 글.
import { useEffect, useMemo, useRef } from "react";
import { STATION_GLYPH, STATION_LABEL, dday, stationText, type Metro as MetroData, type Station } from "@/lib/model/metro";

const LABEL_W = 168, SLOT = 84, ROW = 84, HEAD = 34, PAD_R = 36, PAD_L = 28; // PAD_L: 첫 날짜 칸 역 이름이 잘리지 않게
const LINE_COLORS = ["#7cc23a", "#00a86b", "#3aa597", "#a3c93a", "#2f8f5b", "#6bb7a0", "#93b83a", "#1f7a63", "#b5d84f", "#4f9e7f"];
const INK = "#104d39";

const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
const short = (s: string, n = 9) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

function Glyph({ s, x, y }: { s: Station; x: number; y: number }) {
  const r = 9;
  switch (s.kind) {
    case "discussion": return <circle cx={x} cy={y} r={r} fill={INK} stroke="#fff" strokeWidth="2.5" />;
    case "issue": return <circle cx={x} cy={y} r={r} fill="#fff" stroke="#8a5300" strokeWidth="3" />;
    case "decision": return <path d={`M${x} ${y - 11} L${x + 11} ${y} L${x} ${y + 11} L${x - 11} ${y}Z`} fill={INK} stroke="#fff" strokeWidth="2" />;
    case "changed": return <path d={`M${x} ${y - 11} L${x + 11} ${y} L${x} ${y + 11} L${x - 11} ${y}Z`} fill="#fff" stroke={INK} strokeWidth="2.5" strokeDasharray="4 2.5" />;
    case "task": return <path d={`M${x - 8} ${y - 10} L${x + 11} ${y} L${x - 8} ${y + 10}Z`} fill="#fff" stroke={INK} strokeWidth="2.5" strokeLinejoin="round" />;
    case "done": return <g><circle cx={x} cy={y} r={r + 1} fill="#0a7a50" stroke="#fff" strokeWidth="2" /><path d={`M${x - 4.5} ${y} l3 3.2 l6 -6.4`} fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" /></g>;
  }
}

export function Metro({ metro, today, onSelect, highlight, changedLines, resourceCount }: {
  metro: MetroData; today: string; onSelect?: (s: Station) => void; highlight?: Set<string>;
  changedLines?: Set<string>;                 // 바뀐 곳이 있는 줄(주제 이름 옆에 '바뀜')
  resourceCount?: Map<string, unknown[]>;     // 역에 붙은 대화 속 자료 수
}) {
  const { lines, days, links } = metro;
  // 날짜 칸 너비 = 그날 역이 가장 많은 줄의 역 수 × 한 칸. 역마다 자기 칸이 있어 이름이 겹치지 않는다
  const { dayX, dayW, width } = useMemo(() => {
    const slots = new Map<string, number>(days.map((d) => [d, 1]));
    for (const l of lines) {
      const c = new Map<string, number>();
      for (const s of l.stations) c.set(s.day, (c.get(s.day) ?? 0) + 1);
      for (const [d, n] of c) slots.set(d, Math.max(slots.get(d) ?? 1, n));
    }
    const dayX = new Map<string, number>();
    const dayW = new Map<string, number>();
    let x = LABEL_W + PAD_L;
    for (const d of days) { dayX.set(d, x); dayW.set(d, slots.get(d)! * SLOT); x += slots.get(d)! * SLOT; }
    return { dayX, dayW, width: x + PAD_R };
  }, [days, lines]);
  const pos = useMemo(() => {
    const m = new Map<string, { x: number; y: number; row: number; i: number }>();
    lines.forEach((l, row) => {
      const y = HEAD + row * ROW + ROW / 2;
      const seen = new Map<string, number>();
      l.stations.forEach((s, i) => {
        const k = seen.get(s.day) ?? 0;
        seen.set(s.day, k + 1);
        const count = l.stations.filter((x) => x.day === s.day).length;
        const start = dayX.get(s.day)! + (dayW.get(s.day)! - count * SLOT) / 2;
        m.set(s.id, { x: start + k * SLOT + SLOT / 2, y, row, i });
      });
    });
    return m;
  }, [lines, dayX, dayW]);
  const height = HEAD + lines.length * ROW + 8;
  const center = (d: string) => dayX.get(d)! + dayW.get(d)! / 2;
  const todayX = dayX.has(today) ? center(today) : null;

  // 처음에는 오늘 칸이 오른쪽 4분의 3 지점에 보이게(오늘이 없으면 오른쪽 끝)
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    el.scrollLeft = todayX === null ? el.scrollWidth : Math.max(0, todayX - LABEL_W - el.clientWidth * 0.75);
  }, [width, todayX]);

  if (!lines.length) return null;
  return (
    <div className="metro">
      {/* 노트북: 가로 노선도(장식). 주제 이름 칸은 고정, 날짜 쪽만 가로로 넘김. 같은 내용은 아래 '노선도를 글로 보기' */}
      <div className="metro-h" aria-hidden="true">
        <svg width={LABEL_W} height={height} className="metro-svg metro-names">
          {lines.map((l, row) => {
            const y = HEAD + row * ROW + ROW / 2;
            return (
              <g key={l.key} opacity={l.resolved ? 0.55 : 1}>
                <text x={14} y={y - 4} className="metro-title">{short(l.title, 11)}</text>
                <text x={14} y={y + 14} className="metro-sub">{l.resolved ? "해결됨" : `역 ${l.stations.length}개`}</text>
                {changedLines?.has(l.key) && <g><rect x={86} y={y + 3} width={36} height={16} rx={8} fill="#bdf43b" /><text x={104} y={y + 15} textAnchor="middle" className="metro-pill">바뀜</text></g>}
              </g>
            );
          })}
        </svg>
        <div className="metro-scroll" ref={scroller}>
        <svg width={width - LABEL_W} height={height} viewBox={`${LABEL_W} 0 ${width - LABEL_W} ${height}`} className="metro-svg">
          {days.map((d, i) => (
            <g key={d}>
              {i % 2 === 1 && <rect x={dayX.get(d)} y={HEAD - 8} width={dayW.get(d)} height={height - HEAD + 2} fill="rgb(16 77 57 / 3%)" />}
              <text x={center(d)} y={18} textAnchor="middle" className={`metro-day ${d === today ? "is-today" : ""}`}>{d === today ? "오늘" : md(d)}</text>
            </g>
          ))}
          {/* 오늘 칸: 역 이름을 가리지 않게 선 대신 옅은 라임 칸 */}
          {todayX !== null && <rect x={dayX.get(today)} y={HEAD - 8} width={dayW.get(today)} height={height - HEAD + 2} rx={12} fill="rgb(189 244 59 / 18%)" />}
          {lines.map((l, row) => {
            const y = HEAD + row * ROW + ROW / 2;
            const xs = l.stations.map((s) => pos.get(s.id)!.x);
            const color = LINE_COLORS[row % LINE_COLORS.length];
            return (
              <g key={l.key} opacity={l.resolved ? 0.55 : 1}>
                {xs.length > 0 && <line x1={Math.min(...xs) - 14} x2={Math.max(...xs) + 14} y1={y} y2={y} stroke={color} strokeWidth="8" strokeLinecap="round" />}
              </g>
            );
          })}
          {links.map((k) => {
            const a = pos.get(k.from), b = pos.get(k.to);
            if (!a || !b) return null;
            const mid = (a.x + b.x) / 2;
            return <path key={`${k.from}-${k.to}`} d={`M${a.x} ${a.y - 12} Q${mid} ${Math.min(a.y, b.y) - 40} ${b.x} ${b.y - 12}`} fill="none" stroke={INK} strokeWidth="1.5" strokeDasharray="4 4" />;
          })}
          {lines.flatMap((l) => l.stations.map((s) => {
            const p = pos.get(s.id)!;
            const above = p.i % 2 === 0;
            const extra = s.kind === "task" ? `${s.assignee ? s.assignee.slice(-2) : "담당?"} ${s.due ? dday(s.due, today) : ""}`.trim() : "";
            return (
              <g key={s.id} className={`metro-st ${highlight?.has(s.id) ? "is-new" : ""}`} data-demo-target={`st-${s.ref.id}`} onClick={() => onSelect?.(s)}>
                {highlight?.has(s.id) && <circle cx={p.x} cy={p.y} r="17" className="metro-glow" />}
                <Glyph s={s} x={p.x} y={p.y} />
                {(resourceCount?.get(s.id)?.length ?? 0) > 0 && <g><circle cx={p.x + 11} cy={p.y - 11} r={7} fill="#104d39" stroke="#fff" strokeWidth="1.5" /><text x={p.x + 11} y={p.y - 7.5} textAnchor="middle" className="metro-res">{resourceCount!.get(s.id)!.length}</text></g>}
                <text x={p.x} y={above ? p.y - 18 : p.y + 28} textAnchor="middle" className="metro-label">{short(s.label, 7)}</text>
                {extra && <text x={p.x} y={above ? p.y + 26 : p.y - 18} textAnchor="middle" className={`metro-extra ${/오늘|D\+/.test(extra) ? "is-urgent" : ""}`}>{extra}</text>}
              </g>
            );
          }))}
        </svg>
        </div>
      </div>

      {/* 휴대폰: 주제마다 세로 노선(글로 읽힘) */}
      <ol className="metro-v" aria-label="주제별 노선도">
        {lines.map((l, row) => (
          <li key={l.key} className={`metro-vline ${l.resolved ? "is-resolved" : ""}`} style={{ "--line": LINE_COLORS[row % LINE_COLORS.length] } as React.CSSProperties}>
            <h4 className="metro-vtitle">{l.title}{l.resolved && <span className="metro-vsub"> 해결됨</span>}{changedLines?.has(l.key) && <span className="pill-new">바뀜</span>}</h4>
            <ol>
              {l.stations.map((s) => (
                <li key={s.id} className={`metro-vst k-${s.kind} ${highlight?.has(s.id) ? "is-new" : ""}`}>
                  <button type="button" className="metro-vbtn" data-demo-target={`st-${s.ref.id}`} onClick={() => onSelect?.(s)}>
                    <span className="metro-vglyph" aria-hidden="true">{STATION_GLYPH[s.kind]}</span>
                    <span className="metro-vtext">
                      <span className="metro-vmeta"><span>{md(s.day)}</span><span>{STATION_LABEL[s.kind]}</span>{s.kind === "task" && <span>{s.assignee ?? "담당 확인 필요"}</span>}{s.kind === "task" && s.due && <span className="num">{dday(s.due, today)}</span>}{(resourceCount?.get(s.id)?.length ?? 0) > 0 && <span>자료 {resourceCount!.get(s.id)!.length}</span>}{highlight?.has(s.id) && <span className="pill-new">새로 바뀜</span>}</span>
                      <span className="metro-vlabel">{s.label}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ol>
          </li>
        ))}
      </ol>

      {/* 노트북: 같은 내용을 글로(화면 읽기 프로그램·키보드) */}
      <details className="more metro-list">
        <summary>노선도를 글로 보기</summary>
        {lines.map((l) => (
          <section key={l.key} aria-label={l.title}>
            <h4 className="metro-vtitle">{l.title}{l.resolved ? " (해결됨)" : ""}</h4>
            <ol className="bullet small">
              {l.stations.map((s) => <li key={s.id}><button type="button" className="link-button" onClick={() => onSelect?.(s)}>{stationText(s, today)}{highlight?.has(s.id) ? " (새로 바뀜)" : ""}{(resourceCount?.get(s.id)?.length ?? 0) > 0 ? `, 자료 ${resourceCount!.get(s.id)!.length}개` : ""}</button></li>)}
            </ol>
          </section>
        ))}
      </details>

      <p className="metro-legend small muted" aria-hidden="true">
        <span>● 논의</span><span>○ 쟁점</span><span>◆ 결정</span><span>◇ 바뀐 결정</span><span>▶ 할 일</span><span>✔ 해결</span>
      </p>
    </div>
  );
}
