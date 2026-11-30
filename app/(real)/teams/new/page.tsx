"use client";

// 화면 2. 팀 만들기·참여·관리(실제 데이터): 팀 만들기, 초대 링크로 들어가기, 팀원·팀장, 초대 링크, 팀 삭제(팀장만)
import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { Badge, Callout, Card, PageTitle } from "@/components/ui";
import { StatusFigure } from "@/components/Saida";
import { ErrorCard, LoadingCard, SignInCard, TeamPicker } from "@/components/RealState";
import { api, json, useMyTeams } from "@/lib/client/teams";
import { formatDateTime } from "@/lib/format";

type Member = { userId: string; nickname: string | null; role: string; consentedAt: string | null; isMe: boolean };
type Counts = { members: number; messages: number; uploads: number; tasks: number; decisions: number; notices: number; letters: number; pending: number };

export default function TeamsPage() {
  return (
    <Suspense fallback={<LoadingCard />}>
      <TeamsInner />
    </Suspense>
  );
}

function TeamsInner() {
  const params = useSearchParams();
  const joinTeam = params.get("team");
  const joinCode = params.get("code");
  const { state, teams, team, teamId, setTeamId, reload } = useMyTeams();
  const [msg, setMsg] = useState<{ tone: "info" | "warning" | "danger"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function join() {
    if (!joinTeam || !joinCode) return;
    setBusy(true);
    const r = await api<{ id: string; joined: boolean }>(`/api/teams/${joinTeam}/join`, json("POST", { inviteCode: joinCode }));
    setMsg({ tone: r.body.status === "ok" ? "info" : "danger", text: r.body.message });
    setBusy(false);
    if (r.body.data) {
      setTeamId(r.body.data.id);
      await reload();
      history.replaceState(null, "", "/teams/new");
    }
  }

  const here = joinTeam && joinCode ? `/teams/new?team=${joinTeam}&code=${joinCode}` : "/teams/new";
  const alreadyIn = !!joinTeam && teams.some((t) => t.id === joinTeam);

  return (
    <>
      <PageTitle title="팀 만들기·관리" desc="팀을 만들거나 초대 링크로 들어오고, 팀원과 팀장을 확인해요." />
      {state === "loading" && <LoadingCard />}
      {state === "error" && <ErrorCard onRetry={reload} />}
      {state === "signed-out" && <SignInCard next={here} />}

      {state === "ready" && (
        <>
          {joinTeam && joinCode && !alreadyIn && (
            <Card>
              <StatusFigure mood="hello" size={56}>
                <p><strong>초대받은 팀이 있어요. 들어갈까요?</strong></p>
                <p className="muted small">들어가도 대화 분석 동의는 따로 해요.</p>
              </StatusFigure>
              <div className="btn-row">
                <button type="button" className="btn btn-primary" disabled={busy} onClick={join}>팀에 들어가기</button>
              </div>
            </Card>
          )}
          {msg && <Callout tone={msg.tone}>{msg.text}</Callout>}

          <TeamPicker teams={teams} teamId={teamId} onChange={setTeamId} />
          {team && <TeamManage key={team.id} teamId={team.id} teamName={team.name} myRole={team.role} onChanged={reload} onDeleted={async () => { await reload(); setMsg({ tone: "info", text: "팀을 지웠어요." }); }} />}

          <CreateTeam primary={!team && !(joinTeam && joinCode && !alreadyIn)} onCreated={async (id) => { setTeamId(id); await reload(); }} />
        </>
      )}
    </>
  );
}

function CreateTeam({ primary, onCreated }: { primary: boolean; onCreated: (id: string) => Promise<void> }) {
  const [name, setName] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const periodError = start && end && start > end ? "끝나는 날이 시작일보다 빨라요." : "";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const r = await api<{ id: string }>("/api/teams", json("POST", { name, startDate: start, endDate: end }));
    setMsg(r.body.message);
    setBusy(false);
    if (r.body.data) {
      setName("");
      await onCreated(r.body.data.id);
    }
  }

  return (
    <Card title="새 팀 만들기">
      <form className="form" onSubmit={submit}>
        <label className="field">
          <span className="field-label">팀 이름</span>
          <input value={name} onChange={(e) => setName(e.target.value)} required maxLength={40} placeholder="예: 생성형AI 7조" />
        </label>
        <div className="field-row">
          <label className="field">
            <span className="field-label">시작일</span>
            <input type="date" value={start} onChange={(e) => setStart(e.target.value)} required />
          </label>
          <label className="field">
            <span className="field-label">종료일</span>
            <input type="date" value={end} onChange={(e) => setEnd(e.target.value)} required />
          </label>
        </div>
        {periodError && <p className="field-error">{periodError}</p>}
        <button type="submit" className={`btn ${primary ? "btn-primary" : "btn-secondary"}`} disabled={busy || !name.trim() || !start || !end || !!periodError}>팀 만들기</button>
        <p className="field-help" aria-live="polite">{msg || "만든 사람이 첫 팀장이 돼요. 팀장은 여러 명 지정할 수 있어요."}</p>
      </form>
    </Card>
  );
}

function TeamManage({ teamId, teamName, myRole, onChanged, onDeleted }: { teamId: string; teamName: string; myRole: string; onChanged: () => Promise<void>; onDeleted: () => Promise<void> }) {
  const [members, setMembers] = useState<Member[]>([]);
  const [invite, setInvite] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const leader = myRole === "leader";

  const load = useCallback(async () => {
    const [m, i] = await Promise.all([
      api<{ items: Member[] }>(`/api/teams/${teamId}/members`),
      api<{ path: string }>(`/api/teams/${teamId}/invite`, { method: "POST" }),
    ]);
    setMembers(m.body.data?.items ?? []);
    setInvite(i.body.data ? `${location.origin}${i.body.data.path}` : "");
  }, [teamId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 팀이 바뀌면 팀원·초대 링크를 다시 불러옴
    load();
  }, [load]);

  async function makeLeader(userId: string) {
    setBusy(true);
    const r = await api(`/api/teams/${teamId}/members`, json("PATCH", { userId, role: "leader" }));
    setMsg(r.body.message);
    setBusy(false);
    await load();
    await onChanged();
  }

  async function rotate() {
    setBusy(true);
    const r = await api<{ path: string }>(`/api/teams/${teamId}/invite`, json("POST", { rotate: true }));
    setMsg(r.body.message);
    if (r.body.data) setInvite(`${location.origin}${r.body.data.path}`);
    setBusy(false);
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(invite);
      setMsg("초대 링크를 복사했어요. 단톡방에 붙여 넣어 주세요.");
    } catch {
      setMsg("복사하지 못했어요. 링크를 길게 눌러 직접 복사해 주세요.");
    }
  }

  const consented = members.filter((m) => m.consentedAt).length;

  return (
    <>
      <Card title={teamName} action={<Badge tone={consented === members.length && members.length > 0 ? "success" : "warning"}>분석 동의 {consented}/{members.length}명</Badge>}>
        <ul className="list">
          {members.map((m) => (
            <li key={m.userId} className="list-row">
              <span>
                {m.nickname ?? "닉네임 정보 없음"}{m.isMe && " (나)"} {m.role === "leader" && <Badge tone="primary">팀장</Badge>}
                <span className="muted small"> · {m.consentedAt ? `분석 동의 ${formatDateTime(m.consentedAt)}` : "분석 미동의"}</span>
              </span>
              {leader && m.role !== "leader" && (
                <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => makeLeader(m.userId)}>팀장으로 지정</button>
              )}
            </li>
          ))}
        </ul>
        <p className="field-help">분석 동의는 각자 <Link className="link" href="/home?give=1">사이다 화면</Link>에서 파일을 건넬 때 해요. 팀원 모두가 동의해야 분석해요.</p>
      </Card>

      <Card title="초대 링크">
        <div className="invite">
          <code className="invite-link">{invite || "불러오는 중…"}</code>
          <button type="button" className="btn btn-secondary" disabled={!invite} onClick={copy}>복사</button>
        </div>
        {leader && <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={rotate}>새 링크로 바꾸기</button>}
        <p className="field-help" aria-live="polite">{msg || "링크를 받은 사람은 카카오 로그인 후 이 팀에 들어올 수 있어요."}</p>
      </Card>

      {leader && <DeleteTeam teamId={teamId} teamName={teamName} onDeleted={onDeleted} />}
    </>
  );
}

function DeleteTeam({ teamId, teamName, onDeleted }: { teamId: string; teamName: string; onDeleted: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [counts, setCounts] = useState<Counts | null>(null);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function openConfirm() {
    setOpen(true);
    const r = await api<{ counts: Counts }>(`/api/teams/${teamId}`);
    setCounts(r.body.data?.counts ?? null);
  }

  async function remove() {
    setBusy(true);
    setErr("");
    const r = await api(`/api/teams/${teamId}`, json("DELETE", { confirmName: typed }));
    setBusy(false);
    if (r.body.status === "ok") return onDeleted();
    setErr(r.body.message);
  }

  return (
    <Card title="팀 데이터 삭제">
      {!open ? (
        <>
          <p className="muted small">팀장만 할 수 있어요. 지우면 되돌릴 수 없어요.</p>
          <button type="button" className="btn btn-danger-ghost" onClick={openConfirm}>팀 데이터 삭제</button>
        </>
      ) : (
        <div className="delete-confirm">
          <p><strong>이 팀의 데이터가 모두 지워져요.</strong></p>
          {counts ? (
            <ul className="bullet small">
              <li>팀원 {counts.members}명의 팀 참여 정보(계정은 남아요)</li>
              <li>대화 메시지 {counts.messages}개 · 업로드 기록 {counts.uploads}개 · 승인 대기 후보 {counts.pending}개</li>
              <li>업무 {counts.tasks}개 · 결정 사항 {counts.decisions}개 · 팀 공지 {counts.notices}개</li>
              <li>이 팀에서 오간 편지 {counts.letters}통(원문·순화본 모두) · 개인 요청·리마인드</li>
            </ul>
          ) : <p role="status" className="muted small">지울 내용을 세는 중…</p>}
          <label className="field">
            <span className="field-label">확인을 위해 팀 이름 &lsquo;{teamName}&rsquo;을 그대로 입력해 주세요</span>
            <input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
          </label>
          {err && <p className="field-error" role="alert">{err}</p>}
          <div className="btn-row">
            <button type="button" className="btn btn-danger" disabled={busy || typed.trim() !== teamName.trim()} onClick={remove}>팀 삭제하기</button>
            <button type="button" className="btn btn-ghost" onClick={() => { setOpen(false); setTyped(""); }}>취소</button>
          </div>
        </div>
      )}
    </Card>
  );
}
