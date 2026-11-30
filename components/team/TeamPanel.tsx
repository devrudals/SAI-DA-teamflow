"use client";

// 팀 현황(팀원 모두가 보는 정보): 이번 주 할 일 → 주제별 흐름 → 확인 필요 → 팀 공지.
// 넓은 화면 사이다 화면의 오른쪽 칸과 /team이 같이 쓴다. 개인 요청·리마인드·편지는 여기 없다.
// 14- R1: 새 타입(Board)으로 그리기까지. 고치기·되돌리기·바뀐 칸 강조는 R3·R4에서 붙인다.
import Link from "next/link";
import { createContext, useContext, useState } from "react";
import { api, json } from "@/lib/client/teams";
import { Badge, Meta, Missing, StatusBadge } from "@/components/ui";
import { StatusFigure } from "@/components/Saida";
import { formatDate, formatDateTime } from "@/lib/format";
import { boardIsEmpty, groupByTopic, isAiSummary, weekTodo, type Board, type BoardTask, type EvidenceMsg, type Provenance, type TopicGroup } from "@/lib/model/board";
import { dDayLabel } from "@/lib/saida/brief";
import { useSource } from "@/lib/client/source";

const NOTICE_LABEL = { notice: "공지", deadline: "마감 리마인드", opinion_request: "전체 의견 요청" } as const;

// standalone: /team처럼 이 패널이 화면 전체일 때 제목을 h1로 쓴다
// 방금 정리한 업로드(바뀐 칸 강조)와 되돌린 뒤 다시 불러오기를 안쪽 부품에 넘긴다
const Ctx = createContext<{ teamId: string; fresh: string | null; onChanged?: () => Promise<void> }>({ teamId: "", fresh: null });

export function TeamPanel({ board, today, figure = true, compact = false, standalone = false, highlightUpload = null, onChanged, children }: { board: Board; today: string; figure?: boolean; compact?: boolean; standalone?: boolean; highlightUpload?: string | null; onChanged?: () => Promise<void>; children?: React.ReactNode }) {
  return <Ctx.Provider value={{ teamId: board.teamId, fresh: highlightUpload, onChanged }}><Panel board={board} today={today} figure={figure} compact={compact} standalone={standalone}>{children}</Panel></Ctx.Provider>;
}

function Panel({ board, today, figure, compact, standalone, children }: { board: Board; today: string; figure: boolean; compact: boolean; standalone: boolean; children?: React.ReactNode }) {
  const { base } = useSource();

  if (boardIsEmpty(board)) {
    const text = board.lastUploadAt ? "올라온 대화를 정리하는 중이거나, 정리할 내용이 아직 없어요." : "대화 파일을 건네주시면 주제별로 정리해 둘게요.";
    return (
      <section className="panel" aria-labelledby="board-title">
        <PanelHead board={board} standalone={standalone} />
        {figure ? (
          <StatusFigure mood="sleep" size={56}><p>아직 정리된 내용이 없어요.</p><p className="muted small">{text}</p></StatusFigure>
        ) : <p className="muted">아직 정리된 내용이 없어요. {text}</p>}
        <div className="btn-row">
          <Link className="btn btn-secondary btn-sm" href={`${base}/home?give=1`}>대화 파일 건네기</Link>
          <Link className="btn btn-ghost btn-sm" href={`${base}/teams/new`}>팀원 초대하기</Link>
        </div>
        {children}
        <FutureNote />
      </section>
    );
  }

  const todo = weekTodo(board.tasks, today);
  const groups = groupByTopic(board);
  const open = groups.filter((g) => !g.resolved);
  const resolved = groups.filter((g) => g.resolved);
  const checks = board.clarifications.filter((c) => c.status === "open");

  return (
    <section className={`panel ${compact ? "panel-compact" : ""}`} aria-labelledby="board-title">
      <PanelHead board={board} standalone={standalone} />

      <div className="board-block">
        <h3 className="board-h">이번 주 할 일 <span className="muted small">{todo.length}개</span></h3>
        {todo.length === 0 ? <p className="muted small">이번 주에 마감인 일은 없어요.</p> : (
          <ul className="todo-list">
            {todo.map((t) => <TodoRow key={t.id} t={t} today={today} />)}
          </ul>
        )}
      </div>

      {open.map((g) => <TopicCard key={g.topic?.id ?? "loose"} g={g} today={today} />)}

      {checks.length > 0 && (
        <div className="board-block">
          <h3 className="board-h">확인 필요 <span className="muted small">{checks.length}개</span></h3>
          <ul className="bullet small">
            {checks.map((c) => <li key={c.id}>{c.taskTitle}: {c.field === "done" ? "끝났는지 분명하지 않아요" : `${c.field === "assignee" ? "담당자" : "마감"}${c.reason === "conflict" ? "가 대화에서 서로 달라요" : c.reason === "unknown_name" ? "가 팀원과 연결되지 않았어요" : "가 대화에 없어요"}`}</li>)}
          </ul>
        </div>
      )}

      {resolved.length > 0 && (
        <details className="more resolved">
          <summary>해결됨 {resolved.length}개</summary>
          {resolved.map((g) => <TopicCard key={g.topic?.id ?? "loose"} g={g} today={today} />)}
        </details>
      )}

      <div className="board-block">
        <h3 className="board-h">팀 공지·리마인드</h3>
        {board.notices.length === 0 ? <p className="muted small">아직 팀 공지가 없어요.</p> : (
          <ul className="list">
            {board.notices.slice(0, compact ? 3 : 10).map((n) => (
              <li key={n.id} className="notice-row">
                <Badge tone={n.kind === "deadline" ? "warning" : n.kind === "opinion_request" ? "primary" : "neutral"}>{NOTICE_LABEL[n.kind]}</Badge>
                <div>
                  <p className="task-title">{n.title}</p>
                  {n.body && <p className="small">{n.body}</p>}
                  <p className="muted small"><Meta items={[n.author, formatDateTime(n.createdAt)]} /></p>
                </div>
              </li>
            ))}
          </ul>
        )}
        {children}
      </div>
      <FutureNote />
    </section>
  );
}

function PanelHead({ board, standalone }: { board: Board; standalone: boolean }) {
  const H = standalone ? "h1" : "h2";
  return (
    <header className="panel-head">
      <H id="board-title" className="panel-title">팀 현황</H>
      <p className="muted small"><Meta items={[board.teamName, board.lastUploadAt && `마지막 파일 ${formatDateTime(board.lastUploadAt)}`]} /></p>
    </header>
  );
}

function TodoRow({ t, today }: { t: BoardTask; today: string }) {
  const label = dDayLabel(t.due, today);
  const { fresh } = useContext(Ctx);
  return (
    <li className={`todo-row ${fresh && t.uploadId === fresh ? "is-new" : ""}`}>
      <span className={`dday ${label === "오늘" || label.startsWith("D+") ? "is-urgent" : ""}`}>{label}</span>
      <span className="todo-title">{t.title}</span>
      <span className="todo-who small">{t.assignee ? t.assignee.name : <Missing kind="check" />}</span>
    </li>
  );
}

function AiMark({ p }: { p: Provenance }) {
  if (isAiSummary(p)) return <span className="ai-mark" title="대화를 근거로 AI가 정리했어요">AI 정리</span>;
  if (p.editedBy) return <span className="muted small">{p.editedBy.name} 님이 고침</span>;
  return null;
}

function Evidence({ items }: { items: EvidenceMsg[] }) {
  if (!items.length) return null;
  return (
    <details className="evidence">
      <summary>근거 {items.length}</summary>
      <ul>
        {items.map((e) => (
          <li key={e.messageId}>
            <p className="evidence-text">&ldquo;{e.text}&rdquo;</p>
            <p className="evidence-meta"><Meta items={[e.sender, formatDateTime(e.sentAt)]} /></p>
          </li>
        ))}
      </ul>
    </details>
  );
}

// 주제 한 장: 논의 → 쟁점 → 결정 → 다음 할 일
function TopicCard({ g, today }: { g: TopicGroup; today: string }) {
  const issues = g.decisions.filter((d) => d.kind === "undecided");
  const decided = g.decisions.filter((d) => d.kind === "decided");
  const { fresh } = useContext(Ctx);
  const isFresh = (p: Provenance) => !!fresh && p.uploadId === fresh;
  return (
    <article className={`topic-card ${g.resolved ? "is-resolved" : ""}`}>
      <header className="topic-head">
        <h3 className="topic-title">{g.topic?.title ?? "주제 없이 정리된 항목"}</h3>
        {g.resolved ? <Badge tone="success">해결됨</Badge> : g.topic && <AiMark p={g.topic} />}
      </header>
      <ol className="flow">
        {g.topic?.discussion && (
          <li className="flow-step"><span className="flow-label">논의</span><div><p>{g.topic.discussion}</p><Evidence items={g.topic.evidence} /></div></li>
        )}
        {issues.map((d) => (
          <li key={d.id} className={`flow-step ${isFresh(d) ? "is-new" : ""}`}><span className="flow-label is-issue">쟁점</span><div><p>{d.content}</p><FlowMeta p={d} ev={d.evidence} entity="decision" id={d.id} /></div></li>
        ))}
        {decided.map((d) => (
          <li key={d.id} className={`flow-step ${isFresh(d) ? "is-new" : ""}`}><span className="flow-label is-decided">결정</span><div><p>{d.content}</p><FlowMeta p={d} ev={d.evidence} entity="decision" id={d.id} /></div></li>
        ))}
        {g.tasks.map((t) => (
          <li key={t.id} className={`flow-step ${isFresh(t) ? "is-new" : ""}`}>
            <span className="flow-label is-task">할 일</span>
            <div>
              <p>{t.title} <StatusBadge status={t.status} /></p>
              <p className="muted small">
                <Meta items={[
                  t.assignee ? t.assignee.name : <Missing kind="check" />,
                  t.due ? (t.status === "done" ? formatDate(t.due) : `${formatDate(t.due)} (${dDayLabel(t.due, today)})`) : <Missing kind="check" />,
                  t.dueComputed && "상대 날짜로 계산",
                  t.assignedBy && `${t.assignedBy.name} 님이 담당을 정함`,
                ]} />
              </p>
              <FlowMeta p={t} ev={t.status === "done" && t.doneEvidence.length ? t.doneEvidence : t.evidence} entity="task" id={t.id} />
            </div>
          </li>
        ))}
      </ol>
    </article>
  );
}

function FlowMeta({ p, ev, entity, id }: { p: Provenance; ev: EvidenceMsg[]; entity: "task" | "decision"; id: string }) {
  return <div className="flow-meta"><AiMark p={p} /><Evidence items={ev} />{(p.uploadId || p.editedBy) && <RevertButton entity={entity} id={id} />}</div>;
}

// 항목 되돌리기(마지막 변경 하나 취소, 기록이 남고 다시 되돌릴 수 있음). 예시 화면에서는 보이지 않음
function RevertButton({ entity, id }: { entity: "task" | "decision"; id: string }) {
  const { demo } = useSource();
  const { teamId, onChanged } = useContext(Ctx);
  const [msg, setMsg] = useState("");
  if (demo || !onChanged) return null;
  return (
    <>
      <button type="button" className="link-button revert-link" onClick={async () => {
        const r = await api(`/api/teams/${teamId}/revert`, json("POST", { entity, id }));
        if (r.http === 200) await onChanged();
        else setMsg(r.body.message);
      }}>되돌리기</button>
      {msg && <span className="small give-msg is-warn" role="alert">{msg}</span>}
    </>
  );
}

function FutureNote() {
  return (
    <details className="more">
      <summary>앞으로 추가될 기능</summary>
      <p className="field-help">&ldquo;(논의 중) 어디 계신가요?&rdquo; 실시간 알림은 단톡방 실시간 연동이 필요해 아직 제공하지 않아요. 지금은 대화 파일을 건넨 뒤 &ldquo;(논의 후) 의견을 주세요!&rdquo; 요청까지 지원해요.</p>
    </details>
  );
}
