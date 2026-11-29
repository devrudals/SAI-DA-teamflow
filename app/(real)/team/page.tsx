"use client";

// 화면 4. 팀 대시보드(실제 데이터, 팀 모두가 보는 화면): 팀 공지·마감순 일정·팀원별 업무·결정/미결정.
// 승인된 내용만 보여 준다. 개인 참여 요청·리마인드는 여기 없다(내 화면에서 본인만). 활동량 점수·순위는 넣지 않는다.
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Badge, Card, Missing, PageTitle, StatusBadge } from "@/components/ui";
import { StatusFigure } from "@/components/Saida";
import { ErrorCard, LoadingCard, NoTeamCard, SignInCard, TeamPicker } from "@/components/RealState";
import { api, json, useMyTeams } from "@/lib/client/teams";
import { dDay, formatDate, formatDateTime } from "@/lib/format";
import type { TaskStatus } from "@/lib/mock/types";

type Task = { id: string; title: string; assigneeUserId: string | null; assigneeNickname: string | null; due: string | null; dueComputed: boolean; status: TaskStatus };
type Decision = { id: string; content: string; kind: "decided" | "undecided"; createdAt: string };
type Notice = { id: string; kind: "notice" | "deadline" | "opinion_request"; title: string; body: string; createdAt: string; author: string };
type Member = { userId: string; nickname: string | null; role: string; isMe: boolean };
type TeamInfo = { lastUploadAt: string | null; myRole: string };

const NOTICE_LABEL: Record<Notice["kind"], string> = { notice: "공지", deadline: "마감 리마인드", opinion_request: "전체 의견 요청" };
const todaySeoul = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);

export default function TeamPage() {
  const { state, teams, team, teamId, setTeamId, reload } = useMyTeams();
  return (
    <>
      <PageTitle title="팀 대시보드" desc="팀원 모두가 보는 화면이에요. 승인된 내용만 올라와요." />
      {state === "loading" && <LoadingCard />}
      {state === "error" && <ErrorCard onRetry={reload} />}
      {state === "signed-out" && <SignInCard next="/team" />}
      {state === "ready" && !team && <NoTeamCard />}
      {state === "ready" && team && (
        <>
          <TeamPicker teams={teams} teamId={teamId} onChange={setTeamId} />
          <TeamBoard key={team.id} teamId={team.id} />
        </>
      )}
    </>
  );
}

function TeamBoard({ teamId }: { teamId: string }) {
  const [data, setData] = useState<{ info: TeamInfo; tasks: Task[]; decisions: Decision[]; notices: Notice[]; members: Member[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const [today, setToday] = useState("");

  const load = useCallback(async () => {
    const [i, t, d, n, m] = await Promise.all([
      api<TeamInfo>(`/api/teams/${teamId}`),
      api<{ items: Task[] }>(`/api/teams/${teamId}/tasks`),
      api<{ items: Decision[] }>(`/api/teams/${teamId}/decisions`),
      api<{ items: Notice[] }>(`/api/teams/${teamId}/notices`),
      api<{ items: Member[] }>(`/api/teams/${teamId}/members`),
    ]);
    if (!i.body.data || !t.body.data || !d.body.data || !n.body.data || !m.body.data) return setFailed(true);
    setData({ info: i.body.data, tasks: t.body.data.items, decisions: d.body.data.items, notices: n.body.data.items, members: m.body.data.items });
  }, [teamId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 마운트 때 오늘 날짜(화면이 뜬 뒤 계산)와 팀 데이터를 불러옴
    setToday(todaySeoul());
    load();
  }, [load]);

  if (failed) return <ErrorCard onRetry={() => { setFailed(false); load(); }} />;
  if (!data || !today) return <LoadingCard />;
  const { info, tasks, decisions, notices, members } = data;
  const leader = info.myRole === "leader";
  const empty = tasks.length === 0 && decisions.length === 0 && notices.length === 0;

  if (empty) {
    return (
      <>
        <Card>
          <StatusFigure mood="sleep" size={56}>
            <p><strong>아직 정리된 내용이 없어요.</strong></p>
            <p className="muted small">{info.lastUploadAt ? "올라온 대화를 분석하고 승인하면 여기에 모여요." : "대화 파일을 올려 주시면 업무와 결정 사항으로 정리해 드릴게요."}</p>
          </StatusFigure>
          <div className="btn-row">
            <Link className="btn btn-primary" href="/upload">{info.lastUploadAt ? "분석·승인하러 가기" : "대화 올리기"}</Link>
            <Link className="btn btn-ghost" href="/teams/new">팀원 초대하기</Link>
          </div>
        </Card>
        {leader && <NoticeForm teamId={teamId} onPosted={load} />}
        <FutureNote />
      </>
    );
  }

  const open = tasks.filter((t) => t.status !== "done");
  const unassigned = tasks.filter((t) => !t.assigneeUserId);

  return (
    <>
      {info.lastUploadAt && <p className="muted small">마지막 업로드 {formatDateTime(info.lastUploadAt)}</p>}
      <Card title="팀 공지·리마인드">
        {notices.length === 0 ? <p className="muted">아직 팀 공지가 없어요.</p> : (
          <ul className="list">
            {notices.slice(0, 10).map((n) => (
              <li key={n.id} className="notice-row">
                <Badge tone={n.kind === "deadline" ? "warning" : n.kind === "opinion_request" ? "primary" : "neutral"}>{NOTICE_LABEL[n.kind]}</Badge>
                <div>
                  <p className="task-title">{n.title}</p>
                  <p className="muted small">{n.body ? `${n.body} · ` : ""}{n.author} · {formatDateTime(n.createdAt)}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
        {leader && <NoticeForm teamId={teamId} onPosted={load} inline />}
      </Card>

      <div className="grid-2">
        <Card title="일정 (마감순)">
          {open.length === 0 ? <p className="muted">남은 업무가 없어요.</p> : (
            <ul className="list">
              {open.map((t) => (
                <li key={t.id} className="list-row">
                  <span><span className="dday">{dDay(t.due, today) ?? "D-?"}</span> {t.title}</span>
                  <span className="muted small">{t.due ? formatDate(t.due) : <Missing kind="check" />}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="팀원별 담당 업무">
          <ul className="list">
            {members.map((m) => {
              const mine = tasks.filter((t) => t.assigneeUserId === m.userId);
              return (
                <li key={m.userId} className="member-tasks">
                  <p className="task-title">{m.nickname ?? "닉네임 정보 없음"}{m.isMe && " (나)"}</p>
                  {mine.length === 0 ? <p className="muted small">맡은 업무 없음</p> : (
                    <ul className="member-task-list">{mine.map((t) => <li key={t.id}><span>{t.title}</span> <StatusBadge status={t.status} /></li>)}</ul>
                  )}
                </li>
              );
            })}
            {unassigned.length > 0 && (
              <li className="member-tasks">
                <p className="task-title">담당자 <Missing kind="check" /></p>
                <ul className="member-task-list">{unassigned.map((t) => <li key={t.id}><span>{t.title}</span> <StatusBadge status={t.status} /></li>)}</ul>
              </li>
            )}
          </ul>
          <p className="field-help">채팅량·활동량으로 기여도를 매기지 않아요.</p>
        </Card>
      </div>

      <div className="grid-2">
        <Card title="결정 사항"><DecisionList items={decisions.filter((d) => d.kind === "decided")} empty="아직 승인된 결정 사항이 없어요." /></Card>
        <Card title="미결정 사항"><DecisionList items={decisions.filter((d) => d.kind === "undecided")} empty="미결정 사항이 없어요." /></Card>
      </div>
      <FutureNote />
    </>
  );
}

function DecisionList({ items, empty }: { items: Decision[]; empty: string }) {
  if (!items.length) return <p className="muted">{empty}</p>;
  return <ul className="list">{items.map((d) => <li key={d.id}><p>{d.content}</p><p className="muted small">{formatDateTime(d.createdAt)}</p></li>)}</ul>;
}

function FutureNote() {
  return (
    <details className="more">
      <summary>앞으로 추가될 기능</summary>
      <p className="field-help">&ldquo;(논의 중) 어디 계신가요?&rdquo; 실시간 알림은 단톡방 실시간 연동이 필요해 아직 제공하지 않아요. 지금은 대화 파일을 올린 뒤 &ldquo;(논의 후) 의견을 주세요!&rdquo; 요청까지 지원해요.</p>
    </details>
  );
}

// 팀장만: 팀 전체 공지·의견 요청 올리기(팀원 모두가 이 화면에서 봄)
function NoticeForm({ teamId, onPosted, inline }: { teamId: string; onPosted: () => Promise<void>; inline?: boolean }) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<"notice" | "opinion_request">("notice");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  async function post(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const r = await api(`/api/teams/${teamId}/notices`, json("POST", { kind, title, body }));
    setMsg(r.body.message);
    setBusy(false);
    if (r.body.status === "ok") {
      setTitle("");
      setBody("");
      setOpen(false);
      await onPosted();
    }
  }

  const form = !open ? (
    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen(true)}>팀 공지 올리기</button>
  ) : (
    <form className="form" onSubmit={post}>
      <label className="field">
        <span className="field-label">종류</span>
        <select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
          <option value="notice">공지</option>
          <option value="opinion_request">전체 의견 요청</option>
        </select>
      </label>
      <label className="field">
        <span className="field-label">제목</span>
        <input value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={80} />
      </label>
      <label className="field">
        <span className="field-label">내용(선택)</span>
        <textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={500} rows={3} />
      </label>
      <div className="btn-row">
        <button type="submit" className="btn btn-secondary" disabled={busy || !title.trim()}>올리기</button>
        <button type="button" className="btn btn-ghost" onClick={() => setOpen(false)}>취소</button>
      </div>
    </form>
  );
  return (
    <>
      {inline ? form : <Card title="팀 공지">{form}</Card>}
      {msg && <p className="field-help" aria-live="polite">{msg}</p>}
    </>
  );
}
