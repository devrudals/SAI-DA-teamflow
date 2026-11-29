"use client";

// 사이다 챗(실제 데이터): Tool Calling 에이전트. 답마다 근거(메시지·업무)와 제안을 함께 보여 준다.
// 사이다는 조회·제안·초안까지만 하고 다른 팀원에게 직접 보내지 않는다.
import { useRef, useState } from "react";
import Link from "next/link";
import { Card } from "./ui";
import { Saida } from "./Saida";

type Evidence = { messages: { id: string; at: string; sender: string; text: string }[]; tasks: { id: string; title: string; due: string | null; status: string }[] };
type Answer = {
  answer: string;
  proposals: { type: string; id: string; summary: string }[];
  needsConfirmation: boolean;
  evidence: Evidence;
  toolsUsed: { name: string; ok: boolean }[];
  plainText: boolean;
  attachment: string | null;
};
type Item = { id: number; role: "user" | "saida"; text: string; data?: Answer; error?: boolean; attachment?: string };
const MAX_LEN = 1000;
const EXAMPLES = ["이번 주까지 내가 할 일 뭐야?", "지난 회의 이후 설문조사 관련해서 바뀐 거 있어?", "담당자 없는 업무 있어?"];
const PROPOSAL_LINK: Record<string, string> = { letter_draft: "/letters/new?draft=", task_change: "/upload#proposals", reminder: "/letters" };

export function SaidaChat({ teamId }: { teamId: string }) {
  const [items, setItems] = useState<Item[]>([{ id: 0, role: "saida", text: "안녕하세요, 사이다예요. 팀플 상황을 물어보거나, 직접 하기 어려운 말을 털어놓아 보세요. 확인한 기록에 근거해 답하고, 작업은 제안까지만 해요." }]);
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [pending, setPending] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const seq = useRef(1);

  async function send(e?: React.FormEvent) {
    e?.preventDefault();
    const q = text.trim();
    if ((!q && !file) || pending) return;
    const attached = file;
    setItems((p) => [...p, { id: seq.current++, role: "user", text: q || "(파일만 첨부)", attachment: attached?.name }]);
    setText("");
    setFile(null);
    if (fileRef.current) fileRef.current.value = "";
    setPending(true);
    let res: Response;
    if (attached) {
      const f = new FormData();
      f.append("teamId", teamId);
      if (q) f.append("message", q);
      f.append("file", attached);
      res = await fetch("/api/agent/chat", { method: "POST", body: f });
    } else {
      res = await fetch("/api/agent/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ teamId, message: q }) });
    }
    const body = (await res.json()) as { status: string; data: Answer | null; message: string };
    setItems((p) => [...p, body.status === "ok" && body.data
      ? { id: seq.current++, role: "saida", text: body.data.answer, data: body.data }
      : { id: seq.current++, role: "saida", text: `답하지 못했어요. ${body.message}`, error: true }]);
    setPending(false);
  }

  return (
    <Card title={<span className="chat-head"><Saida mood={pending ? "thinking" : "default"} size={44} />사이다 챗</span>} className="chat-card">
      <ol className="chat-log" aria-live="polite">
        {items.map((m) => (
          <li key={m.id} className={`chat-msg chat-${m.role}`}>
            <span className="sr-only">{m.role === "saida" ? "사이다:" : "나:"}</span>
            <p style={{ whiteSpace: "pre-wrap" }}>{m.text}</p>
            {m.attachment && <p className="chat-attach">첨부: {m.attachment}</p>}
            {m.data?.attachment && <p className="chat-cite">업로드 결과: {m.data.attachment}</p>}
            {m.data && (m.data.evidence.tasks.length > 0 || m.data.evidence.messages.length > 0) && (
              <details className="evidence">
                <summary>근거 {m.data.evidence.tasks.length + m.data.evidence.messages.length}건</summary>
                <ul>
                  {m.data.evidence.tasks.map((t) => <li key={t.id}><p className="evidence-text">업무: {t.title}</p><p className="evidence-meta">마감 {t.due ?? "정보 없음"} · {t.status} · 업무 {t.id.slice(0, 8)}</p></li>)}
                  {m.data.evidence.messages.map((v) => <li key={v.id}><p className="evidence-text">&ldquo;{v.text}&rdquo;</p><p className="evidence-meta">{v.sender} · {v.at} · 메시지 {v.id.slice(0, 8)}</p></li>)}
                </ul>
              </details>
            )}
            {m.data && m.data.evidence.tasks.length + m.data.evidence.messages.length === 0 && !m.error && <p className="chat-cite">확인된 근거가 붙지 않은 답이에요. 직접 확인해 주세요.</p>}
            {m.data?.proposals.map((p) => (
              <p key={p.id} className="chat-cite">
                제안: {p.summary} · <Link className="link" href={`${PROPOSAL_LINK[p.type] ?? "/letters"}${p.type === "letter_draft" ? p.id : ""}`}>확인하러 가기</Link>
              </p>
            ))}
            {m.data?.needsConfirmation && <p className="chat-cite">확인이 필요한 내용이 있어요. 승인 전에는 아무것도 바뀌거나 보내지지 않아요.</p>}
            {m.data && <p className="chat-cite">사용한 도구: {m.data.toolsUsed.map((t) => t.name + (t.ok ? "" : "(실패)")).join(", ") || "없음"}</p>}
          </li>
        ))}
        {pending && <li className="chat-msg chat-saida chat-pending"><p>사이다가 기록을 확인하고 있어요…(최대 30초)</p></li>}
      </ol>
      <div className="chip-group" aria-label="예시 질문">
        {EXAMPLES.map((q) => <button key={q} type="button" className="chip" disabled={pending} onClick={() => setText(q)}>{q}</button>)}
      </div>
      <form className="chat-form" onSubmit={send}>
        <label className="sr-only" htmlFor="chat-input">사이다에게 보낼 메시지</label>
        <textarea id="chat-input" rows={2} maxLength={MAX_LEN} placeholder="예: 이번 주까지 내가 할 일 뭐야?" value={text} onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) send(e); }} />
        <div className="chat-actions">
          <label className="btn btn-ghost btn-sm file-btn">
            파일 첨부
            <input ref={fileRef} type="file" accept=".csv,.txt,.md,text/csv,text/plain,text/markdown" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </label>
          {file && <span className="muted small">{file.name}</span>}
          <button type="submit" className="btn btn-primary btn-sm" disabled={pending || (!text.trim() && !file)}>보내기</button>
        </div>
        <p className="field-help">사이다는 확인하고 제안만 해요. 다른 팀원에게 직접 메시지를 보내지 않아요. 질문할 때마다 AI를 써요(무료 한도 주의).</p>
      </form>
    </Card>
  );
}
