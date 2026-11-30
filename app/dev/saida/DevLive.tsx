"use client";

// 개발용: 살아 움직이는 사이다를 직접 눌러 보고 상태를 바꿔 보는 칸(P2 ②).
import { useState } from "react";
import { LiveSaida } from "@/components/saida/LiveSaida";
import type { Base, SaidaState } from "@/lib/saida/machine";
import type { Mood } from "@/lib/saida/mood";

const BASES: [Base, string][] = [["idle", "대기"], ["empty", "빈 상태"], ["alert", "주의"], ["fail", "실패"]];
const MOODS: [Mood, string][] = [["calm", "보통"], ["cheer", "오늘 마감(응원)"], ["excited", "모두 해결(신남)"], ["welcome", "오랜만(반가움)"], ["sleepy", "밤늦게(졸림)"]];
const LINES = ["오늘 마감 1개, 의견을 기다리는 논의가 1개 있어요.", "주제 3개를 정리했어요. 해결 1개, 확인 필요 2개예요."];

export function DevLive() {
  const [base, setBase] = useState<Base>("idle");
  const [mood, setMood] = useState<Mood>("calm");
  const [analyzing, setAnalyzing] = useState(false);
  const [speaking, setSpeaking] = useState("");
  const [state, setState] = useState<SaidaState>("idle");
  const [n, setN] = useState(0);

  return (
    <section style={{ display: "grid", gridTemplateColumns: "320px 1fr", gap: 28, alignItems: "center", marginBottom: 32 }}
      onDragEnter={(e) => e.preventDefault()} onDragOver={(e) => e.preventDefault()}>
      <div style={{ display: "grid", placeItems: "center" }}>
        <LiveSaida size={280} base={base} mood={mood} analyzing={analyzing} speaking={speaking} onState={setState} label="사이다 누르기" />
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 10, fontSize: 14 }}>
        <p role="status">지금 상태: <strong data-testid="state">{state}</strong> (누르기 → 튀기, 2초 안에 4번 → 어지러움, 누른 채 문지르기 → 좋아함, 45초 가만히 → 졸음, 90초 → 잠듦)</p>
        <div className="chip-group">{BASES.map(([b, l]) => <button key={b} type="button" className={`chip ${base === b ? "is-on" : ""}`} onClick={() => setBase(b)}>{l}</button>)}</div>
        <div className="chip-group">{MOODS.map(([v, l]) => <button key={v} type="button" className={`chip ${mood === v ? "is-on" : ""}`} onClick={() => setMood(v)}>{l}</button>)}</div>
        <div className="chip-group">
          <button type="button" className={`chip ${analyzing ? "is-on" : ""}`} onClick={() => setAnalyzing((v) => !v)}>{analyzing ? "분석 끝내기(완료 튀기)" : "분석 시작(기포)"}</button>
          <button type="button" className="chip" onClick={() => { setN((x) => x + 1); setSpeaking(`${LINES[n % 2]}​${n}`); }}>말하기</button>
          <button type="button" className="chip" onClick={() => {
            const h = document.documentElement;
            h.dataset.motion = h.dataset.motion === "reduce" ? "" : "reduce";
            window.dispatchEvent(new Event("saida-motion"));
          }}>움직임 줄이기 켜기/끄기</button>
        </div>
        <p className="muted small">파일을 이 칸 위로 끌어오면 반기고 눈으로 따라봐요(놓아도 읽지 않음). 움직임 줄이기 설정이면 PNG로 바뀌어요.</p>
      </div>
    </section>
  );
}
