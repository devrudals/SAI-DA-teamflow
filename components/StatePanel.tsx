"use client";

// 개발·시연용 상태 미리보기 패널. 실제 서비스 화면에는 넣지 않는다.
import { useState } from "react";
import { useDemoState, type ScreenState } from "@/lib/demo-state";
import { useDemoScene } from "@/lib/client/demo-scene";

const SCREENS: { value: ScreenState; label: string }[] = [
  { value: "normal", label: "정상" },
  { value: "loading", label: "로딩" },
  { value: "empty", label: "빈 화면" },
  { value: "error", label: "오류" },
];

export function StatePanel() {
  const [open, setOpen] = useState(false);
  const demo = useDemoState();
  if (useDemoScene()?.present) return null; // 발표 모드(?present=1)에서는 숨김(P12)

  return (
    <div className="state-panel">
      <button
        type="button"
        className="state-panel-toggle"
        aria-expanded={open}
        aria-controls="state-panel-body"
        onClick={() => setOpen((v) => !v)}
      >
        상태 미리보기
      </button>
      {open && (
        <div id="state-panel-body" className="state-panel-body">
          <fieldset>
            <legend>화면 상태</legend>
            {SCREENS.map((s) => (
              <label key={s.value} className="radio">
                <input
                  type="radio"
                  name="demo-screen"
                  checked={demo.screen === s.value}
                  onChange={() => demo.set({ screen: s.value })}
                />
                {s.label}
              </label>
            ))}
          </fieldset>
          <fieldset>
            <legend>조건</legend>
            <label className="checkbox">
              <input
                type="checkbox"
                checked={demo.consentIncomplete}
                onChange={(e) => demo.set({ consentIncomplete: e.target.checked })}
              />
              분석 동의 미완료
            </label>
            <label className="checkbox">
              <input
                type="checkbox"
                checked={demo.kakaoNotConsented}
                onChange={(e) => demo.set({ kakaoNotConsented: e.target.checked })}
              />
              카톡 알림 미동의
            </label>
          </fieldset>
          <p className="state-panel-note">시연용 패널이에요. 실제 서비스에는 표시되지 않아요.</p>
        </div>
      )}
    </div>
  );
}
