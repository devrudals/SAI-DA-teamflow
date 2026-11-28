"use client";

// 화면 5. 업로드·분석 확인. 파일 내용은 읽지 않고 예시 결과만 보여 준다(7·8단계에서 실제 파싱·분석 연결).
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Badge, Callout, Card, EvidenceList, Missing, PageTitle } from "@/components/ui";
import { ScreenState } from "@/components/ScreenState";
import { StatusFigure } from "@/components/Saida";
import { useDemoState } from "@/lib/demo-state";
import { MOCK_MEMBERS, MOCK_UPLOAD_RESULT } from "@/lib/mock/data";
import type { ExtractionCandidate, ExtractionKind } from "@/lib/mock/types";
import { formatDateTime } from "@/lib/format";

const KIND_LABEL: Record<ExtractionKind, string> = {
  topic: "논의 주제",
  issue: "쟁점",
  decision: "결정 사항",
  undecided: "미결정 사항",
  task: "새 업무",
  change: "변경 제안",
};

type Decision = "pending" | "approved" | "rejected";

export default function UploadPage() {
  const { consentIncomplete } = useDemoState();
  const [fileName, setFileName] = useState<string | null>(null);
  const [fileError, setFileError] = useState("");
  const [uploaded, setUploaded] = useState(false);
  const [mapping, setMapping] = useState<Record<string, string | null>>(
    Object.fromEntries(MOCK_UPLOAD_RESULT.chatNames.map((n) => [n.name, n.memberId])),
  );
  const [mappingDone, setMappingDone] = useState(false);
  const [analyzed, setAnalyzed] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [decisions, setDecisions] = useState<Record<string, Decision>>({});
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<string | null>(null);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  function startAnalyze() {
    setAnalyzing(true);
    timer.current = setTimeout(() => {
      setAnalyzing(false);
      setAnalyzed(true);
    }, 700);
  }

  const r = MOCK_UPLOAD_RESULT;
  const unmapped = Object.values(mapping).filter((v) => !v).length;

  function onFile(f: File | undefined) {
    setFileError("");
    setUploaded(false);
    setMappingDone(false);
    setAnalyzed(false);
    setAnalyzing(false);
    if (timer.current) clearTimeout(timer.current);
    if (!f) return setFileName(null);
    if (!/\.(txt|md)$/i.test(f.name)) {
      setFileName(null);
      return setFileError("지원하지 않는 형식이에요. 카카오톡 '대화 내보내기'로 만든 TXT 또는 MD 파일을 올려 주세요.");
    }
    if (f.size === 0) {
      setFileName(null);
      return setFileError("빈 파일이에요. 내보내기가 끝까지 됐는지 확인해 주세요.");
    }
    setFileName(f.name);
  }

  function decide(id: string, d: Decision) {
    setDecisions((prev) => ({ ...prev, [id]: d }));
    setEditing(null);
  }

  const approvedCount = Object.values(decisions).filter((d) => d === "approved").length;

  return (
    <>
      <PageTitle title="대화 업로드·분석 확인" desc="팀원 누구나 올릴 수 있어요. 분석 결과 확정은 팀장 또는 해당 업무 담당자가 해요." />
      <ScreenState emptyTitle="아직 올린 대화가 없어요" emptyDesc="카카오톡 대화방 → 설정 → 대화 내보내기로 만든 파일을 올려 보세요.">
        <Card title="1. 파일 올리기">
          <div className="dropzone">
            <label className="btn btn-secondary file-btn">
              파일 선택 (TXT·MD)
              <input type="file" accept=".txt,.md,text/plain,text/markdown" onChange={(e) => onFile(e.target.files?.[0])} />
            </label>
            <p className="muted small">{fileName ?? "선택한 파일 없음"}</p>
          </div>
          {fileError && <p className="field-error" role="alert">{fileError}</p>}
          <p className="field-help">원본 파일은 저장하지 않고, 정리된 메시지만 저장해요. 다른 팀원이 이미 올린 메시지는 중복으로 걸러져요.</p>
          <button type="button" className="btn btn-primary" disabled={!fileName} onClick={() => setUploaded(true)}>
            업로드
          </button>

          {uploaded && (
            <div className="upload-result" aria-live="polite">
              {!mappingDone && (
                <StatusFigure mood="great" size={48}>
                  <p>업로드를 마쳤어요. 새 메시지만 골라 담았어요.</p>
                </StatusFigure>
              )}
              <p className="muted small">
                예시 결과 · 업로드 {r.uploadId} · {formatDateTime(r.uploadedAt)} (선택한 파일의 내용은 읽지 않았어요)
              </p>
              <dl className="stats">
                <div><dt>전체</dt><dd>{r.totalLines}줄</dd></div>
                <div><dt>새 메시지</dt><dd>{r.newMessages}건</dd></div>
                <div><dt>중복</dt><dd>{r.duplicates}건</dd></div>
                <div><dt>해석 실패</dt><dd>{r.parseFailures}건</dd></div>
              </dl>
            </div>
          )}
        </Card>

        {uploaded && (
          <Card title="2. 대화 속 이름 ↔ 팀원 연결">
            <p className="field-help">연결이 확실하지 않은 이름은 &lsquo;미연결&rsquo;로 두세요. 사이다가 추측해서 붙이지 않아요.</p>
            <ul className="list">
              {r.chatNames.map((n) => (
                <li key={n.name} className="list-row">
                  <span>&ldquo;{n.name}&rdquo;</span>
                  <select
                    aria-label={`${n.name} 연결할 팀원`}
                    value={mapping[n.name] ?? ""}
                    onChange={(e) => { setMapping((p) => ({ ...p, [n.name]: e.target.value || null })); setMappingDone(false); }}
                  >
                    <option value="">미연결</option>
                    {MOCK_MEMBERS.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                  </select>
                </li>
              ))}
            </ul>
            {unmapped > 0 && <p className="muted small">미연결 {unmapped}명 — 이 이름의 메시지는 팀원 업무에 연결되지 않아요.</p>}
            <button type="button" className="btn btn-secondary" onClick={() => setMappingDone(true)}>
              연결 저장
            </button>
          </Card>
        )}

        {uploaded && mappingDone && (
          <Card title="3. AI 분석">
            {consentIncomplete ? (
              <Callout tone="warning" title="분석 동의 미완료">
                <StatusFigure mood="worried" size={48}>
                  팀원 중 대화 분석에 동의하지 않은 사람이 있어 분석할 수 없어요. 대화는 저장만 됐어요.{" "}
                  <Link href="/teams/new" className="link">동의 현황 보기</Link>
                </StatusFigure>
              </Callout>
            ) : analyzing ? (
              <div role="status" aria-live="polite">
                <StatusFigure mood="thinking" size={56}>
                  <p>AI가 새 메시지 {r.newMessages}건을 분석하고 있어요…</p>
                </StatusFigure>
              </div>
            ) : !analyzed ? (
              <button type="button" className="btn btn-primary" onClick={startAnalyze}>
                새 메시지 {r.newMessages}건 분석하기
              </button>
            ) : (
              <>
                {approvedCount > 0 && (
                  <StatusFigure mood="great" size={48}>
                    <p>승인한 {approvedCount}건은 팀 대시보드 반영 대기 목록에 올렸어요. (예시)</p>
                  </StatusFigure>
                )}
                <Callout tone="info">
                  AI가 뽑은 <strong>후보</strong>예요. 근거 메시지를 보고 승인한 것만 팀 대시보드에 반영돼요. (예시: 실제로 반영되지는 않아요)
                </Callout>
                <ul className="list">
                  {r.candidates.map((c) => (
                    <CandidateRow
                      key={c.id}
                      c={c}
                      decision={decisions[c.id] ?? "pending"}
                      summary={edits[c.id] ?? c.summary}
                      editing={editing === c.id}
                      onEdit={() => setEditing(c.id)}
                      onChangeSummary={(v) => setEdits((p) => ({ ...p, [c.id]: v }))}
                      onDecide={(d) => decide(c.id, d)}
                    />
                  ))}
                </ul>
                <p className="muted small" aria-live="polite">승인 {approvedCount}건 / 전체 {r.candidates.length}건</p>
              </>
            )}
          </Card>
        )}
      </ScreenState>
    </>
  );
}

function CandidateRow({ c, decision, summary, editing, onEdit, onChangeSummary, onDecide }: {
  c: ExtractionCandidate;
  decision: Decision;
  summary: string;
  editing: boolean;
  onEdit: () => void;
  onChangeSummary: (v: string) => void;
  onDecide: (d: Decision) => void;
}) {
  return (
    <li className={`candidate is-${decision}`}>
      <div className="candidate-head">
        <Badge tone={c.kind === "change" ? "warning" : "primary"}>{KIND_LABEL[c.kind]}</Badge>
        {decision === "approved" && <Badge tone="success">승인됨</Badge>}
        {decision === "rejected" && <Badge tone="danger">거절됨</Badge>}
      </div>
      {editing ? (
        <label className="field">
          <span className="sr-only">내용 수정</span>
          <input value={summary} onChange={(e) => onChangeSummary(e.target.value)} />
        </label>
      ) : (
        <p className="task-title">{summary}</p>
      )}
      {c.detail.length > 0 && (
        <dl className="detail">
          {c.detail.map((d) => (
            <div key={d.label}>
              <dt>{d.label}</dt>
              <dd>
                {d.value ?? <Missing kind="check" />}
                {d.computed && <span className="computed"> (상대 날짜로 계산)</span>}
              </dd>
            </div>
          ))}
        </dl>
      )}
      <EvidenceList items={c.evidence} />
      <div className="btn-row">
        <button type="button" className="btn btn-primary btn-sm" onClick={() => onDecide("approved")} disabled={decision === "approved"}>승인</button>
        <button type="button" className="btn btn-secondary btn-sm" onClick={onEdit} disabled={editing}>수정</button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => onDecide("rejected")} disabled={decision === "rejected"}>거절</button>
      </div>
    </li>
  );
}
