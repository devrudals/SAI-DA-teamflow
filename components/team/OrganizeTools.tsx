"use client";

// 정리 도구(A55~A57): [주제 다시 묶기], [이 대화 다시 정리하기], 정리 실행 되돌리기, 대화 속 이름 연결.
// 모두 'AI 정리'로 반영하고 한 번에 되돌릴 수 있다. 새 업무·마감·담당자를 AI가 만들지 않는다(다시 정리는 대화에 근거가 있는 것만).
import Link from "next/link";
import { useState } from "react";
import { Loader, Shuffle } from "lucide-react";
import { api, json } from "@/lib/client/teams";
import { formatDateTime } from "@/lib/format";
import type { Board } from "@/lib/model/board";
import { useSource } from "@/lib/client/source";

type RegroupResult = { runId: string; topics: number; loose: number; moved: number; unassigned: number; renamed: number };
const FORMAT: Record<string, string> = { mac_csv: "카톡 CSV", document_md: "회의록(MD)", document_txt: "회의록(TXT)" };

export async function regroup(teamId: string): Promise<{ ok: true; r: RegroupResult } | { ok: false; message: string }> {
  const res = await api<RegroupResult>(`/api/teams/${teamId}/regroup`, { method: "POST" });
  return res.body.data ? { ok: true, r: res.body.data } : { ok: false, message: res.body.message };
}
export const regroupText = (r: RegroupResult) => `주제 ${r.topics}개로 묶었어요, 주제 없이 ${r.loose}개. 옮긴 항목 ${r.moved}개${r.renamed ? `, 대화에 없는 이름이라 바꾼 주제 ${r.renamed}개` : ""}.`;

export async function revertRun(teamId: string, runId: string): Promise<string> {
  const r = await api<{ reverted: number; note: string }>(`/api/teams/${teamId}/runs`, json("POST", { runId }));
  return r.body.data ? `${r.body.data.reverted}개를 되돌렸어요. ${r.body.data.note}` : r.body.message;
}

export function looseCount(board: Board) {
  const live = new Set(board.topics.map((t) => t.id));
  const free = (id: string | null) => !id || !live.has(id);
  return board.tasks.filter((t) => free(t.topicId)).length + board.decisions.filter((d) => free(d.topicId)).length;
}

export function OrganizeTools({ board, onChanged }: { board: Board; onChanged?: () => Promise<void> }) {
  const { demo } = useSource();
  const [busy, setBusy] = useState<"" | "regroup" | "reanalyze">("");
  const [msg, setMsg] = useState("");
  const [upload, setUpload] = useState(board.uploads?.[0]?.id ?? "");
  const [progress, setProgress] = useState("");
  const loose = looseCount(board);

  async function doRegroup() {
    setBusy("regroup"); setMsg("");
    const r = await regroup(board.teamId);
    setBusy("");
    setMsg(r.ok ? regroupText(r.r) : r.message);
    if (r.ok) await onChanged?.();
  }
  async function doReanalyze() {
    if (!upload) return;
    setBusy("reanalyze"); setMsg(""); setProgress("예전 정리를 숨기는 중…");
    const s = await api<{ uploadId: string; hidden: number; messages: number }>(`/api/teams/${board.teamId}/reanalyze`, json("POST", { uploadId: upload }));
    if (!s.body.data) { setBusy(""); setProgress(""); setMsg(s.body.message); return; }
    const id = s.body.data.uploadId;
    setProgress("주제 묶는 중…");
    type P = { total: number; ok: number; failed: number; pending: number; summary: { topics: number; resolved: number; checks: number }; ran?: number | null; failures: { reason: string }[] };
    const p = await api<P>(`/api/uploads/${id}/plan`, { method: "POST" });
    let cur = p.body.data;
    for (let i = 0; cur && i < 40 && cur.pending > 0; i++) {
      setProgress(`정리 ${cur.ok}/${cur.total}`);
      const b = await api<P>(`/api/uploads/${id}/batch`, { method: "POST" });
      if (!b.body.data) break;
      cur = b.body.data;
      await onChanged?.();
      if (b.body.data.ran === null) break;
    }
    setBusy(""); setProgress("");
    if (!cur) setMsg(p.body.message);
    else if (cur.failed || cur.pending) setMsg(`정리하지 못한 묶음이 있어요. ${cur.failures[0]?.reason ?? ""} 사이다 화면에서 다시 시도할 수 있어요.`);
    else setMsg(`다시 정리했어요. 주제 ${cur.summary.topics}개, 해결 ${cur.summary.resolved}개, 확인 필요 ${cur.summary.checks}개예요.`);
    await onChanged?.();
  }

  return (
    <div className="tools">
      <div className="tools-row">
        <div className="tools-text">
          <p className="tools-title"><Shuffle aria-hidden="true" />주제 다시 묶기</p>
          <p className="small muted">{loose > 0 ? `주제 없이 정리된 항목이 ${loose}개 있어요. ` : ""}사이다가 정리된 항목을 주제별로 다시 묶어요(AI 1번). 사람이 고친 항목은 그대로 두고, 한 번에 되돌릴 수 있어요.</p>
        </div>
        <button type="button" className="btn btn-primary btn-sm" disabled={demo || !!busy} onClick={doRegroup}>{busy === "regroup" ? <><Loader className="spin" aria-hidden="true" /> 묶는 중…</> : "주제 다시 묶기"}</button>
      </div>
      {(board.uploads?.length ?? 0) > 0 && (
        <div className="tools-row">
          <div className="tools-text">
            <p className="tools-title">이 대화 다시 정리하기</p>
            <p className="small muted">예전 방식으로 정리된 대화를 새 규칙으로 다시 정리해요. 그 파일의 AI 정리는 숨기고(사람이 고친 것은 그대로), 한 번에 되돌릴 수 있어요.</p>
            <label className="sr-only" htmlFor="re-upload">다시 정리할 대화</label>
            <select id="re-upload" value={upload} onChange={(e) => setUpload(e.target.value)} disabled={demo || !!busy}>
              {board.uploads!.map((u) => <option key={u.id} value={u.id}>{formatDateTime(u.createdAt)} {FORMAT[u.format] ?? u.format} 메시지 {u.messages}개</option>)}
            </select>
          </div>
          <button type="button" className="btn btn-secondary btn-sm" disabled={demo || !!busy || !upload} onClick={doReanalyze}>{busy === "reanalyze" ? <><Loader className="spin" aria-hidden="true" /> {progress}</> : "다시 정리하기"}</button>
        </div>
      )}
      {(board.runs?.length ?? 0) > 0 && (
        <ul className="tools-runs">
          {board.runs!.map((r) => (
            <li key={r.id}>
              <span className="small">{formatDateTime(r.createdAt)} {r.kind === "regroup" ? `주제 다시 묶기${r.summary.topics ? ` (주제 ${r.summary.topics}개)` : ""}` : "다시 정리하기"}</span>
              <button type="button" className="chip chip-sm" disabled={demo || !!busy} onClick={async () => { setBusy("regroup"); setMsg(await revertRun(board.teamId, r.id)); setBusy(""); await onChanged?.(); }}>
                {r.kind === "regroup" ? "이번 다시 묶기 되돌리기" : "이번 다시 정리 되돌리기"}
              </button>
            </li>
          ))}
        </ul>
      )}
      {msg && <p className="small tools-msg" role="status">{msg}</p>}
      {demo && <p className="small muted">예시 화면에서는 AI를 부르지 않아요.</p>}
    </div>
  );
}

// 대화 속 이름 연결: 팀원이 적어도 대화에 나온 이름을 사람이 팀원에 연결(추측 연결 없음). 연결하면 그 이름이 맡은 일의 담당자가 채워진다
export function NameLinker({ board, onChanged }: { board: Board; onChanged?: () => Promise<void> }) {
  const { demo, base } = useSource();
  const names = board.unlinkedNames ?? [];
  const [pick, setPick] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState("");
  if (!names.length) return null;
  async function link(name: string) {
    const memberId = pick[name];
    if (!memberId) return;
    const r = await api<{ filled: number }>(`/api/teams/${board.teamId}/aliases`, json("POST", { mappings: [{ chatName: name, memberId }] }));
    setMsg(r.body.message);
    if (r.http === 200) await onChanged?.();
  }
  return (
    <div className="names">
      <p className="tools-title">대화 속 이름 {names.length}개가 팀원과 연결되지 않았어요</p>
      <p className="small muted">누구인지 골라 주면 그 이름이 맡은 일의 담당자가 채워져요. 사이다가 짐작해서 연결하지는 않아요. 팀원이 아직 없으면 먼저 초대해 주세요.</p>
      <ul className="names-list">
        {names.map((n) => (
          <li key={n}>
            <span className="name-chip">{n}</span>
            <label className="sr-only" htmlFor={`nl-${n}`}>{n}을(를) 연결할 팀원</label>
            <select id={`nl-${n}`} value={pick[n] ?? ""} disabled={demo} onChange={(e) => setPick((v) => ({ ...v, [n]: e.target.value }))}>
              <option value="">팀원 고르기</option>
              {board.members.map((m) => <option key={m.userId} value={m.userId}>{m.name ?? "닉네임 없음"}{m.isMe ? " (나)" : ""}</option>)}
            </select>
            <button type="button" className="chip chip-sm" disabled={demo || !pick[n]} onClick={() => link(n)}>연결</button>
          </li>
        ))}
      </ul>
      <Link className="link small" href={`${base}/teams/new`}>팀원 초대하기</Link>
      {msg && <p className="small" role="status">{msg}</p>}
    </div>
  );
}
