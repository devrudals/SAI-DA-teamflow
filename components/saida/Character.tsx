// 코드로 그린 사이다(설계 §3.1). 몸·눈·눈썹·입·팔·소품을 따로 그려 상태마다 켜고 끈다.
// 무광 점토: 왼쪽 위 노란 라임빛(넓고 흐리게) + 오른쪽 아래 그늘 + 부드러운 가장자리 안쪽 그늘 + 아주 옅은 표면 결(노이즈).
// 장식 그림이므로 기본은 스크린리더에서 숨기고, 상태는 옆 글자로 전한다.
import { useId } from "react";
import type { SaidaMood } from "@/components/Saida";

// ── 몸 윤곽: 꽃잎 5개 수식 ──
// r(θ) = R × (1 + depth·cos(5θ + turn) + c2·cos(2θ + p2) + c3·cos(3θ + p3)),  x = cx + r·cosθ·sx,  y = cy + r·sinθ
// 기존 PNG(public/brand/saida-default.webp) 실루엣 360곳에 최소제곱으로 맞춘 값(평균 오차 5.5px / 512).
// c2·c3는 PNG의 비대칭(왼쪽이 조금 낮고 오른쪽 위가 넓음)을 담는 낮은 차수 항. 출렁임·숨쉬기는 R·depth·turn을 조금씩 움직인다.
export type BodyShape = { R: number; depth: number; turn: number; sx: number };
export const BASE_SHAPE: BodyShape = { R: 166.85, depth: 0.0642, turn: 1.8311, sx: 1.0903 };
const CX = 250.07, CY = 260.28;
const C2 = 0.051, P2 = 4.9456, C3 = 0.0629, P3 = -1.0678;
const SAMPLES = 96;

export function bodyPath(s: BodyShape = BASE_SHAPE): string {
  const pts: [number, number][] = [];
  for (let i = 0; i < SAMPLES; i++) {
    const t = (i / SAMPLES) * Math.PI * 2;
    const r = s.R * (1 + s.depth * Math.cos(5 * t + s.turn) + C2 * Math.cos(2 * t + P2) + C3 * Math.cos(3 * t + P3));
    pts.push([CX + r * Math.cos(t) * s.sx, CY + r * Math.sin(t)]);
  }
  // 촘촘한 점을 Catmull-Rom 곡선으로 이어 매끈하게(수식 자체가 매끈하므로 울퉁불퉁하지 않음)
  const p = (i: number) => pts[(i + SAMPLES) % SAMPLES];
  const f = (v: number) => v.toFixed(1);
  let d = `M${f(p(0)[0])},${f(p(0)[1])}`;
  for (let i = 0; i < SAMPLES; i++) {
    const [a, b, c, e] = [p(i - 1), p(i), p(i + 1), p(i + 2)];
    d += `C${f(b[0] + (c[0] - a[0]) / 6)},${f(b[1] + (c[1] - a[1]) / 6)} ${f(c[0] - (e[0] - b[0]) / 6)},${f(c[1] - (e[1] - b[1]) / 6)} ${f(c[0])},${f(c[1])}`;
  }
  return `${d}Z`;
}

// ── 표정 부품 ──
export type Eyes = "open" | "closed" | "happy" | "dizzy";
export type Brows = "none" | "raised" | "worried";
export type Mouth = "none" | "smile" | "open" | "wavy" | "tilde";
export type Arm = "none" | "wave" | "thumb" | "chin";
export type Prop = "question" | "alert" | "dots" | "zz" | "sparkle" | "sweat" | "soda" | "motion";
export type Look = { eyes: Eyes; brows: Brows; mouth: Mouth; left: Arm; right: Arm; props: Prop[]; gaze?: [number, number] };

// PNG 8종과 같은 조합
export const LOOKS: Record<SaidaMood, Look> = {
  default: { eyes: "open", brows: "none", mouth: "none", left: "none", right: "none", props: [] },
  hello: { eyes: "open", brows: "none", mouth: "smile", left: "none", right: "wave", props: ["motion"] },
  thinking: { eyes: "open", brows: "none", mouth: "tilde", left: "chin", right: "none", props: ["question"], gaze: [5, -6] },
  talking: { eyes: "open", brows: "none", mouth: "open", left: "none", right: "none", props: ["dots"] },
  great: { eyes: "open", brows: "none", mouth: "open", left: "wave", right: "thumb", props: ["sparkle", "motion"] },
  alert: { eyes: "open", brows: "raised", mouth: "none", left: "none", right: "none", props: ["alert"] },
  worried: { eyes: "open", brows: "worried", mouth: "wavy", left: "none", right: "none", props: ["sweat"] },
  sleep: { eyes: "closed", brows: "none", mouth: "none", left: "none", right: "none", props: ["zz"] },
};

const INK = "#17212b";
const EYE_X = [214, 296];

export function SaidaCharacter({ size = 200, mood = "default", look, shape = BASE_SHAPE, bounce = false, className, title }: {
  size?: number;
  mood?: SaidaMood;
  look?: Partial<Look>;
  shape?: BodyShape;
  bounce?: boolean;
  className?: string;
  title?: string;
}) {
  const id = useId().replace(/:/g, "");
  const g = (k: string) => `${id}-${k}`;
  const L: Look = { ...LOOKS[mood], ...look };
  const [gx, gy] = L.gaze ?? [0, 0];
  const body = bodyPath(shape);
  const on = (p: Prop) => L.props.includes(p);
  const fill = `url(#${g("clay")})`;
  const limb = `url(#${g("limb")})`;
  const inner = `url(#${g("inner")})`;

  return (
    <svg viewBox="0 0 512 512" width={size} height={size} className={className} role={title ? "img" : undefined} aria-hidden={title ? undefined : true}>
      {title && <title>{title}</title>}
      <defs>
        {/* 몸·팔이 같은 빛을 받도록 화면 좌표 기준 그라데이션. 색은 PNG의 밝은 곳·위·가운데·왼쪽 아래·오른쪽 아래에서 잰 값 */}
        <radialGradient id={g("clay")} gradientUnits="userSpaceOnUse" cx="196" cy="150" r="330">
          <stop offset="0" stopColor="#bcde7a" />
          <stop offset="0.22" stopColor="#b8dd78" />
          <stop offset="0.36" stopColor="#aed46c" />
          <stop offset="0.66" stopColor="#a5cb65" />
          <stop offset="0.88" stopColor="#8db952" />
          <stop offset="1" stopColor="#84b04a" />
        </radialGradient>
        {/* 팔·손: 각자 왼쪽 위에서 빛을 받는 같은 점토 색(몸 가장자리의 어두운 색을 그대로 받으면 따로 노는 덩어리처럼 보임) */}
        <radialGradient id={g("limb")} cx="34%" cy="28%" r="80%">
          <stop offset="0" stopColor="#c4e384" />
          <stop offset="0.55" stopColor="#b0d56e" />
          <stop offset="1" stopColor="#97c05a" />
        </radialGradient>
        {/* 왼쪽 위 노란 기운의 라임빛: 흰 점이 아니라 넓고 흐린 빛 */}
        <radialGradient id={g("glow")} gradientUnits="userSpaceOnUse" cx="190" cy="140" r="170">
          <stop offset="0" stopColor="#e4f29a" stopOpacity="0.22" />
          <stop offset="0.6" stopColor="#d9ee8c" stopOpacity="0.08" />
          <stop offset="1" stopColor="#d9ee8c" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={g("shade")} gradientUnits="userSpaceOnUse" cx="380" cy="400" r="260">
          <stop offset="0" stopColor="#6f9c3c" stopOpacity="0.2" />
          <stop offset="1" stopColor="#6f9c3c" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={g("ground")} cx="50%" cy="50%" r="50%">
          <stop offset="0" stopColor="#3d6b2a" stopOpacity="1" />
          <stop offset="1" stopColor="#3d6b2a" stopOpacity="0" />
        </radialGradient>
        {/* 가장자리 안쪽 그늘(부드럽게) */}
        <filter id={g("inner")} x="-5%" y="-5%" width="110%" height="110%">
          <feGaussianBlur in="SourceAlpha" stdDeviation="20" result="b" />
          <feOffset dx="-5" dy="-9" in="b" result="o" />
          <feComposite in="SourceAlpha" in2="o" operator="out" result="edge" />
          <feFlood floodColor="#5f8f2e" floodOpacity="0.16" />
          <feComposite in2="edge" operator="in" result="shadow" />
          <feMerge><feMergeNode in="SourceGraphic" /><feMergeNode in="shadow" /></feMerge>
        </filter>
        {/* 아주 옅은 표면 결: 플라스틱처럼 매끈해 보이지 않게 */}
        <filter id={g("grain")} x="0" y="0" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed="7" result="n" />
          <feColorMatrix in="n" type="matrix" values="0 0 0 0 0.24  0 0 0 0 0.36  0 0 0 0 0.12  0 0 0 0.9 -0.42" />
        </filter>
        {/* 몸 앞의 손이 몸과 구분되게 하는 옅은 그림자, 흰 말풍선이 밝은 바탕에서 보이게 하는 그림자 */}
        <filter id={g("lift")} x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx="4" dy="8" stdDeviation="5" floodColor="#4a7a26" floodOpacity="0.42" />
        </filter>
        <filter id={g("pop")} x="-30%" y="-30%" width="160%" height="160%">
          <feDropShadow dx="0" dy="5" stdDeviation="7" floodColor="#2c4a1a" floodOpacity="0.2" />
        </filter>
        <clipPath id={g("clip")}><path className="sc-shape" d={body} /></clipPath>
      </defs>

      {/* 바닥 그림자: 평소엔 아주 옅게, 튀어 오를 때만 진하게 */}
      <ellipse className="sc-ground" cx="252" cy="440" rx={bounce ? 120 : 150} ry={bounce ? 14 : 18} fill={`url(#${g("ground")})`} opacity={bounce ? 0.2 : 0.06} />

      {/* sc-root: 숨쉬기·찌그러짐·튀기는 이 묶음 전체에 변환을 준다(LiveSaida) */}
      <g className="sc-root">

      {/* 몸 뒤로 이어지는 팔(손 흔들기) */}
      {L.left === "wave" && <WaveArm side="left" fill={limb} filter={inner} />}
      {L.right === "wave" && <WaveArm side="right" fill={limb} filter={inner} />}

      <g className="sc-body">
        <path className="sc-shape" d={body} fill={fill} filter={inner} />
        <g clipPath={`url(#${g("clip")})`}>
          <rect width="512" height="512" fill={`url(#${g("shade")})`} />
          <rect width="512" height="512" fill={`url(#${g("glow")})`} />
          {/* 작은 크기(아바타)에서는 결이 점처럼 뭉쳐 보이므로 그리지 않는다 */}
          {size >= 96 && <rect width="512" height="512" filter={`url(#${g("grain")})`} opacity="0.55" />}
          {on("soda") && <Soda />}
        </g>
      </g>

      <g className="sc-face" transform={`translate(${gx} ${gy})`}>
        <g className="sc-eyes">
          {EYE_X.map((x) => <Eye key={x} x={x} kind={L.eyes} />)}
        </g>
        {L.brows !== "none" && <Brow kind={L.brows} />}
        <MouthPart kind={L.mouth} />
      </g>

      {/* 몸 앞에 오는 손(엄지척·턱 괴기) */}
      <g filter={`url(#${g("lift")})`}>
        {L.right === "thumb" && <Thumb fill={limb} filter={inner} />}
        {L.left === "chin" && <ChinArm fill={limb} filter={inner} />}
      </g>

      <g className="sc-props" filter={`url(#${g("pop")})`}>
        {on("motion") && <Motion left={L.left === "wave"} right={L.right === "wave"} />}
        {on("question") && <QuestionBubble />}
        {on("alert") && <AlertBubble />}
        {on("dots") && <DotsBubble />}
        {on("zz") && <Zz />}
        {on("sparkle") && <Sparkles />}
        {on("sweat") && <Sweat />}
      </g>
      </g>
    </svg>
  );
}

function Eye({ x, kind }: { x: number; kind: Eyes }) {
  if (kind === "closed") return <path className="sc-eye" d={`M${x - 24} 262 Q${x} 284 ${x + 24} 262`} fill="none" stroke={INK} strokeWidth="8" strokeLinecap="round" />;
  // 어지러움: 빙글빙글 눈
  if (kind === "dizzy") return <path className="sc-eye" d={`M${x} 256 m-4 0 a4 4 0 1 1 8 0 a8 8 0 1 1 -16 0 a12 12 0 1 1 24 0 a16 16 0 1 1 -32 0`} fill="none" stroke={INK} strokeWidth="5.5" strokeLinecap="round" />;
  if (kind === "happy") return <path className="sc-eye" d={`M${x - 22} 270 Q${x} 246 ${x + 22} 270`} fill="none" stroke={INK} strokeWidth="8" strokeLinecap="round" />;
  return (
    <g className="sc-eye">
      <rect x={x - 20} y="224" width="40" height="65" rx="20" fill={INK} />
      <ellipse cx={x - 3} cy="241" rx="8" ry="8.5" fill="#ffffff" />
    </g>
  );
}

function Brow({ kind }: { kind: Brows }) {
  const d = kind === "raised"
    ? ["M194 206 Q214 190 234 204", "M276 204 Q296 190 316 206"]
    : ["M192 212 Q210 210 232 196", "M278 196 Q300 210 318 212"];
  return <g className="sc-brows">{d.map((p) => <path key={p} d={p} fill="none" stroke={INK} strokeWidth="6.5" strokeLinecap="round" />)}</g>;
}

function MouthPart({ kind }: { kind: Mouth }) {
  if (kind === "none") return null;
  if (kind === "smile") return <path className="sc-mouth" d="M238 304 Q255 318 272 304" fill="none" stroke={INK} strokeWidth="7" strokeLinecap="round" />;
  if (kind === "wavy") return <path className="sc-mouth" d="M234 314 q7 -7 14 0 q7 7 14 0 q7 -7 14 0" fill="none" stroke={INK} strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />;
  if (kind === "tilde") return <path className="sc-mouth" d="M262 308 q8 -8 15 -2 q7 6 15 -2" fill="none" stroke={INK} strokeWidth="6" strokeLinecap="round" />;
  // 벌린 입: PNG 크기(폭 약 46)에 맞춤
  return (
    <g className="sc-mouth">
      <path d="M232 298 Q255 302 278 298 Q279 328 255 331 Q231 328 232 298Z" fill="#2b1a1e" />
      <path d="M240 319 Q255 309 270 319 Q265 330 255 330 Q245 330 240 319Z" fill="#f07a86" />
    </g>
  );
}

// 짧고 둥근 팔: 몸 가장자리 안쪽에서 시작해 몸 뒤로 이어지므로 이음매가 보이지 않는다
function WaveArm({ side, fill, filter }: { side: "left" | "right"; fill: string; filter: string }) {
  const t = side === "right" ? "translate(396 214) rotate(32)" : "translate(96 216) rotate(-40)";
  return (
    <g className={`sc-arm sc-arm-${side}`} transform={t} filter={filter}>
      <rect x="-32" y="-92" width="64" height="140" rx="32" fill={fill} />
    </g>
  );
}

function Thumb({ fill, filter }: { fill: string; filter: string }) {
  return (
    <g className="sc-hand sc-thumb" filter={filter}>
      <rect x="352" y="232" width="26" height="58" rx="13" fill={fill} transform="rotate(-8 365 260)" />
      <rect x="336" y="268" width="78" height="62" rx="28" fill={fill} />
      <path d="M352 290 H400 M352 307 H398" stroke="#7fa846" strokeOpacity="0.35" strokeWidth="3" strokeLinecap="round" />
    </g>
  );
}

function ChinArm({ fill, filter }: { fill: string; filter: string }) {
  return (
    <g className="sc-hand sc-chin" filter={filter}>
      <rect x="-30" y="-26" width="150" height="54" rx="27" fill={fill} transform="translate(126 380) rotate(-34)" />
      <ellipse cx="236" cy="322" rx="30" ry="25" fill={fill} />
      <rect x="244" y="282" width="20" height="40" rx="10" fill={fill} transform="rotate(14 254 302)" />
    </g>
  );
}

function Bubble({ cx, cy, children }: { cx: number; cy: number; children: React.ReactNode }) {
  return (
    <g className="sc-bubble">
      <circle cx={cx} cy={cy} r="46" fill="#ffffff" />
      <circle cx={cx - 40} cy={cy + 44} r="9" fill="#ffffff" />
      <circle cx={cx - 54} cy={cy + 60} r="5" fill="#ffffff" />
      {children}
    </g>
  );
}

function QuestionBubble() {
  return (
    <Bubble cx={414} cy={104}>
      <path d="M400 92 Q400 74 415 74 Q430 74 430 89 Q430 100 416 106 V116" fill="none" stroke={INK} strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="416" cy="132" r="5.5" fill={INK} />
    </Bubble>
  );
}

function AlertBubble() {
  return (
    <g>
      <Bubble cx={414} cy={116}>
        <rect x="409" y="88" width="11" height="36" rx="5.5" fill="#ef5a2a" />
        <circle cx="414.5" cy="138" r="6.5" fill="#ef5a2a" />
      </Bubble>
      <path d="M452 64 L462 48 M470 82 L486 74 M436 54 L438 38" stroke="#f2c230" strokeWidth="6" strokeLinecap="round" />
    </g>
  );
}

function DotsBubble() {
  return (
    <g className="sc-bubble">
      <rect x="350" y="70" width="124" height="72" rx="36" fill="#ffffff" />
      <path d="M374 136 L356 164 L396 138Z" fill="#ffffff" />
      {[382, 412, 442].map((x) => <circle key={x} cx={x} cy="106" r="8.5" fill={INK} />)}
    </g>
  );
}

function Zz() {
  return (
    <g className="sc-zz" fill="none" stroke="#7cbf3a" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M376 112 H400 L376 136 H400" />
      <path d="M410 70 H442 L410 102 H442" />
    </g>
  );
}

function Star({ x, y, r }: { x: number; y: number; r: number }) {
  const k = r * 0.18;
  return <path d={`M${x} ${y - r} Q${x + k} ${y - k} ${x + r} ${y} Q${x + k} ${y + k} ${x} ${y + r} Q${x - k} ${y + k} ${x - r} ${y} Q${x - k} ${y - k} ${x} ${y - r}Z`} fill="#f5cf3a" />;
}

function Sparkles() {
  return (
    <g className="sc-sparkle">
      <Star x={438} y={82} r={20} />
      <Star x={92} y={428} r={14} />
      <path d="M440 222 L452 204 M452 240 L472 232 M432 206 L432 190" stroke="#f2c230" strokeWidth="6" strokeLinecap="round" />
    </g>
  );
}

// 팔을 흔들 때 옆의 움직임 선(초록)
function Motion({ left, right }: { left: boolean; right: boolean }) {
  return (
    <g className="sc-motion" stroke="#7cbf3a" strokeWidth="6" strokeLinecap="round">
      {right && <path d="M440 120 L452 104 M456 136 L476 128 M436 102 L438 86" />}
      {left && <path d="M60 160 L44 148 M70 140 L62 122 M56 182 L36 180" />}
    </g>
  );
}

function Sweat() {
  return <path className="sc-sweat" d="M432 190 Q446 212 446 222 A14 14 0 0 1 418 222 Q418 212 432 190Z" fill="#a9dcf2" />;
}

// 분석 중: 몸속 탄산 기포(몸 모양 안쪽으로 잘림)
function Soda() {
  const dots: [number, number, number][] = [[170, 360, 9], [212, 392, 6], [300, 370, 11], [338, 330, 7], [254, 350, 5], [138, 300, 6], [372, 380, 5]];
  return <g className="sc-soda">{dots.map(([x, y, r]) => <circle key={`${x}-${y}`} cx={x} cy={y} r={r} fill="#ffffff" fillOpacity="0.55" />)}</g>;
}
