"use client";

// 사이다에게 파일 건네기(설계 §5): 끌어놓기·첨부 → 읽기 → 중복 거르기 → 민감 정보 가리기 → 주제 묶기 → 정리(주제·논의 흐름만 바로 반영,
// 업무·결정·담당·마감·완료는 반영 대기 후보 → 대화 안 확인 카드에서 승인, CLAUDE.md 3차 결정).
// 진행 표시는 실제 처리 결과만 보여 준다(가짜 진행률 없음). 처음 세 단계는 서버의 한 요청에서 끝나므로 응답이 오면 숫자와 함께 '완료'가 된다.
// 실패한 묶음은 이유와 함께 [다시 시도]. 동의가 덜 됐으면 정리하지 않고 그 자리에서 안내한다.
import { useCallback, useEffect, useRef, useState } from "react";
import { Check, CircleAlert, Loader } from "lucide-react";
import { Meta } from "@/components/ui";
import { api, json } from "@/lib/client/teams";
import type { BoardMember } from "@/lib/model/board";

type Summary = { topics: number; pending: number; tasks: number; decisions: number; changes: number; checks: number };
type Progress = { uploadId: string; stage: string; total: number; ok: number; failed: number; pending: number; failures: { seq: number; reason: string }[]; summary: Summary; ran?: number | null };
type Uploaded = { uploadId: string; format: string; totalLines: number; newMessages: number; duplicates: number; masked: number; chatNames: { name: string; memberId: string | null }[]; analysisAllowed: boolean; consent: { total: number; consented: number } };
type Phase = "reading" | "names" | "consent" | "grouping" | "organizing" | "done" | "failed" | "rejected";
type StepState = "wait" | "run" | "ok" | "fail";

export type GiveResult = { uploadId: string; summary: Summary };

const FORMAT: Record<string, string> = { mac_csv: "카톡 Mac CSV", document_md: "회의록·문서(MD)", document_txt: "회의록·문서(TXT)" };

export function GiveFlow({ teamId, file, members, iConsented, onBusy, onFailed, onDone, onBoardChanged, onTeamChanged }: {
  teamId: string;
  file: File;
  members: BoardMember[];
  iConsented: boolean;
  onBusy: (busy: boolean) => void;
  onFailed: (failed: boolean) => void;
  onDone: (r: GiveResult) => void;
  onBoardChanged: () => Promise<void>;
  onTeamChanged: () => Promise<void>;
}) {
  const [phase, setPhase] = useState<Phase>("reading");
  const [up, setUp] = useState<Uploaded | null>(null);
  const [prog, setProg] = useState<Progress | null>(null);
  const [error, setError] = useState("");
  const [names, setNames] = useState<Record<string, string>>({});
  const [consent, setConsent] = useState<{ total: number; consented: number } | null>(null);
  const started = useRef(false);
  const [dupOf, setDupOf] = useState<string | null>(null);
  const [reusing, setReusing] = useState(false); // 다시 정리: 파일은 다시 읽지 않고 저장된 메시지를 씀 // 이미 건넨 파일이면 [이 대화 다시 정리하기]

  // 이미 건넨 파일을 새 규칙으로 다시 정리(A56): 예전 AI 정리를 숨기고 같은 메시지를 다시 분석(한 번에 되돌리기 가능)
  async function reanalyze() {
    if (!dupOf) return;
    setError("");
    const r = await api<{ uploadId: string }>(`/api/teams/${teamId}/reanalyze`, json("POST", { uploadId: dupOf }));
    if (!r.body.data) { setError(r.body.message); return; }
    setDupOf(null);
    setReusing(true);
    await onBoardChanged();
    await organize(r.body.data.uploadId);
  }

  useEffect(() => { onBusy(["reading", "grouping", "organizing"].includes(phase)); onFailed(phase === "failed"); }, [phase, onBusy, onFailed]);

  // 주제 묶기 → 묶음을 하나씩 정리(사이마다 오른쪽 현황을 다시 불러와 바로 보이게)
  const organize = useCallback(async (uploadId: string) => {
    setPhase("grouping");
    const p = await api<Progress>(`/api/uploads/${uploadId}/plan`, { method: "POST" });
    if (p.http === 409) { setError(p.body.message); setPhase("consent"); return; }
    if (!p.body.data) { setError(p.body.message); setPhase("failed"); return; }
    let cur = p.body.data;
    setProg(cur);
    setPhase("organizing");
    for (let i = 0; i < 60 && cur.pending > 0; i++) {
      const b = await api<Progress>(`/api/uploads/${uploadId}/batch`, { method: "POST" });
      if (!b.body.data) { setError(b.body.message); break; }
      cur = b.body.data;
      setProg(cur);
      await onBoardChanged();
      if (b.body.data.ran === null) break;
    }
    if (cur.failed > 0 || cur.pending > 0) { setError(cur.failures[0]?.reason ?? "정리하지 못한 묶음이 있어요."); setPhase("failed"); }
    else { setPhase("done"); onDone({ uploadId, summary: cur.summary }); }
  }, [onBoardChanged, onDone]);

  // 1) 올리기(읽기·중복 거르기·가리기는 서버의 한 요청)
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    (async () => {
      const f = new FormData();
      f.append("file", file);
      const r = await api<Uploaded>(`/api/teams/${teamId}/uploads`, { method: "POST", body: f });
      if (!r.body.data || r.http >= 400 || !r.body.data.uploadId) {
        setError(r.body.message);
        const dup = (r.body.data as unknown as { duplicateFile?: { uploadId: string; reverted: boolean } } | null)?.duplicateFile;
        if (dup && !dup.reverted) setDupOf(dup.uploadId);
        setPhase("rejected");
        return;
      }
      const u = r.body.data;
      setUp(u);
      await onBoardChanged();
      const unknown = u.chatNames.filter((n) => n.name && !n.memberId);
      if (unknown.length) { setPhase("names"); return; }
      if (!u.analysisAllowed) { setConsent(u.consent); setPhase("consent"); return; }
      await organize(u.uploadId);
    })();
  }, [file, teamId, organize, onBoardChanged]);

  async function saveNames() {
    if (!up) return;
    const mappings = up.chatNames.filter((n) => n.name && !n.memberId).map((n) => ({ chatName: n.name, memberId: names[n.name] && names[n.name] !== "?" ? names[n.name] : null }))
      .filter((m) => m.memberId); // [모르겠어요]는 저장하지 않음 → 그 이름이 맡은 일은 '확인 필요'
    if (mappings.length) await api(`/api/uploads/${up.uploadId}/mapping`, json("POST", { mappings }));
    if (!up.analysisAllowed) { setConsent(up.consent); setPhase("consent"); return; }
    await organize(up.uploadId);
  }

  async function agree() {
    const r = await api<{ team: { total: number; consented: number; allConsented: boolean } }>(`/api/teams/${teamId}/consent`, json("POST", { consent: true }));
    await onTeamChanged();
    const t = r.body.data?.team;
    if (t) setConsent({ total: t.total, consented: t.consented });
    if (t?.allConsented && up) await organize(up.uploadId);
  }

  async function retry() {
    if (!up) return;
    setError("");
    await api(`/api/uploads/${up.uploadId}/retry`, { method: "POST" });
    await organize(up.uploadId);
  }

  const readDone = !!up || reusing;
  const st = (s: StepState, label: string, detail?: React.ReactNode) => ({ s, label, detail });
  const steps = [
    st(readDone ? "ok" : phase === "rejected" ? "fail" : "run", "읽기", up ? <Meta items={[FORMAT[up.format] ?? up.format, `${up.totalLines}줄`]} /> : reusing && "이미 저장된 메시지로 다시 정리"),
    st(readDone ? "ok" : phase === "rejected" ? "wait" : "run", "중복 거르기", up ? <Meta items={[`새 메시지 ${up.newMessages}개`, `중복 ${up.duplicates}개`]} /> : reusing && "처음 건넬 때 거름"),
    st(readDone ? "ok" : phase === "rejected" ? "wait" : "run", "민감 정보 가리기", up ? `가린 정보 ${up.masked}개` : reusing && "처음 건넬 때 가림"),
    st(prog ? "ok" : phase === "grouping" ? "run" : "wait", "주제 묶기", prog && `대화 묶음 ${prog.total}개`),
    st(phase === "done" ? "ok" : phase === "failed" ? "fail" : phase === "organizing" ? "run" : "wait", "정리", prog && (prog.total ? `${prog.ok}/${prog.total}` : "새로 정리할 대화 없음")),
  ];

  return (
    <div className="give-flow" aria-live="polite">
      <p className="give-file"><strong>{file.name}</strong></p>
      <ol className="give-steps">
        {steps.map((x) => (
          <li key={x.label} className={`give-step is-${x.s}`}>
            <span className="give-icon" aria-hidden="true">{x.s === "ok" ? <Check /> : x.s === "fail" ? <CircleAlert /> : x.s === "run" ? <Loader className="spin" /> : <span className="give-dot" />}</span>
            <span className="give-label">{x.label}</span>
            <span className="sr-only">{x.s === "ok" ? "완료" : x.s === "run" ? "진행 중" : x.s === "fail" ? "실패" : "대기"}</span>
            {x.detail && <span className="give-detail small muted">{x.detail}</span>}
          </li>
        ))}
      </ol>

      {phase === "rejected" && <p className="give-msg is-warn" role="alert">{error}</p>}
      {phase === "rejected" && dupOf && (
        <div className="give-ask">
          <p className="small">예전 규칙으로 정리된 대화라면 새 규칙으로 다시 정리할 수 있어요. 예전 AI 정리는 숨기고(사람이 고친 것은 그대로), 한 번에 되돌릴 수 있어요.</p>
          <button type="button" className="btn btn-secondary btn-sm" onClick={reanalyze}>이 대화 다시 정리하기</button>
        </div>
      )}

      {phase === "names" && up && (
        <div className="give-ask">
          <p>대화에 처음 보는 이름이 있어요. 누구인지 골라 주세요. 한 번 고르면 다시 묻지 않아요.</p>
          {up.chatNames.filter((n) => n.name && !n.memberId).map((n) => (
            <fieldset key={n.name} className="chip-group">
              <legend className="small"><strong>{n.name}</strong></legend>
              {members.map((m) => (
                <label key={m.userId} className={`chip ${names[n.name] === m.userId ? "is-on" : ""}`}>
                  <input type="radio" name={`n-${n.name}`} checked={names[n.name] === m.userId} onChange={() => setNames((v) => ({ ...v, [n.name]: m.userId }))} />{m.name ?? "닉네임 없음"}
                </label>
              ))}
              <label className={`chip ${names[n.name] === "?" ? "is-on" : ""}`}>
                <input type="radio" name={`n-${n.name}`} checked={names[n.name] === "?"} onChange={() => setNames((v) => ({ ...v, [n.name]: "?" }))} />모르겠어요
              </label>
            </fieldset>
          ))}
          <button type="button" className="btn btn-primary btn-sm" onClick={saveNames}>이대로 정리하기</button>
        </div>
      )}

      {phase === "consent" && (
        <div className="give-ask">
          <p>팀원 모두가 대화 분석에 동의해야 정리할 수 있어요.{consent ? ` 지금 ${consent.consented}/${consent.total}명이 동의했어요.` : ""} 파일은 저장해 뒀어요.</p>
          {error && <p className="small muted">{error}</p>}
          <div className="btn-row">
            {!iConsented && <button type="button" className="btn btn-primary btn-sm" onClick={agree}>나도 동의하기</button>}
            {up && <button type="button" className="btn btn-secondary btn-sm" onClick={() => organize(up.uploadId)}>모두 동의했으면 정리 시작</button>}
          </div>
        </div>
      )}

      {phase === "failed" && (
        <div className="give-ask">
          <p className="give-msg is-warn" role="alert">정리하지 못한 묶음이 있어요. {error}</p>
          <p className="small muted">정리된 묶음은 이미 저장됐어요. 실패한 묶음만 다시 정리해요.</p>
          <button type="button" className="btn btn-primary btn-sm" onClick={retry}>다시 시도</button>
        </div>
      )}
    </div>
  );
}
