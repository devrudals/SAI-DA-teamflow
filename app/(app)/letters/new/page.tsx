"use client";

// 화면 6. 마음의 편지 쓰기: 털어놓기 → 순화안 검토 → 받는 사람·익명 선택 → 승인 후 보내기
import { useState } from "react";
import Link from "next/link";
import { Badge, Callout, Card, PageTitle } from "@/components/ui";
import { ScreenState } from "@/components/ScreenState";
import { StatusFigure } from "@/components/Saida";
import { ME, MOCK_LETTER_SAMPLES, MOCK_MEMBERS } from "@/lib/mock/data";
import type { SoftenResult } from "@/lib/mock/types";

type Step = "write" | "risk" | "review" | "sent" | "cancelled";
const MAX_LEN = 1000;

export default function NewLetterPage() {
  const [step, setStep] = useState<Step>("write");
  const [original, setOriginal] = useState("");
  const [result, setResult] = useState<SoftenResult | null>(null);
  const [softened, setSoftened] = useState("");
  const [recipient, setRecipient] = useState("");
  const [anonymous, setAnonymous] = useState(true);
  const [confirmed, setConfirmed] = useState(false);
  const [retryNote, setRetryNote] = useState("");

  const others = MOCK_MEMBERS.filter((m) => !m.isMe);
  const recipientLabel = recipient === "team" ? "팀 전체" : others.find((m) => m.id === recipient)?.name;

  function soften() {
    const sample = MOCK_LETTER_SAMPLES.find((s) => s.text === original.trim());
    // 예시 데이터 모드: 준비된 예시 문장만 순화 결과가 있다. 그 외에는 원문을 그대로 둔다(내용을 지어내지 않음).
    const r: SoftenResult = sample?.result ?? {
      softened: original.trim(),
      changes: [],
      keptRequests: [],
      riskFlag: { flagged: false, reason: null },
    };
    setResult(r);
    setSoftened(r.softened);
    setConfirmed(false);
    setRetryNote(sample ? "" : "예시 데이터 모드에서는 준비된 예시 문장만 순화돼요. 지금은 원문을 그대로 보여 줘요.");
    setStep(r.riskFlag.flagged ? "risk" : "review");
  }

  function reset() {
    setStep("write");
    setOriginal("");
    setResult(null);
    setSoftened("");
    setRecipient("");
    setAnonymous(true);
    setConfirmed(false);
    setRetryNote("");
  }

  return (
    <>
      <PageTitle title="마음의 편지 쓰기" desc="직접 하기 어려운 말을 사이다에게 털어놓으면, 받는 사람이 받아들이기 쉬운 말로 다듬어 '사이다' 이름으로 전해요." />
      <ScreenState emptyTitle="편지를 쓸 팀이 없어요" emptyDesc="팀에 들어간 뒤 편지를 쓸 수 있어요.">
        <ol className="steps" aria-label="진행 단계">
          {["털어놓기", "검토", "받는 사람·보내기"].map((label, i) => {
            const idx = step === "write" ? 0 : step === "risk" || step === "review" ? 1 : 2;
            return <li key={label} className={i <= idx ? "is-on" : ""}>{label}</li>;
          })}
        </ol>

        {step === "write" && (
          <Card title="1. 털어놓기">
            <StatusFigure mood="talking" size={56}>
              <p>하기 어려운 말, 저에게 먼저 털어놓아 보세요.</p>
              <p className="field-help">원문은 나만 볼 수 있어요. 받는 사람에게는 내가 승인한 순화본만 가요.</p>
            </StatusFigure>
            <div className="chip-group" aria-label="예시 문장">
              {MOCK_LETTER_SAMPLES.map((s) => (
                <button key={s.label} type="button" className="chip" onClick={() => setOriginal(s.text)}>
                  예시: {s.label}
                </button>
              ))}
            </div>
            <label className="field">
              <span className="field-label">하고 싶은 말</span>
              <textarea rows={5} maxLength={MAX_LEN} value={original} onChange={(e) => setOriginal(e.target.value)} placeholder="편하게 써 주세요. 거친 표현이어도 괜찮아요." />
              <span className="field-help">{original.length}/{MAX_LEN}자</span>
            </label>
            <button type="button" className="btn btn-primary" disabled={!original.trim()} onClick={soften}>
              사이다에게 다듬기 요청
            </button>
          </Card>
        )}

        {step === "risk" && result && (
          <Card title="잠깐만요">
            <Callout tone="warning" title="이 내용은 순화해서 전하기보다 다른 도움이 필요할 수 있어요">
              <StatusFigure mood="worried" size={48}>{result.riskFlag.reason}</StatusFigure>
            </Callout>
            <p className="field-help">이 안내와 선택지는 임시 정책이에요. 심각한 내용을 어떻게 처리할지는 팀에서 정한 뒤 바뀔 수 있어요.</p>
            <div className="btn-row">
              <button type="button" className="btn btn-secondary" onClick={() => setStep("review")}>그래도 다듬기</button>
              <button type="button" className="btn btn-ghost" onClick={() => setStep("cancelled")}>보내지 않기</button>
            </div>
          </Card>
        )}

        {step === "review" && result && (
          <>
            <Card title="2. 검토 — 원문과 순화본 비교">
              <StatusFigure mood="talking" size={48}>
                <p>이렇게 다듬어 봤어요. 바뀐 부분을 확인해 주세요.</p>
              </StatusFigure>
              {retryNote && <Callout tone="info">{retryNote}</Callout>}
              <div className="compare">
                <div>
                  <h3 className="compare-label">원문 <Badge>나만 보기</Badge></h3>
                  <p className="compare-original">{original}</p>
                </div>
                <div>
                  <h3 className="compare-label">순화본 <Badge tone="primary">받는 사람에게 갈 내용</Badge></h3>
                  <label className="sr-only" htmlFor="softened">순화본 직접 고치기</label>
                  <textarea id="softened" rows={5} maxLength={MAX_LEN} value={softened} onChange={(e) => { setSoftened(e.target.value); setConfirmed(false); }} />
                  <p className="field-help">직접 고칠 수 있어요.</p>
                </div>
              </div>

              <h3 className="sub-title">바뀐 부분</h3>
              {result.changes.length === 0 ? (
                <p className="muted small">바뀐 부분이 없어요.</p>
              ) : (
                <ul className="changes">
                  {result.changes.map((c) => (
                    <li key={c.from}>
                      <p><del>{c.from}</del> → <ins>{c.to}</ins></p>
                      <p className="muted small">{c.reason}</p>
                    </li>
                  ))}
                </ul>
              )}

              <h3 className="sub-title">그대로 지킨 요청</h3>
              {result.keptRequests.length === 0 ? (
                <p className="muted small"><span className="missing">정보 없음</span></p>
              ) : (
                <ul className="kept">
                  {result.keptRequests.map((k) => <li key={k}>{k}</li>)}
                </ul>
              )}

              <div className="btn-row">
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setRetryNote("(예시) 다시 다듬기는 9단계에서 AI와 연결돼요. 지금은 같은 결과를 보여 줘요.")}>
                  다시 다듬기
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setStep("write")}>원문 고치기</button>
              </div>
            </Card>

            <Card title="3. 받는 사람·보내기">
              <label className="field">
                <span className="field-label">받는 사람</span>
                <select value={recipient} onChange={(e) => { setRecipient(e.target.value); setConfirmed(false); }}>
                  <option value="">선택해 주세요</option>
                  {others.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                  <option value="team">팀 전체</option>
                </select>
              </label>

              <label className="checkbox">
                <input type="checkbox" checked={anonymous} onChange={(e) => { setAnonymous(e.target.checked); setConfirmed(false); }} />
                익명으로 보내기
              </label>
              <Callout tone="info">
                {anonymous
                  ? `익명이어도 ${MOCK_MEMBERS.length}명처럼 작은 팀에서는 내용이나 말투로 보낸 사람이 짐작될 수 있어요.`
                  : `보낸 사람이 '${ME.name}'(으)로 표시돼요.`}
              </Callout>

              <label className="checkbox">
                <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} disabled={!recipient || !softened.trim()} />
                순화본과 받는 사람을 확인했고, 이대로 보낼게요
              </label>

              <button type="button" className="btn btn-primary" disabled={!confirmed || !recipient || !softened.trim()} onClick={() => setStep("sent")}>
                승인하고 보내기
              </button>
              <p className="field-help">승인 전에는 아무에게도 전달되지 않아요. 받는 사람이 읽었는지는 기록하지도, 보여 주지도 않아요.</p>
            </Card>
          </>
        )}

        {step === "sent" && (
          <Card title="보냈어요 (예시)">
            <StatusFigure mood="great" size={56}>
              <p>승인한 순화본을 전했어요.</p>
            </StatusFigure>
            <p>
              {recipientLabel}에게 &lsquo;사이다&rsquo; 이름으로 순화본을 전했어요. {anonymous ? "보낸 사람은 익명으로 표시돼요." : `보낸 사람은 ${ME.name}(으)로 표시돼요.`}
            </p>
            <p className="muted small">예시 데이터라 실제로 전달되지는 않았어요. 카톡 알림에는 편지 내용 없이 &ldquo;사이다에게서 편지가 도착했어요&rdquo;와 링크만 가요.</p>
            <div className="btn-row">
              <Link href="/letters" className="btn btn-secondary">편지함 보기</Link>
              <button type="button" className="btn btn-ghost" onClick={reset}>새 편지 쓰기</button>
            </div>
          </Card>
        )}

        {step === "cancelled" && (
          <Card title="보내지 않았어요">
            <p>편지는 누구에게도 전달되지 않았어요.</p>
            <button type="button" className="btn btn-ghost" onClick={reset}>처음으로</button>
          </Card>
        )}
      </ScreenState>
    </>
  );
}
