"use client";

// 화면 7. 편지함: 받은 편지(사이다 명의) / 보낸 편지(원문은 나만 보기) / 나에게 온 의견 요청. 읽음 표시는 어디에도 없다.
import { useState } from "react";
import Link from "next/link";
import { Badge, Card, Meta, PageTitle } from "@/components/ui";
import { ScreenState } from "@/components/ScreenState";
import { StatusFigure } from "@/components/Saida";
import { MOCK_MY_NUDGES, MOCK_RECEIVED_LETTERS, MOCK_SENT_LETTERS } from "@/lib/mock/data";
import { formatDateTime } from "@/lib/format";
import { useDemoScene } from "@/lib/client/demo-scene";
import { DEMO_LETTER } from "@/lib/demo/scenario";

type Tab = "received" | "sent" | "nudges";

const TABS: { value: Tab; label: string }[] = [
  { value: "received", label: "받은 편지" },
  { value: "sent", label: "보낸 편지" },
  { value: "nudges", label: "의견 요청" },
];

export default function LettersPage() {
  const [tab, setTab] = useState<Tab>("received");
  const [openOriginal, setOpenOriginal] = useState<Record<string, boolean>>({});
  const scene = useDemoScene();
  const sent = !!scene?.flow.letter.sent; // /demo 따라 보는 시연(P13): 하늘이 보낸 편지를 받는 사람(이도윤) 시점으로

  return (
    <>
      <PageTitle title="편지함" desc="이 편지함은 나만 볼 수 있어요." />
      <div className="page-actions">
        <Link href="/demo/letters/new" className="btn btn-primary">마음의 편지 쓰기</Link>
      </div>
      {sent && (
        <Card>
          <div className="received-demo" data-demo-target="received-letter">
            <p className="small muted">받는 사람 시점(예시): 이도윤의 편지함</p>
            <p className="letter-from"><strong>사이다</strong>가 전해요 <Badge>나에게</Badge></p>
            <p>{DEMO_LETTER.softened}</p>
            <p className="muted small"><Meta items={["보낸 사람 익명", "원문은 보낸 사람만 볼 수 있어요", "읽음 여부는 기록하지 않아요"]} /></p>
          </div>
        </Card>
      )}
      <ScreenState emptyTitle="편지함이 비어 있어요" emptyDesc="받은 편지, 보낸 편지, 의견 요청이 여기에 모여요.">
        <div className="tabs" role="tablist" aria-label="편지함">
          {TABS.map((t) => (
            <button key={t.value} type="button" role="tab" aria-selected={tab === t.value} className={`tab ${tab === t.value ? "is-active" : ""}`} onClick={() => setTab(t.value)}>
              {t.label}
            </button>
          ))}
        </div>

        {tab === "received" && (
          <Card>
            {MOCK_RECEIVED_LETTERS.length === 0 ? (
              <StatusFigure mood="sleep" size={64}>
                <p>받은 편지가 없어요.</p>
              </StatusFigure>
            ) : (
              <>
              <StatusFigure mood="default" size={48}>
                <p>사이다가 전해 드리는 편지예요. 원문이 아닌, 보낸 사람이 승인한 순화본이에요.</p>
              </StatusFigure>
              <ul className="list">
                {MOCK_RECEIVED_LETTERS.map((l) => (
                  <li key={l.id} className="letter">
                    <p className="letter-from">
                      <strong>사이다</strong>가 전해요 {l.toTeam ? <Badge tone="primary">팀 전체에게</Badge> : <Badge>나에게</Badge>}
                    </p>
                    <p>{l.softened}</p>
                    <p className="muted small"><Meta items={[`보낸 사람 ${l.senderLabel}`, formatDateTime(l.receivedAt)]} /></p>
                  </li>
                ))}
              </ul>
              </>
            )}
          </Card>
        )}

        {tab === "sent" && (
          <Card>
            <p className="field-help">원문은 나만 볼 수 있어요. 받는 사람이 읽었는지는 기록하지 않아요.</p>
            {MOCK_SENT_LETTERS.length === 0 ? (
              <p className="muted">보낸 편지가 없어요.</p>
            ) : (
              <ul className="list">
                {MOCK_SENT_LETTERS.map((l) => (
                  <li key={l.id} className="letter">
                    <p className="letter-from">
                      받는 사람 <strong>{l.recipientLabel}</strong> {l.anonymous ? <Badge>익명</Badge> : <Badge tone="primary">실명</Badge>}
                    </p>
                    <p>{l.softened}</p>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      aria-expanded={!!openOriginal[l.id]}
                      onClick={() => setOpenOriginal((p) => ({ ...p, [l.id]: !p[l.id] }))}
                    >
                      {openOriginal[l.id] ? "원문 숨기기" : "원문 보기 (나만 보기)"}
                    </button>
                    {openOriginal[l.id] && <p className="compare-original">{l.original}</p>}
                    <p className="muted small">보낸 시각 {formatDateTime(l.sentAt)}</p>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}

        {tab === "nudges" && (
          <Card>
            {MOCK_MY_NUDGES.length > 0 && (
              <StatusFigure mood="alert" size={48}>
                <p>의견을 기다리는 요청이 {MOCK_MY_NUDGES.length}건 있어요.</p>
              </StatusFigure>
            )}
            <p className="field-help">평가가 아닌 응답 요청이에요. 누가 받았는지는 다른 팀원과 팀장에게 보이지 않아요.</p>
            {MOCK_MY_NUDGES.length === 0 ? (
              <p className="muted">받은 요청이 없어요.</p>
            ) : (
              <ul className="list">
                {MOCK_MY_NUDGES.map((n) => (
                  <li key={n.id} className="nudge">
                    <p><strong>{n.topic}</strong> <Badge>{n.kind === "opinion_request" ? "의견 요청" : "마감 리마인드"}</Badge></p>
                    <p>{n.body}</p>
                    <p className="muted small"><Meta items={[formatDateTime(n.createdAt), <Link key="l" href={`/demo${n.linkPath}`} className="link">보러 가기</Link>]} /></p>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}
      </ScreenState>
    </>
  );
}
