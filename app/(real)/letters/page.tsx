"use client";

// 화면 7. 편지함(실제 데이터): 받은 편지(사이다 명의) / 보낸 편지(원문은 나만 보기) / 나에게 온 요청. 읽음 표시는 어디에도 없다.
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Badge, Callout, Card, Meta, PageTitle } from "@/components/ui";
import { StatusFigure } from "@/components/Saida";
import { formatDateTime } from "@/lib/format";

type Api<T> = { status: "ok" | "error"; data: T | null; message: string };
type Received = { id: string; softened: string; toTeam: boolean; teamName: string; senderLabel: string; sentAt: string };
type Sent = { id: string; original: string; softened: string | null; recipientLabel: string; anonymous: boolean; status: string; sentAt: string | null };
type Nudge = { id: string; topic: string; body: string; createdAt: string; linkPath: string | null };
type Tab = "received" | "sent" | "nudges";

const TABS: { value: Tab; label: string }[] = [
  { value: "received", label: "받은 편지" },
  { value: "sent", label: "보낸 편지" },
  { value: "nudges", label: "의견 요청" },
];
const STATUS: Record<string, string> = { sent: "보냄", draft: "초안(안 보냄)", held: "보내지 않음" };

async function get<T>(path: string) {
  const r = await fetch(path);
  return { http: r.status, body: (await r.json()) as Api<T> };
}

export default function LettersPage() {
  const [tab, setTab] = useState<Tab>("received");
  const [state, setState] = useState<"loading" | "ready" | "signed-out" | "error">("loading");
  const [received, setReceived] = useState<Received[]>([]);
  const [sent, setSent] = useState<Sent[]>([]);
  const [nudges, setNudges] = useState<Nudge[]>([]);
  const [openOriginal, setOpenOriginal] = useState<Record<string, boolean>>({});

  const load = useCallback(async () => {
    const [r, s, n] = await Promise.all([
      get<{ items: Received[] }>("/api/letters/inbox"),
      get<{ items: Sent[] }>("/api/letters/sent"),
      get<{ items: Nudge[] }>("/api/nudges"),
    ]);
    if (r.http === 401) return setState("signed-out");
    if (r.body.status !== "ok") return setState("error");
    setReceived(r.body.data?.items ?? []);
    setSent(s.body.data?.items ?? []);
    setNudges(n.body.data?.items ?? []);
    setState("ready");
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 마운트 때 서버에서 편지함을 불러옴
    load();
  }, [load]);

  return (
    <>
      <PageTitle title="편지함" desc="이 편지함은 나만 볼 수 있어요." />
      <div className="page-actions">
        <Badge tone="success">실제 데이터</Badge>
        <Link href="/letters/new" className="btn btn-primary">마음의 편지 쓰기</Link>
      </div>

      {state === "loading" && <Card><p role="status">불러오는 중…</p></Card>}
      {state === "error" && <Callout tone="danger" title="편지함을 불러오지 못했어요">잠시 후 새로고침해 주세요.</Callout>}
      {state === "signed-out" && (
        <Card title="로그인이 필요해요">
          <a className="btn btn-kakao" href="/api/auth/kakao/login?next=/letters">카카오로 로그인</a>
        </Card>
      )}

      {state === "ready" && (
        <>
          <div className="tabs" role="tablist" aria-label="편지함">
            {TABS.map((t) => (
              <button key={t.value} type="button" role="tab" aria-selected={tab === t.value} className={`tab ${tab === t.value ? "is-active" : ""}`} onClick={() => setTab(t.value)}>
                {t.label}
              </button>
            ))}
          </div>

          {tab === "received" && (
            <Card>
              {received.length === 0 ? (
                <StatusFigure mood="sleep" size={64}><p>받은 편지가 없어요.</p></StatusFigure>
              ) : (
                <>
                  <StatusFigure mood="default" size={48}><p>사이다가 전해 드리는 편지예요. 원문이 아닌, 보낸 사람이 승인한 순화본이에요.</p></StatusFigure>
                  <ul className="list">
                    {received.map((l) => (
                      <li key={l.id} className="letter">
                        <p className="letter-from"><strong>사이다</strong>가 전해요 {l.toTeam ? <Badge tone="primary">팀 전체에게</Badge> : <Badge>나에게</Badge>}</p>
                        <p>{l.softened}</p>
                        <p className="muted small"><Meta items={[l.teamName, `보낸 사람 ${l.senderLabel}`, formatDateTime(l.sentAt)]} /></p>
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
              {sent.length === 0 ? <p className="muted">보낸 편지가 없어요.</p> : (
                <ul className="list">
                  {sent.map((l) => (
                    <li key={l.id} className="letter">
                      <p className="letter-from">
                        받는 사람 <strong>{l.recipientLabel}</strong> {l.anonymous ? <Badge>익명</Badge> : <Badge tone="primary">실명</Badge>} <Badge tone={l.status === "sent" ? "success" : "neutral"}>{STATUS[l.status] ?? l.status}</Badge>
                      </p>
                      <p>{l.softened ?? <span className="missing">순화본 정보 없음</span>}</p>
                      <button type="button" className="btn btn-ghost btn-sm" aria-expanded={!!openOriginal[l.id]} onClick={() => setOpenOriginal((p) => ({ ...p, [l.id]: !p[l.id] }))}>
                        {openOriginal[l.id] ? "원문 숨기기" : "원문 보기 (나만 보기)"}
                      </button>
                      {openOriginal[l.id] && <p className="compare-original">{l.original}</p>}
                      <p className="muted small">{l.sentAt ? `보낸 시각 ${formatDateTime(l.sentAt)}` : "보내지 않음"}</p>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}

          {tab === "nudges" && (
            <Card>
              <p className="field-help">평가가 아닌 응답 요청이에요. 누가 받았는지는 다른 팀원과 팀장에게 보이지 않아요. (참여 요청은 10단계에서 연결돼요)</p>
              {nudges.length === 0 ? <p className="muted">받은 요청이 없어요.</p> : (
                <ul className="list">
                  {nudges.map((n) => (
                    <li key={n.id} className="nudge">
                      <p><strong>{n.topic}</strong></p>
                      <p>{n.body}</p>
                      <p className="muted small">{formatDateTime(n.createdAt)}</p>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}
        </>
      )}
    </>
  );
}
