"use client";

// 화면 5. 대화 업로드·분석·승인(실제 데이터). 팀원 누구나 올리고, 중복은 걸러 새 메시지만 저장한다.
// AI 분석은 사람이 [분석하기]를 누를 때만 한다(자동 호출 없음). 승인한 것만 팀 화면에 반영된다.
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Badge, Callout, Card, PageTitle } from "@/components/ui";
import { StatusFigure } from "@/components/Saida";
import { AnalysisPanel } from "@/components/AnalysisPanel";
import { ErrorCard, LoadingCard, NoTeamCard, SignInCard, TeamPicker } from "@/components/RealState";
import { api, json, useMyTeams } from "@/lib/client/teams";
import { formatDateTime } from "@/lib/format";

type ChatName = { name: string; memberId: string | null; messages: number };
type Member = { userId: string; nickname: string | null; role: string; consentedAt: string | null; isMe: boolean };
type UploadRow = { uploadId: string; format: string; totalLines: number; newMessages: number; duplicates: number; parseFailures: number; uploadedAt: string };
type Overview = { items: UploadRow[]; unanalyzed: number; chatNames: ChatName[]; consent: { total: number; consented: number }; analysisAllowed: boolean };
type UploadResult = { uploadId?: string; format: string; totalLines: number; newMessages: number; duplicates: number; parseFailures: number; failures?: { line: number; reason: string }[] };

export default function UploadPage() {
  const { state, teams, team, teamId, setTeamId, reload } = useMyTeams();
  return (
    <>
      <PageTitle title="대화 올리기" desc="카톡 대화 내보내기 파일을 올리면 새 메시지만 골라 정리해요." />
      {state === "loading" && <LoadingCard />}
      {state === "error" && <ErrorCard onRetry={reload} />}
      {state === "signed-out" && <SignInCard next="/upload" />}
      {state === "ready" && !team && <NoTeamCard />}
      {state === "ready" && team && (
        <>
          <TeamPicker teams={teams} teamId={teamId} onChange={setTeamId} />
          <UploadForTeam key={team.id} teamId={team.id} iConsented={team.iConsented} onTeamChanged={reload} />
        </>
      )}
    </>
  );
}

function UploadForTeam({ teamId, iConsented, onTeamChanged }: { teamId: string; iConsented: boolean; onTeamChanged: () => Promise<void> }) {
  const [ov, setOv] = useState<Overview | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "info" | "warning" | "danger"; text: string } | null>(null);
  const [result, setResult] = useState<UploadResult | null>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    const [o, m] = await Promise.all([api<Overview>(`/api/teams/${teamId}/uploads`), api<{ items: Member[] }>(`/api/teams/${teamId}/members`)]);
    if (o.body.data) {
      setOv(o.body.data);
      setMapping(Object.fromEntries(o.body.data.chatNames.map((n) => [n.name, n.memberId ?? ""])));
    }
    setMembers(m.body.data?.items ?? []);
  }, [teamId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 팀이 바뀌면 업로드 현황을 다시 불러옴
    load();
  }, [load]);

  async function setConsent(consent: boolean) {
    setBusy(true);
    const r = await api(`/api/teams/${teamId}/consent`, json("POST", { consent }));
    setMsg({ tone: "info", text: r.body.message });
    setBusy(false);
    await onTeamChanged();
    await load();
  }

  async function upload() {
    if (!file) return;
    setBusy(true);
    setMsg(null);
    setResult(null);
    const f = new FormData();
    f.append("file", file);
    const r = await api<UploadResult>(`/api/teams/${teamId}/uploads`, { method: "POST", body: f });
    setMsg({ tone: r.http === 201 ? "info" : r.http === 422 ? "warning" : "danger", text: r.body.message });
    if (r.body.data) setResult(r.body.data);
    setBusy(false);
    await load();
  }

  async function saveMapping() {
    const lastUpload = ov?.items[0]?.uploadId;
    if (!lastUpload) return;
    setBusy(true);
    const mappings = Object.entries(mapping).map(([chatName, memberId]) => ({ chatName, memberId: memberId || null }));
    const r = await api(`/api/uploads/${lastUpload}/mapping`, json("POST", { mappings }));
    setMsg({ tone: r.body.status === "ok" ? "info" : "danger", text: r.body.message });
    setBusy(false);
    await load();
  }

  if (!ov) return <LoadingCard />;
  const latest = ov.items[0] ?? null;
  const allConsented = ov.analysisAllowed;

  return (
    <>
      {!iConsented ? (
        <Card>
          <StatusFigure mood="default" size={56}>
            <p><strong>대화 분석에 동의해 주실래요?</strong></p>
            <p className="muted small">팀원 모두가 동의해야 사이다가 대화를 정리해요. 지금 {ov.consent.consented}/{ov.consent.total}명 동의.</p>
          </StatusFigure>
          <div className="btn-row">
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => setConsent(true)}>대화 분석에 동의</button>
          </div>
        </Card>
      ) : (
        <p className="muted small">
          분석 동의 {ov.consent.consented}/{ov.consent.total}명{allConsented ? " · 모두 동의했어요" : " · 나머지 팀원을 기다리는 중이에요"} ·{" "}
          <button type="button" className="link-button" disabled={busy} onClick={() => setConsent(false)}>내 동의 철회</button>
        </p>
      )}

      <Card title="파일 올리기">
        {/* 캐릭터는 한 화면에 하나: 동의 요청 카드가 있으면 여기서는 글만 쓴다 */}
        {!latest && (iConsented ? (
          <StatusFigure mood="sleep" size={48}>
            <p>아직 올린 대화가 없어요. 대화 파일을 주시면 새 메시지만 골라 둘게요.</p>
          </StatusFigure>
        ) : <p className="muted">아직 올린 대화가 없어요. 동의 전에도 올릴 수 있고, 분석은 모두 동의한 뒤에 해요.</p>)}
        <div className="dropzone">
          <label className="btn btn-secondary file-btn">
            파일 선택 (CSV·TXT·MD)
            <input type="file" accept=".csv,.txt,.md,text/csv,text/plain,text/markdown" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </label>
          <p className="muted small">{file?.name ?? "선택한 파일 없음"}</p>
        </div>
        <button type="button" className={`btn ${!iConsented || (ov.unanalyzed > 0 && allConsented) ? "btn-secondary" : "btn-primary"}`} disabled={busy || !file} onClick={upload}>올리기</button>
        <details className="more">
          <summary>자세히</summary>
          <p className="field-help">원본 파일은 저장하지 않고 정리된 메시지만 저장해요. 이미 올라온 메시지는 다시 저장하지 않아요. 지금 확인된 형식은 카카오톡 Mac(CSV) 내보내기예요. Windows·Android·iOS TXT는 샘플로 확인되기 전까지 저장하지 않고 해석 실패로 알려 드려요.</p>
        </details>
      </Card>

      {msg && <Callout tone={msg.tone}>{msg.text}</Callout>}

      {result && (
        <Card title="방금 올린 결과">
          <dl className="stats">
            <div><dt>전체</dt><dd>{result.totalLines}줄</dd></div>
            <div><dt>새 메시지</dt><dd>{result.newMessages}건</dd></div>
            <div><dt>중복</dt><dd>{result.duplicates}건</dd></div>
            <div><dt>해석 실패</dt><dd>{result.parseFailures}건</dd></div>
          </dl>
          {!!result.failures?.length && (
            <details className="evidence">
              <summary>해석 실패 줄 {result.failures.length}{result.parseFailures > result.failures.length ? `(처음 ${result.failures.length}개만)` : ""}</summary>
              <ul>{result.failures.map((f) => <li key={f.line}>{f.line}번째 줄 — {f.reason}</li>)}</ul>
            </details>
          )}
        </Card>
      )}

      {latest && !!ov.chatNames.length && (
        <Card title="대화 속 이름 ↔ 팀원 연결">
          <p className="field-help">확실한 이름만 연결하고, 모르겠으면 &lsquo;미연결&rsquo;로 두세요. 사이다는 추측해서 붙이지 않아요.</p>
          <ul className="list">
            {ov.chatNames.map((n) => (
              <li key={n.name} className="list-row">
                <span>&ldquo;{n.name}&rdquo; <span className="muted small">메시지 {n.messages}개</span></span>
                <select aria-label={`${n.name} 연결할 팀원`} value={mapping[n.name] ?? ""} onChange={(e) => setMapping((p) => ({ ...p, [n.name]: e.target.value }))}>
                  <option value="">미연결</option>
                  {members.map((m) => <option key={m.userId} value={m.userId}>{m.nickname ?? "닉네임 없음"}{m.isMe ? " (나)" : ""}</option>)}
                </select>
              </li>
            ))}
          </ul>
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={saveMapping}>연결 저장</button>
        </Card>
      )}

      {latest && (
        <>
          {!allConsented && ov.unanalyzed > 0 && (
            <Card>
              {iConsented ? (
                <StatusFigure mood="thinking" size={48}>
                  <p>대화 {ov.unanalyzed}개를 저장해 뒀어요. 팀원 모두가 동의하면 분석할 수 있어요.</p>
                </StatusFigure>
              ) : <p>대화 {ov.unanalyzed}개를 저장해 뒀어요. 팀원 모두가 동의하면 분석할 수 있어요.</p>}
              <div className="btn-row"><Link className="btn btn-ghost btn-sm" href="/teams/new">동의 현황 보기</Link></div>
            </Card>
          )}
          <AnalysisPanel teamId={teamId} uploadId={latest.uploadId} allowed={allConsented} unanalyzed={ov.unanalyzed} onAnalyzed={load} />
          <details className="more">
            <summary>최근 업로드 {ov.items.length}개</summary>
            <ul className="list">
              {ov.items.map((u) => (
                <li key={u.uploadId} className="list-row small">
                  <span>{formatDateTime(u.uploadedAt)}</span>
                  <span className="muted">새 {u.newMessages} · 중복 {u.duplicates} · 실패 {u.parseFailures}</span>
                </li>
              ))}
            </ul>
          </details>
        </>
      )}
      {latest && ov.unanalyzed === 0 && <p className="muted small"><Badge tone="success">분석 완료</Badge> 올라온 대화를 모두 분석했어요.</p>}
    </>
  );
}
