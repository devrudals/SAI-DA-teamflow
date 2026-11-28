"use client";

// 화면 2. 팀 만들기·초대
import { useState } from "react";
import { Badge, Callout, Card, PageTitle } from "@/components/ui";
import { ScreenState } from "@/components/ScreenState";
import { StatusFigure } from "@/components/Saida";
import { useDemoState } from "@/lib/demo-state";
import { MOCK_MEMBERS, MOCK_TEAM } from "@/lib/mock/data";
import { formatDateTime } from "@/lib/format";

export default function TeamSetupPage() {
  const { consentIncomplete } = useDemoState();
  const [name, setName] = useState(MOCK_TEAM.name);
  const [start, setStart] = useState(MOCK_TEAM.startDate);
  const [end, setEnd] = useState(MOCK_TEAM.endDate);
  const [leaders, setLeaders] = useState<string[]>(
    MOCK_MEMBERS.filter((m) => m.roles.includes("leader")).map((m) => m.id),
  );
  const [copyMsg, setCopyMsg] = useState("");
  const [saved, setSaved] = useState(false);

  const members = MOCK_MEMBERS.map((m) =>
    consentIncomplete && m.id === "m5" ? { ...m, consentedAt: null } : m,
  );
  const consented = members.filter((m) => m.consentedAt).length;
  const periodError = start && end && start > end ? "끝나는 날이 시작일보다 빨라요." : "";
  const canSave = name.trim() !== "" && !periodError && leaders.length > 0;

  function toggleLeader(id: string) {
    setSaved(false);
    setLeaders((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(MOCK_TEAM.inviteLink);
      setCopyMsg("초대 링크를 복사했어요. (예시 링크라 실제로 열리지 않아요)");
    } catch {
      setCopyMsg("복사하지 못했어요. 링크를 길게 눌러 직접 복사해 주세요.");
    }
  }

  return (
    <>
      <PageTitle title="팀 만들기·초대" desc="팀 정보를 정하고 팀원을 초대해요. 팀장은 여러 명 지정할 수 있어요." />
      <ScreenState emptyTitle="아직 만든 팀이 없어요" emptyDesc="팀 이름과 기간을 정하고 초대 링크를 보내 보세요.">
        <Card title="팀 정보">
          <form
            className="form"
            onSubmit={(e) => {
              e.preventDefault();
              if (canSave) setSaved(true);
            }}
          >
            <label className="field">
              <span className="field-label">팀 이름</span>
              <input value={name} onChange={(e) => { setName(e.target.value); setSaved(false); }} required maxLength={40} />
            </label>
            <div className="field-row">
              <label className="field">
                <span className="field-label">시작일</span>
                <input type="date" value={start} onChange={(e) => { setStart(e.target.value); setSaved(false); }} />
              </label>
              <label className="field">
                <span className="field-label">종료일</span>
                <input type="date" value={end} onChange={(e) => { setEnd(e.target.value); setSaved(false); }} aria-invalid={!!periodError} />
              </label>
            </div>
            {periodError && <p className="field-error">{periodError}</p>}

            <fieldset className="field">
              <legend className="field-label">팀장 지정 (여러 명 가능)</legend>
              <div className="chip-group">
                {members.map((m) => (
                  <label key={m.id} className={`chip ${leaders.includes(m.id) ? "is-on" : ""}`}>
                    <input type="checkbox" checked={leaders.includes(m.id)} onChange={() => toggleLeader(m.id)} />
                    {m.name}
                    {m.isMe && " (나)"}
                  </label>
                ))}
              </div>
              {leaders.length === 0 && <p className="field-error">팀장을 한 명 이상 지정해 주세요.</p>}
              <p className="field-help">팀장과 해당 업무 담당자가 AI 분석 결과를 확정할 수 있어요.</p>
            </fieldset>

            <button type="submit" className="btn btn-primary" disabled={!canSave}>
              팀 정보 저장
            </button>
            <p className="form-result" aria-live="polite">
              {saved ? "저장했어요. (예시 데이터라 새로고침하면 처음 값으로 돌아가요)" : ""}
            </p>
          </form>
        </Card>

        <Card title="초대 링크">
          <div className="invite">
            <code className="invite-link">{MOCK_TEAM.inviteLink}</code>
            <button type="button" className="btn btn-secondary" onClick={copyLink}>
              복사
            </button>
          </div>
          <p className="field-help" aria-live="polite">{copyMsg || "링크를 받은 사람은 카카오 로그인 후 팀에 들어올 수 있어요."}</p>
        </Card>

        <Card
          title="대화 분석 동의 현황"
          action={<Badge tone={consented === members.length ? "success" : "warning"}>{consented}/{members.length}명 동의</Badge>}
        >
          {consented < members.length && (
            <Callout tone="warning" title="분석 동의 미완료">
              <StatusFigure mood="worried" size={48}>
                팀원 모두가 동의해야 대화를 분석할 수 있어요. 그 전까지 올린 파일은 저장만 되고 분석되지 않아요.
              </StatusFigure>
            </Callout>
          )}
          <ul className="list">
            {members.map((m) => (
              <li key={m.id} className="list-row">
                <span>
                  {m.name}
                  {m.isMe && " (나)"}
                  {leaders.includes(m.id) && <Badge tone="primary">팀장</Badge>}
                </span>
                {m.consentedAt ? (
                  <span className="muted">동의 · {formatDateTime(m.consentedAt)}</span>
                ) : (
                  <Badge tone="warning">미동의</Badge>
                )}
              </li>
            ))}
          </ul>
        </Card>
      </ScreenState>
    </>
  );
}
