"use client";

// AI 기록 분석 → 후보 승인·거절 → 승인된 업무 확인(실제 데이터). 개발용 /dev/upload가 쓴다(사이다 화면은 components/saida/GiveFlow.tsx의 자동 반영 흐름).
// uploadId는 분석할 팀을 가리키는 데만 쓴다(분석은 그 팀의 아직 분석하지 않은 메시지 전체). 없으면 후보만 보여 준다.
import { useCallback, useEffect, useState } from "react";
import { Badge, Callout, Card, Meta } from "./ui";

type Api<T> = { status: "ok" | "error"; data: T | null; message: string };
type Evidence = { id: string; sender: string; text: string; sentAt: string };
type Ex = { id: string; kind: string; content: Record<string, unknown>; evidence: Evidence[]; canDecide: boolean };
type Proposal = { id: string; taskTitle: string; after: Record<string, { from: unknown; to: unknown }>; reason: string; evidence: Evidence[]; canDecide: boolean };
type Task = { id: string; title: string; assigneeNickname: string | null; due: string | null; dueComputed: boolean; status: string };

const KIND: Record<string, string> = { topic: "논의 주제", issue: "쟁점", decision: "결정", undecided: "미결정", task: "새 업무", change: "변경" };

async function api<T>(path: string, init?: RequestInit) {
  const r = await fetch(path, init);
  return { http: r.status, body: (await r.json()) as Api<T> };
}

export function AnalysisPanel({ teamId, uploadId, allowed, unanalyzed, onAnalyzed }: { teamId: string; uploadId: string | null; allowed: boolean; unanalyzed?: number; onAnalyzed?: () => void }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "info" | "warning" | "danger"; text: string } | null>(null);
  const [ex, setEx] = useState<Ex[]>([]);
  const [props, setProps] = useState<Proposal[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);

  const load = useCallback(async () => {
    const [e, t] = await Promise.all([
      api<{ extractions: Ex[]; proposals: Proposal[] }>(`/api/teams/${teamId}/extractions`),
      api<{ items: Task[] }>(`/api/teams/${teamId}/tasks`),
    ]);
    setEx(e.body.data?.extractions ?? []);
    setProps(e.body.data?.proposals ?? []);
    setTasks(t.body.data?.items ?? []);
  }, [teamId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 팀이 바뀌면 후보·업무를 다시 불러옴
    load();
  }, [load]);

  async function analyze() {
    if (!uploadId) return;
    setBusy(true);
    setMsg({ tone: "info", text: "AI가 분석하고 있어요… (수십 초 걸릴 수 있어요)" });
    const r = await api(`/api/uploads/${uploadId}/analyze`, { method: "POST" });
    setMsg({ tone: r.http === 200 ? "info" : r.http === 409 ? "warning" : "danger", text: r.body.message });
    setBusy(false);
    await load();
    onAnalyzed?.();
  }

  async function decide(path: string, decision: string) {
    setBusy(true);
    const r = await api(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ decision }) });
    setMsg({ tone: r.body.status === "ok" ? "info" : "danger", text: r.body.message });
    setBusy(false);
    await load();
  }

  const label = (e: Ex) => String(e.content.title ?? e.content.content ?? e.content.summary ?? "");

  return (
    <>
      {uploadId && unanalyzed !== 0 && (
        <Card title="AI 기록 분석">
          <p className="field-help">{unanalyzed ? `아직 분석하지 않은 메시지 ${unanalyzed}개를 AI에 보내요. ` : "아직 분석하지 않은 메시지만 AI에 보내요. "}누를 때마다 AI 요청이 1~2번 나가요.</p>
          <button type="button" className="btn btn-primary" disabled={busy || !allowed} onClick={analyze}>분석하기</button>
          {!allowed && <p className="field-help">팀원 모두가 대화 분석에 동의해야 분석할 수 있어요.</p>}
        </Card>
      )}
      {msg && <Callout tone={msg.tone}>{msg.text}</Callout>}

      <Card title={<span id="proposals">승인 대기 후보</span>} action={<Badge tone="warning">{ex.length + props.length}개</Badge>}>
        <p className="field-help">AI가 뽑은 후보예요. 승인한 것만 팀 대시보드에 반영돼요. 팀장이나 그 업무의 담당자만 결정할 수 있어요.</p>
        {ex.length + props.length === 0 && <p className="muted">대기 중인 후보가 없어요.</p>}
        <ul className="list">
          {ex.map((e) => (
            <li key={e.id} className="candidate">
              <div className="candidate-head"><Badge tone="primary">{KIND[e.kind] ?? e.kind}</Badge></div>
              <p className="task-title">{label(e)}</p>
              {e.kind === "task" && (
                <p className="muted small">
                  <Meta items={[`담당 ${String(e.content.assigneeName ?? "확인 필요")}`, `마감 ${String(e.content.due ?? "정보 없음")}${e.content.dueComputed ? " (상대 날짜로 계산)" : ""}`, ...[e.content.assigneeNote, e.content.dueNote].filter(Boolean).map(String)]} />
                </p>
              )}
              <details className="evidence" open>
                <summary>근거 메시지 {e.evidence.length}건</summary>
                <ul>{e.evidence.map((v) => <li key={v.id}><p className="evidence-text">&ldquo;{v.text}&rdquo;</p><p className="evidence-meta"><Meta items={[v.sender, `메시지 ${v.id.slice(0, 8)}`]} /></p></li>)}</ul>
              </details>
              <div className="btn-row">
                <button type="button" className="btn btn-primary btn-sm" disabled={busy || !e.canDecide} onClick={() => decide(`/api/extractions/${e.id}/decide`, "approve")}>승인</button>
                <button type="button" className="btn btn-ghost btn-sm" disabled={busy || !e.canDecide} onClick={() => decide(`/api/extractions/${e.id}/decide`, "reject")}>거절</button>
              </div>
            </li>
          ))}
          {props.map((p) => (
            <li key={p.id} className="candidate">
              <div className="candidate-head"><Badge tone="warning">변경 제안</Badge></div>
              <p className="task-title">{p.taskTitle}</p>
              <p className="muted small"><Meta items={[...Object.entries(p.after).map(([k, v]) => `${k}: ${String(v.from ?? "정보 없음")} → ${String(v.to)}`), p.reason]} /></p>
              <div className="btn-row">
                <button type="button" className="btn btn-primary btn-sm" disabled={busy || !p.canDecide} onClick={() => decide(`/api/proposals/${p.id}/decide`, "approve")}>승인</button>
                <button type="button" className="btn btn-ghost btn-sm" disabled={busy || !p.canDecide} onClick={() => decide(`/api/proposals/${p.id}/decide`, "reject")}>거절</button>
              </div>
            </li>
          ))}
        </ul>
      </Card>

      <Card title="승인된 업무(대시보드에 반영되는 것)">
        {tasks.length === 0 ? <p className="muted">아직 승인된 업무가 없어요.</p> : (
          <ul className="list">
            {tasks.map((t) => (
              <li key={t.id} className="list-row">
                <span>{t.title}</span>
                <span className="muted small"><Meta items={[t.assigneeNickname ?? "담당 확인 필요", `${t.due ?? "마감 정보 없음"}${t.dueComputed ? "(계산)" : ""}`, t.status === "needs_check" ? "확인 필요" : t.status]} /></span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
