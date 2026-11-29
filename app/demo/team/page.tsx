"use client";

// 화면 4. 팀 대시보드 (팀 모두가 보는 화면). 활동량 점수·순위는 넣지 않는다.
import { useState } from "react";
import Link from "next/link";
import { Badge, Callout, Card, EvidenceList, Missing, PageTitle, StatusBadge } from "@/components/ui";
import { ScreenState } from "@/components/ScreenState";
import { StatusFigure } from "@/components/Saida";
import { MOCK_DECISIONS, MOCK_LAST_ANALYSIS, MOCK_MEMBERS, MOCK_NOTICES, MOCK_TASKS, MOCK_TODAY } from "@/lib/mock/data";
import type { NoticeKind, Task, TaskStatus } from "@/lib/mock/types";
import { dDay, formatDate, formatDateTime } from "@/lib/format";

const FILTERS: { value: TaskStatus | "all"; label: string }[] = [
  { value: "all", label: "전체" },
  { value: "planned", label: "예정" },
  { value: "in_progress", label: "진행 중" },
  { value: "done", label: "완료" },
  { value: "needs_check", label: "확인 필요" },
];

const NOTICE_LABEL: Record<NoticeKind, string> = {
  notice: "공지",
  deadline: "마감 리마인드",
  opinion_request: "전체 의견 요청",
};

const memberName = (id: string | null) => MOCK_MEMBERS.find((m) => m.id === id)?.name ?? null;

export default function TeamPage() {
  const [filter, setFilter] = useState<TaskStatus | "all">("all");
  const tasks = MOCK_TASKS.filter((t) => filter === "all" || t.status === filter);
  const schedule = [...MOCK_TASKS]
    .filter((t) => t.status !== "done")
    .sort((a, b) => (a.due ?? "9999").localeCompare(b.due ?? "9999"));
  const unassigned = MOCK_TASKS.filter((t) => !t.assigneeId);
  const deadlineCount = MOCK_NOTICES.filter((n) => n.kind === "deadline").length;

  return (
    <>
      <PageTitle
        title="팀 대시보드"
        desc={<>팀원 모두가 보는 화면이에요. 승인된 내용만 올라와요. 기준: 업로드 {MOCK_LAST_ANALYSIS.uploadId} ({MOCK_LAST_ANALYSIS.range}) · 분석 {formatDateTime(MOCK_LAST_ANALYSIS.analyzedAt)}</>}
      />
      <div className="page-actions">
        <Link href="/demo/teams/new" className="btn btn-ghost btn-sm">팀 정보·초대·동의 현황</Link>
      </div>
      <ScreenState emptyTitle="아직 정리된 업무가 없어요" emptyDesc="대화 파일을 올리고 분석 결과를 승인하면 업무와 결정 사항이 여기에 올라와요.">
        <Card title="팀 공지·리마인드">
          {deadlineCount > 0 && (
            <StatusFigure mood="alert" size={48}>
              <p>마감이 다가온 업무가 {deadlineCount}건 있어요.</p>
            </StatusFigure>
          )}
          <ul className="list">
            {MOCK_NOTICES.map((n) => (
              <li key={n.id} className="notice-row">
                <Badge tone={n.kind === "deadline" ? "warning" : n.kind === "opinion_request" ? "primary" : "neutral"}>{NOTICE_LABEL[n.kind]}</Badge>
                <div>
                  <p className="task-title">{n.title}</p>
                  <p className="muted small">{n.body} · {formatDateTime(n.createdAt)}</p>
                </div>
              </li>
            ))}
          </ul>
        </Card>

        <div className="grid-2">
          <Card title="일정 (마감순)">
            <ul className="list">
              {schedule.map((t) => (
                <li key={t.id} className="list-row">
                  <span>
                    <span className="dday">{dDay(t.due, MOCK_TODAY) ?? "D-?"}</span> {t.title}
                  </span>
                  <span className="muted small">{t.due ? formatDate(t.due) : <Missing kind="check" />}</span>
                </li>
              ))}
            </ul>
          </Card>

          <Card title="팀원별 담당 업무">
            <ul className="list">
              {MOCK_MEMBERS.map((m) => {
                const mine = MOCK_TASKS.filter((t) => t.assigneeId === m.id);
                return (
                  <li key={m.id} className="member-tasks">
                    <p className="task-title">{m.name}{m.isMe && " (나)"}</p>
                    {mine.length === 0 ? (
                      <p className="muted small">맡은 업무 없음</p>
                    ) : (
                      <ul className="member-task-list">
                        {mine.map((t) => (
                          <li key={t.id}>
                            <span>{t.title}</span> <StatusBadge status={t.status} />
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                );
              })}
              {unassigned.length > 0 && (
                <li className="member-tasks">
                  <p className="task-title">담당자 <Missing kind="check" /></p>
                  <ul className="member-task-list">
                    {unassigned.map((t) => (
                      <li key={t.id}><span>{t.title}</span> <StatusBadge status={t.status} /></li>
                    ))}
                  </ul>
                </li>
              )}
            </ul>
            <p className="field-help">채팅량·활동량으로 기여도를 매기지 않아요.</p>
          </Card>
        </div>

        <Card title="전체 업무">
          <div className="tabs" role="tablist" aria-label="업무 상태">
            {FILTERS.map((f) => (
              <button
                key={f.value}
                type="button"
                role="tab"
                aria-selected={filter === f.value}
                className={`tab ${filter === f.value ? "is-active" : ""}`}
                onClick={() => setFilter(f.value)}
              >
                {f.label}
              </button>
            ))}
          </div>
          {tasks.length === 0 ? (
            <p className="muted">이 상태의 업무가 없어요.</p>
          ) : (
            <ul className="list">
              {tasks.map((t) => <TaskRow key={t.id} task={t} />)}
            </ul>
          )}
        </Card>

        <div className="grid-2">
          <Card title="결정 사항">
            <DecisionList kind="decided" />
          </Card>
          <Card title="미결정 사항">
            <DecisionList kind="undecided" />
          </Card>
        </div>

        <Callout tone="info" title="앞으로 추가될 기능">
          &ldquo;(논의 중) 어디 계신가요?&rdquo; 실시간 알림은 단톡방 실시간 연동이 필요해 아직 제공하지 않아요. 지금은 대화 파일을 올린 뒤 &ldquo;(논의 후) 의견을 주세요!&rdquo; 요청까지 지원해요.
        </Callout>
      </ScreenState>
    </>
  );
}

function TaskRow({ task: t }: { task: Task }) {
  const assignee = memberName(t.assigneeId);
  return (
    <li className="task">
      <div className="task-main">
        <span className="dday">{dDay(t.due, MOCK_TODAY) ?? "D-?"}</span>
        <div>
          <p className="task-title">{t.title}</p>
          <p className="muted small">
            담당 {assignee ?? <Missing kind="check" />} · 마감 {t.due ? formatDate(t.due) : <Missing />}
            {t.dueComputed && <> · <span className="computed">상대 날짜로 계산</span></>}
          </p>
        </div>
      </div>
      <StatusBadge status={t.status} />
      <EvidenceList items={t.evidence} />
    </li>
  );
}

function DecisionList({ kind }: { kind: "decided" | "undecided" }) {
  const items = MOCK_DECISIONS.filter((d) => d.kind === kind);
  if (items.length === 0) return <p className="muted">없어요.</p>;
  return (
    <ul className="list">
      {items.map((d) => (
        <li key={d.id} className="decision">
          <p>{d.content}</p>
          <EvidenceList items={d.evidence} />
        </li>
      ))}
    </ul>
  );
}
