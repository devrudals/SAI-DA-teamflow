"use client";

// 따라다니는 작은 사이다(설계 §4.5): 팀 현황·편지함에서도 모서리에 떠 있으면서 상황(그 화면의 상태 안내)에 반응하고,
// 누르면 같은 대화가 아래에서 올라온다(대화 기록은 사이다 화면과 같은 sessionStorage를 씀).
import { Suspense, useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { LiveSaida } from "./LiveSaida";
import { Talk } from "./SaidaScreen";
import { LoadingCard } from "@/components/RealState";
import { usePresence } from "@/lib/client/presence";
import { useBoard, useMine, useToday } from "@/lib/client/source";

export function FloatingSaida() {
  const { pose } = usePresence();
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const sheet = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const opener = btn.current;
    sheet.current?.querySelector<HTMLElement>("textarea, button, a")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
      // 시트 안에서만 Tab이 돌게
      if (e.key === "Tab" && sheet.current) {
        const f = [...sheet.current.querySelectorAll<HTMLElement>("a[href], button:not([disabled]), textarea, input, select, [tabindex]:not([tabindex='-1'])")];
        if (!f.length) return;
        if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
      }
    };
    document.addEventListener("keydown", onKey);
    document.documentElement.classList.add("sheet-open");
    return () => {
      document.removeEventListener("keydown", onKey);
      document.documentElement.classList.remove("sheet-open");
      (prev ?? opener)?.focus();
    };
  }, [open]);

  return (
    <>
      <button ref={btn} type="button" className="floating-saida" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
        <LiveSaida size={64} pose={pose ?? undefined} />
        <span className="sr-only">사이다와 대화 열기</span>
      </button>
      <div className={`sheet-backdrop ${open ? "is-open" : ""}`} onClick={() => setOpen(false)} aria-hidden="true" />
      <div ref={sheet} className={`sheet ${open ? "is-open" : ""}`} role="dialog" aria-modal="true" aria-labelledby="sheet-title" inert={!open}>
        <div className="sheet-head">
          <span className="sheet-grip" aria-hidden="true" />
          <h2 id="sheet-title" className="sheet-title">사이다와 대화</h2>
          <button type="button" className="pill-icon-btn" onClick={() => setOpen(false)}><X aria-hidden="true" /><span className="sr-only">닫기</span></button>
        </div>
        {open && <Suspense fallback={<LoadingCard />}><SheetTalk /></Suspense>}
      </div>
    </>
  );
}

function SheetTalk() {
  const mine = useMine();
  const today = useToday();
  const { board, reload } = useBoard(mine.state === "ready" && mine.teamId ? mine.teamId : null);
  if (mine.state !== "ready" || !mine.team || !mine.me || !board || !today) return <LoadingCard />;
  return (
    <Talk compact key={board.teamId} board={board} today={today} myId={mine.me.id} nudges={mine.nudges}
      kakaoOff={mine.me.kakao.connected && !mine.me.kakao.talkMessageConsented}
      iConsented={mine.team.iConsented} onTeamChanged={mine.reload} onBoardChanged={reload} />
  );
}
