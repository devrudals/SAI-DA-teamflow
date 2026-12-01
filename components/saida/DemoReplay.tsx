"use client";

// /demo 분석 모션 재생(설계 §8.1 장면 1): 실제 처리 단계(읽기 → 중복 거르기 → 민감 정보 가리기 → 주제 묶기 → 정리)를
// 저장해 둔 결과 숫자로 차례로 보여 준다. 파일은 읽지 않고 AI도 부르지 않는다('예시' 표시). 움직임 줄이기면 더 빨리 넘어간다.
import { useEffect, useState } from "react";
import { Check, Loader } from "lucide-react";
import { Meta } from "@/components/ui";
import { DEMO_REPLAY } from "@/lib/demo/scenario";

const STEPS = [
  { label: "읽기", detail: <Meta items={[DEMO_REPLAY.format, `${DEMO_REPLAY.lines}줄`]} /> },
  { label: "중복 거르기", detail: <Meta items={[`새 메시지 ${DEMO_REPLAY.newMessages}개`, `중복 ${DEMO_REPLAY.duplicates}개`]} /> },
  { label: "민감 정보 가리기", detail: `가린 정보 ${DEMO_REPLAY.masked}개` },
  { label: "주제 묶기", detail: `대화 묶음 ${DEMO_REPLAY.batches}개` },
];

export function DemoReplay({ fileName, onDone }: { fileName: string; onDone: () => void }) {
  const [i, setI] = useState(0); // 끝난 단계 수(정리 묶음 포함: 4 + 묶음 수)
  const total = STEPS.length + DEMO_REPLAY.batches;
  useEffect(() => {
    const fast = window.matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.dataset.motion === "reduce";
    if (i >= total) { const t = window.setTimeout(onDone, fast ? 100 : 400); return () => window.clearTimeout(t); }
    const t = window.setTimeout(() => setI((v) => v + 1), fast ? 150 : i < 3 ? 600 : 800);
    return () => window.clearTimeout(t);
  }, [i, total, onDone]);
  const organized = Math.max(0, i - STEPS.length);
  return (
    <div className="give-flow" aria-live="polite">
      <p className="give-file"><strong>{fileName}</strong> <span className="small muted">(예시: 저장해 둔 결과를 재생해요. 파일 내용은 읽지 않아요)</span></p>
      <ol className="give-steps">
        {STEPS.map((s, k) => {
          const state = k < i ? "ok" : k === i ? "run" : "wait";
          return (
            <li key={s.label} className={`give-step is-${state}`}>
              <span className="give-icon" aria-hidden="true">{state === "ok" ? <Check /> : state === "run" ? <Loader className="spin" /> : <span className="give-dot" />}</span>
              <span className="give-label">{s.label}</span>
              <span className="sr-only">{state === "ok" ? "완료" : state === "run" ? "진행 중" : "대기"}</span>
              {state === "ok" && <span className="give-detail small muted">{s.detail}</span>}
            </li>
          );
        })}
        <li className={`give-step is-${i >= total ? "ok" : i >= STEPS.length ? "run" : "wait"}`}>
          <span className="give-icon" aria-hidden="true">{i >= total ? <Check /> : i >= STEPS.length ? <Loader className="spin" /> : <span className="give-dot" />}</span>
          <span className="give-label">정리</span>
          <span className="sr-only">{i >= total ? "완료" : i >= STEPS.length ? "진행 중" : "대기"}</span>
          {i >= STEPS.length && <span className="give-detail small muted num">{organized}/{DEMO_REPLAY.batches}</span>}
        </li>
      </ol>
    </div>
  );
}
