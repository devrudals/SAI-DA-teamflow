"use client";

// 미리보기 상태에 따라 로딩·빈 화면·오류를 보여 주고, 정상일 때만 children을 그린다.
import { useDemoState } from "@/lib/demo-state";
import { Saida } from "./Saida";

export function ScreenState({ emptyTitle, emptyDesc, children }: {
  emptyTitle: string;
  emptyDesc?: React.ReactNode;
  children: React.ReactNode;
}) {
  const { screen, set } = useDemoState();

  if (screen === "loading") {
    return (
      <div className="state-box" role="status" aria-live="polite">
        <div className="status-figure">
          <Saida mood="thinking" size={48} />
          <p>불러오고 있어요…</p>
        </div>
        <div className="skeleton skeleton-lg" />
        <div className="skeleton" />
        <div className="skeleton" />
        <div className="skeleton skeleton-short" />
      </div>
    );
  }

  if (screen === "empty") {
    return (
      <div className="state-box state-empty">
        <Saida mood="sleep" size={88} />
        <p className="state-title">{emptyTitle}</p>
        {emptyDesc && <p className="state-desc">{emptyDesc}</p>}
      </div>
    );
  }

  if (screen === "error") {
    return (
      <div className="state-box state-error" role="alert">
        <Saida mood="worried" size={88} />
        <p className="state-title">정보를 불러오지 못했어요</p>
        <p className="state-desc">(예시 오류) 네트워크 연결을 확인한 뒤 다시 시도해 주세요. 계속되면 잠시 후 다시 열어 주세요.</p>
        <button type="button" className="btn btn-secondary" onClick={() => set({ screen: "normal" })}>
          다시 시도
        </button>
      </div>
    );
  }

  return <>{children}</>;
}
