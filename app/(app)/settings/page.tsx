"use client";

// 화면 8. 설정: 카톡 「나에게 보내기」 알림, 알림 받지 않는 시간, 데이터 삭제
import { useState } from "react";
import { Badge, Callout, Card, PageTitle } from "@/components/ui";
import { ScreenState } from "@/components/ScreenState";
import { StatusFigure } from "@/components/Saida";
import { useDemoState } from "@/lib/demo-state";
import { ME, MOCK_TEAM } from "@/lib/mock/data";

const HOURS = Array.from({ length: 24 }, (_, h) => h);

export default function SettingsPage() {
  const { kakaoNotConsented } = useDemoState();
  const [notifyOn, setNotifyOn] = useState(true);
  const [quietFrom, setQuietFrom] = useState("");
  const [quietTo, setQuietTo] = useState("");
  const [consentMsg, setConsentMsg] = useState("");
  const [savedMsg, setSavedMsg] = useState("");
  const isLeader = ME.roles.includes("leader");

  const effectiveOn = notifyOn && !kakaoNotConsented;
  const quietError = (quietFrom === "") !== (quietTo === "") ? "시작과 끝 시각을 모두 고르거나 모두 비워 주세요." : "";

  return (
    <>
      <PageTitle title="설정" />
      <ScreenState emptyTitle="설정을 불러올 수 없어요" emptyDesc="로그인 후 다시 열어 주세요.">
        <Card title="카카오톡 「나에게 보내기」 알림" action={<Badge tone={effectiveOn ? "success" : "neutral"}>{effectiveOn ? "켜짐" : "꺼짐"}</Badge>}>
          <p className="field-help">
            리마인드와 편지 도착 알림을 내 카카오톡 &lsquo;나와의 채팅방&rsquo;으로 보내요. 보낸 사람은 나 자신으로 표시되고, 제목에 &ldquo;사이:다&rdquo;가 붙어요. 편지 내용은 카톡에 넣지 않아요.
          </p>
          {kakaoNotConsented ? (
            <>
              <Callout tone="warning" title="카카오톡 메시지 전송에 동의하지 않았어요">
                <StatusFigure mood="worried" size={48}>
                  지금은 알림이 웹 편지함으로만 와요. 카톡으로 받으려면 추가 동의가 필요해요.
                </StatusFigure>
              </Callout>
              <button type="button" className="btn btn-kakao" onClick={() => setConsentMsg("(예시) 카카오 추가 동의는 6단계에서 연결돼요.")}>
                카카오톡 메시지 전송 동의하기
              </button>
              <p className="field-help" aria-live="polite">{consentMsg}</p>
            </>
          ) : (
            <label className="switch">
              <input type="checkbox" role="switch" checked={notifyOn} onChange={(e) => setNotifyOn(e.target.checked)} />
              <span>카톡 알림 받기</span>
            </label>
          )}
        </Card>

        <Card title="알림 받지 않는 시간">
          {kakaoNotConsented ? (
            <p className="field-help">이 시간에는 카톡 알림을 보내지 않고, 웹 편지함에만 넣어요.</p>
          ) : (
            <StatusFigure mood="sleep" size={48}>
              <p className="field-help">이 시간에는 카톡 알림을 보내지 않고, 웹 편지함에만 넣어요.</p>
            </StatusFigure>
          )}
          <div className="field-row">
            <label className="field">
              <span className="field-label">시작</span>
              <select value={quietFrom} onChange={(e) => { setQuietFrom(e.target.value); setSavedMsg(""); }}>
                <option value="">설정 안 함</option>
                {HOURS.map((h) => <option key={h} value={h}>{h}시</option>)}
              </select>
            </label>
            <label className="field">
              <span className="field-label">끝</span>
              <select value={quietTo} onChange={(e) => { setQuietTo(e.target.value); setSavedMsg(""); }}>
                <option value="">설정 안 함</option>
                {HOURS.map((h) => <option key={h} value={h}>{h}시</option>)}
              </select>
            </label>
          </div>
          {quietError && <p className="field-error">{quietError}</p>}
          <button type="button" className="btn btn-secondary" disabled={!!quietError} onClick={() => setSavedMsg("저장했어요. (예시 데이터라 새로고침하면 사라져요)")}>
            저장
          </button>
          <p className="field-help" aria-live="polite">{savedMsg}</p>
        </Card>

        <Card title="데이터 삭제">
          <DeleteBlock
            title="내 데이터 삭제"
            desc="내 계정, 카카오 연결 정보, 내가 쓴 편지 원문, 나에게 온 요청을 지워요. 되돌릴 수 없어요."
            confirmWord="삭제"
          />
          {isLeader && (
            <DeleteBlock
              title={`팀 데이터 삭제 (${MOCK_TEAM.name})`}
              desc="팀 대화 기록, 업무·결정 사항, 공지를 모두 지워요. 팀장만 할 수 있고 되돌릴 수 없어요."
              confirmWord="팀 삭제"
            />
          )}
        </Card>
      </ScreenState>
    </>
  );
}

function DeleteBlock({ title, desc, confirmWord }: { title: string; desc: string; confirmWord: string }) {
  const [stage, setStage] = useState<"idle" | "confirm" | "done">("idle");
  const [typed, setTyped] = useState("");

  return (
    <div className="delete-block">
      <h3 className="sub-title">{title}</h3>
      <p className="muted small">{desc}</p>
      {stage === "idle" && (
        <button type="button" className="btn btn-danger-ghost" onClick={() => setStage("confirm")}>{title}</button>
      )}
      {stage === "confirm" && (
        <div className="delete-confirm">
          <label className="field">
            <span className="field-label">확인을 위해 &lsquo;{confirmWord}&rsquo;를 입력해 주세요</span>
            <input value={typed} onChange={(e) => setTyped(e.target.value)} />
          </label>
          <div className="btn-row">
            <button type="button" className="btn btn-danger" disabled={typed !== confirmWord} onClick={() => setStage("done")}>삭제하기</button>
            <button type="button" className="btn btn-ghost" onClick={() => { setStage("idle"); setTyped(""); }}>취소</button>
          </div>
        </div>
      )}
      {stage === "done" && <p className="field-help" aria-live="polite">(예시) 삭제 요청을 받았어요. 실제 데이터는 지워지지 않았어요.</p>}
    </div>
  );
}
