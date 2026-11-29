"use client";

// 화면 3. 개인 메인 (나만 보는 화면)
import Link from "next/link";
import { Badge, Callout, Card, EvidenceList, Missing, PageTitle, StatusBadge } from "@/components/ui";
import { ScreenState } from "@/components/ScreenState";
import { DemoChat } from "@/components/DemoChat";
import { useDemoState } from "@/lib/demo-state";
import { ME, MOCK_LAST_ANALYSIS, MOCK_MY_NUDGES, MOCK_RECEIVED_LETTERS, MOCK_TASKS, MOCK_TODAY } from "@/lib/mock/data";
import { dDay, daysUntil, formatDate, formatDateTime } from "@/lib/format";

export default function HomePage() {
  const { kakaoNotConsented } = useDemoState();
  const myTasks = MOCK_TASKS.filter((t) => t.assigneeId === ME.id && t.status !== "done");
  const today = myTasks.filter((t) => t.due && daysUntil(t.due, MOCK_TODAY) <= 0);
  const week = myTasks.filter((t) => t.due && daysUntil(t.due, MOCK_TODAY) > 0 && daysUntil(t.due, MOCK_TODAY) <= 7);
  const later = myTasks.filter((t) => !t.due || daysUntil(t.due, MOCK_TODAY) > 7);

  return (
    <>
      <PageTitle
        title={`${ME.name} 님의 화면`}
        desc={<>이 화면은 나만 볼 수 있어요. 기준: 업로드 {MOCK_LAST_ANALYSIS.uploadId} ({MOCK_LAST_ANALYSIS.range}) · 분석 {formatDateTime(MOCK_LAST_ANALYSIS.analyzedAt)}</>}
      />

      {kakaoNotConsented && (
        <Callout tone="info" title="카톡 알림을 받지 않고 있어요">
          카카오톡 메시지 전송에 동의하지 않아 리마인드와 편지 도착 알림은 웹 편지함으로만 와요.{" "}
          <Link href="/demo/settings" className="link">설정에서 동의하기</Link>
        </Callout>
      )}

      <ScreenState emptyTitle="아직 내 업무가 없어요" emptyDesc="대화 파일을 올리고 분석 결과를 승인하면 내 업무가 여기에 정리돼요.">
        <div className="grid-2">
          <Card title="내 업무" action={<Link href="/demo/team" className="link">팀 전체 보기</Link>}>
            <TaskGroup label="오늘" tasks={today} emptyText="오늘 마감인 업무는 없어요." />
            <TaskGroup label="이번 주" tasks={week} emptyText="이번 주 마감인 업무는 없어요." />
            <TaskGroup label="이후·마감 미정" tasks={later} emptyText="없어요." />
          </Card>

          <div className="stack">
            <Card title="사이다에게서 온 편지" action={<Link href="/demo/letters" className="link">편지함</Link>}>
              {MOCK_RECEIVED_LETTERS.length === 0 ? (
                <p className="muted">받은 편지가 없어요.</p>
              ) : (
                <ul className="list">
                  {MOCK_RECEIVED_LETTERS.slice(0, 2).map((l) => (
                    <li key={l.id} className="letter-preview">
                      <p className="clamp-2">{l.softened}</p>
                      <p className="muted small">
                        {l.toTeam ? "팀 전체에게" : "나에게"} · 보낸 사람 {l.senderLabel} · {formatDateTime(l.receivedAt)}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card title="나에게 온 의견 요청" action={<Badge tone="neutral">나만 보기</Badge>}>
              {MOCK_MY_NUDGES.length === 0 ? (
                <p className="muted">받은 요청이 없어요.</p>
              ) : (
                <ul className="list">
                  {MOCK_MY_NUDGES.map((n) => (
                    <li key={n.id} className="nudge">
                      <p>
                        <strong>{n.topic}</strong>
                      </p>
                      <p>{n.body}</p>
                      <p className="muted small">
                        {formatDateTime(n.createdAt)} · <Link href={`/demo${n.linkPath}`} className="link">보러 가기</Link>
                      </p>
                    </li>
                  ))}
                </ul>
              )}
              <p className="field-help">이 요청은 평가가 아니에요. 누가 받았는지는 다른 팀원과 팀장에게 보이지 않아요.</p>
            </Card>
          </div>
        </div>

        <DemoChat />
      </ScreenState>
    </>
  );
}

function TaskGroup({ label, tasks, emptyText }: { label: string; tasks: typeof MOCK_TASKS; emptyText: string }) {
  return (
    <div className="task-group">
      <h3 className="task-group-label">{label}</h3>
      {tasks.length === 0 ? (
        <p className="muted small">{emptyText}</p>
      ) : (
        <ul className="list">
          {tasks.map((t) => {
            const d = dDay(t.due, MOCK_TODAY);
            return (
              <li key={t.id} className="task">
                <div className="task-main">
                  <span className={`dday ${d === "D-day" || d?.startsWith("D+") ? "is-urgent" : ""}`}>{d ?? "D-?"}</span>
                  <div>
                    <p className="task-title">{t.title}</p>
                    <p className="muted small">
                      마감 {t.due ? formatDate(t.due) : <Missing />}
                      {t.dueComputed && <> · <span className="computed">대화 속 상대 날짜로 계산</span></>}
                    </p>
                  </div>
                </div>
                <StatusBadge status={t.status} />
                <EvidenceList items={t.evidence} />
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
