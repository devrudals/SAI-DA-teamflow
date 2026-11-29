"use client";

// 화면 3. 개인 메인(실제 데이터, 나만 보는 화면): 내 업무·D-day, 사이다에게서 온 편지, 나에게 온 요청, 사이다 챗
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Badge, Callout, Card, Missing, PageTitle, StatusBadge } from "@/components/ui";
import { SaidaChat } from "@/components/SaidaChat";
import { NoTeamCard, SignInCard, TeamPicker } from "@/components/RealState";
import { useMyTeams } from "@/lib/client/teams";
import { dDay, formatDate, formatDateTime } from "@/lib/format";
import type { TaskStatus } from "@/lib/mock/types";

type Api<T> = { status: "ok" | "error"; data: T | null; message: string };
type Me = { id: string; nickname: string | null; kakao: { connected: boolean; talkMessageConsented?: boolean; notifyEnabled?: boolean } };
type Task = { id: string; title: string; assigneeUserId: string | null; due: string | null; dueComputed: boolean; status: TaskStatus };
type Letter = { id: string; softened: string; toTeam: boolean; senderLabel: string; sentAt: string };
type Nudge = { id: string; kind: string; topic: string; body: string; createdAt: string };

async function get<T>(path: string) {
  const r = await fetch(path);
  return { http: r.status, body: (await r.json()) as Api<T> };
}
const todaySeoul = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
const days = (due: string, today: string) => Math.round((new Date(`${due}T00:00:00+09:00`).getTime() - new Date(`${today}T00:00:00+09:00`).getTime()) / 86_400_000);

export default function HomePage() {
  const [state, setState] = useState<"loading" | "ready" | "signed-out" | "no-team" | "error">("loading");
  const [me, setMe] = useState<Me | null>(null);
  const { state: teamState, teams, teamId, setTeamId } = useMyTeams();
  const [tasks, setTasks] = useState<Task[]>([]);
  const [letters, setLetters] = useState<Letter[]>([]);
  const [nudges, setNudges] = useState<Nudge[]>([]);
  // 오늘 날짜는 화면이 뜬 뒤 브라우저에서 계산한다(그리는 중에 현재 시각을 읽으면 미리 렌더링이 깨짐)
  const [today, setToday] = useState("");

  const load = useCallback(async () => {
    const m = await get<Me>("/api/me");
    if (m.http === 401) return setState("signed-out");
    if (!m.body.data) return setState("error");
    setMe(m.body.data);
    const [l, n] = await Promise.all([get<{ items: Letter[] }>("/api/letters/inbox"), get<{ items: Nudge[] }>("/api/nudges")]);
    setLetters(l.body.data?.items ?? []);
    setNudges(n.body.data?.items ?? []);
    setState("ready");
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 마운트 때 오늘 날짜와 내 정보를 불러옴
    setToday(todaySeoul());
    load();
  }, [load]);

  useEffect(() => {
    if (!teamId || !me) return;
    get<{ items: Task[] }>(`/api/teams/${teamId}/tasks`).then((r) => setTasks((r.body.data?.items ?? []).filter((x) => x.assigneeUserId === me.id && x.status !== "done")));
  }, [teamId, me]);

  const group = (pred: (t: Task) => boolean) => (today ? tasks.filter(pred) : []);
  const todayTasks = group((t) => !!t.due && days(t.due, today) <= 0);
  const week = group((t) => !!t.due && days(t.due, today) > 0 && days(t.due, today) <= 7);
  const later = group((t) => !t.due || days(t.due, today) > 7);

  return (
    <>
      <PageTitle title={me?.nickname ? `${me.nickname} 님의 화면` : "내 화면"} desc="이 화면은 나만 볼 수 있어요." />
      <div><Badge tone="success">실제 데이터</Badge></div>

      {state === "loading" && <Card><p role="status">불러오는 중…</p></Card>}
      {state === "error" && <Callout tone="danger" title="정보를 불러오지 못했어요">잠시 후 새로고침해 주세요.</Callout>}
      {state === "signed-out" && <SignInCard next="/home" />}
      {state === "ready" && teamState === "ready" && !teamId && <NoTeamCard />}

      {state === "ready" && teamId && (
        <>
          {me && me.kakao.connected && !me.kakao.talkMessageConsented && (
            <Callout tone="info" title="카톡 알림을 받지 않고 있어요">
              카카오톡 메시지 전송에 동의하지 않아 리마인드와 편지 도착 알림은 웹 편지함으로만 와요. <Link href="/settings" className="link">동의하기</Link>
            </Callout>
          )}
          <TeamPicker teams={teams} teamId={teamId} onChange={setTeamId} />
          <div className="grid-2">
            <Card title="내 업무" action={<span className="muted small">승인된 업무만</span>}>
              {[["오늘", todayTasks, "오늘 마감인 업무는 없어요."], ["이번 주", week, "이번 주 마감인 업무는 없어요."], ["이후·마감 미정", later, "없어요."]].map(([label, list, empty]) => (
                <div className="task-group" key={label as string}>
                  <h3 className="task-group-label">{label as string}</h3>
                  {(list as Task[]).length === 0 ? <p className="muted small">{empty as string}</p> : (
                    <ul className="list">
                      {(list as Task[]).map((t) => {
                        const d = dDay(t.due, today);
                        return (
                          <li key={t.id} className="task">
                            <div className="task-main">
                              <span className={`dday ${d === "D-day" || d?.startsWith("D+") ? "is-urgent" : ""}`}>{d ?? "D-?"}</span>
                              <div>
                                <p className="task-title">{t.title}</p>
                                <p className="muted small">마감 {t.due ? formatDate(t.due) : <Missing />}{t.dueComputed && <> · <span className="computed">대화 속 상대 날짜로 계산</span></>}</p>
                              </div>
                            </div>
                            <StatusBadge status={t.status} />
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              ))}
            </Card>
            <div className="stack">
              <Card title="사이다에게서 온 편지" action={<Link href="/letters" className="link">편지함</Link>}>
                {letters.length === 0 ? <p className="muted">받은 편지가 없어요.</p> : (
                  <ul className="list">
                    {letters.slice(0, 2).map((l) => (
                      <li key={l.id} className="letter-preview">
                        <p className="clamp-2">{l.softened}</p>
                        <p className="muted small">{l.toTeam ? "팀 전체에게" : "나에게"} · 보낸 사람 {l.senderLabel} · {formatDateTime(l.sentAt)}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
              <Card title="나에게 온 요청" action={<Badge tone="neutral">나만 보기</Badge>}>
                {nudges.length === 0 ? <p className="muted">받은 요청이 없어요.</p> : (
                  <ul className="list">
                    {nudges.slice(0, 3).map((n) => (
                      <li key={n.id} className="nudge"><p><strong>{n.topic}</strong></p><p>{n.body}</p><p className="muted small">{formatDateTime(n.createdAt)}</p></li>
                    ))}
                  </ul>
                )}
                <p className="field-help">평가가 아닌 응답 요청이에요. 누가 받았는지는 다른 팀원과 팀장에게 보이지 않아요.</p>
              </Card>
            </div>
          </div>
          {teamId && <SaidaChat teamId={teamId} />}
        </>
      )}
    </>
  );
}
