"use client";

// 팀 현황 화면(/team, /demo/team 공통). 팀원 모두가 보는 화면이라 개인 요청·리마인드·편지는 없다.
import { useEffect, useState } from "react";
import { DemoLockedButton } from "@/components/DemoLocked";
import { ErrorCard, LoadingCard, NoTeamCard, SignInCard, TeamPicker } from "@/components/RealState";
import { TeamPanel } from "@/components/team/TeamPanel";
import { useBoard, useMine, useSource, useToday } from "@/lib/client/source";
import { api, json } from "@/lib/client/teams";

export function TeamScreen() {
  const { demo } = useSource();
  const mine = useMine();
  const today = useToday();
  const { board, failed, reload } = useBoard(mine.state === "ready" && mine.teamId ? mine.teamId : null);
  // 개인 요청 링크(/team?station=d:…)로 들어오면 그 역을 연다(주소는 화면이 뜬 뒤에만 읽음)
  const [station, setStation] = useState<string | null>(null);
  useEffect(() => {
    const v = new URLSearchParams(window.location.search).get("station");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 화면이 뜬 뒤 주소를 한 번 읽음
    if (v && /^[tdn]:[\w-]{1,64}$/.test(v)) setStation(v);
  }, []);
  return (
    <>
      {mine.state !== "ready" || !mine.team ? <h1 className="sr-only">팀 현황</h1> : null}
      {mine.state === "loading" && <LoadingCard />}
      {mine.state === "error" && <ErrorCard onRetry={mine.reload} />}
      {mine.state === "signed-out" && <SignInCard next="/team" />}
      {mine.state === "ready" && !mine.team && <NoTeamCard />}
      {mine.state === "ready" && mine.team && (
        <>
          {mine.teams.length > 1 && <TeamPicker teams={mine.teams} teamId={mine.teamId} onChange={mine.setTeamId} />}
          {failed ? <ErrorCard onRetry={reload} /> : !board || !today ? <LoadingCard /> : (
            <TeamPanel board={board} today={today} standalone onChanged={reload} openStation={station}>
              {board.myRole === "leader" && (demo ? <div className="btn-row"><DemoLockedButton className="btn btn-ghost btn-sm">팀 공지 올리기</DemoLockedButton></div> : <NoticeForm teamId={board.teamId} onPosted={reload} />)}
            </TeamPanel>
          )}
        </>
      )}
    </>
  );
}

// 팀장만: 팀 전체 공지·의견 요청 올리기(팀원 모두가 이 화면에서 봄)
function NoticeForm({ teamId, onPosted }: { teamId: string; onPosted: () => Promise<void> }) {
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
      {form}
      {msg && <p className="field-help" aria-live="polite">{msg}</p>}
    </>
  );
}
