"use client";

// 개발용: 대화 업로드·중복 제거·이름 연결 실제 동작 확인 페이지(가상 데이터 아님)
import { useCallback, useEffect, useState } from "react";
import { Badge, Callout, Card, PageTitle } from "@/components/ui";
import { formatDateTime } from "@/lib/format";
import { AnalysisPanel } from "@/components/AnalysisPanel";

type Api<T> = { status: "ok" | "error"; data: T | null; message: string };
type Team = { id: string; name: string; role: string; iConsented: boolean; consent: { members: number; consented: number } };
type Member = { userId: string; nickname: string | null; role: string; consentedAt: string | null; isMe: boolean };
type ChatName = { name: string; memberId: string | null; messages: number };
type UploadResult = {
  uploadId?: string;
  format: string;
  totalLines: number;
  newMessages: number;
  duplicates: number;
  parseFailures: number;
  failures?: { line: number; reason: string }[];
  chatNames?: ChatName[];
  analysisAllowed?: boolean;
  consent?: { total: number; consented: number };
  uploadedAt?: string;
};

async function api<T>(path: string, init?: RequestInit): Promise<{ http: number; body: Api<T> }> {
  const res = await fetch(path, init);
  return { http: res.status, body: (await res.json()) as Api<T> };
}
const json = (method: string, body: unknown): RequestInit => ({ method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

export default function UploadDevPage() {
  const [state, setState] = useState<"loading" | "ready" | "signed-out" | "error">("loading");
  const [teams, setTeams] = useState<Team[]>([]);
  const [teamId, setTeamId] = useState("");
  const [members, setMembers] = useState<Member[]>([]);
  const [newName, setNewName] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "info" | "warning" | "danger"; text: string } | null>(null);
  const [result, setResult] = useState<UploadResult | null>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({});

  const loadTeams = useCallback(async () => {
    const r = await api<{ items: Team[] }>("/api/teams");
    if (r.http === 401) return setState("signed-out");
    if (r.body.status !== "ok" || !r.body.data) return setState("error");
    setTeams(r.body.data.items);
    setTeamId((cur) => cur || r.body.data!.items[0]?.id || "");
    setState("ready");
  }, []);

  const loadMembers = useCallback(async (id: string) => {
    if (!id) return setMembers([]);
    const r = await api<{ items: Member[] }>(`/api/teams/${id}/members`);
    setMembers(r.body.data?.items ?? []);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 마운트 때 서버에서 내 팀을 불러옴
    loadTeams();
  }, [loadTeams]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 팀이 바뀌면 팀원 목록을 다시 불러옴
    loadMembers(teamId);
  }, [teamId, loadMembers]);

  const team = teams.find((t) => t.id === teamId);

  async function createTeam() {
    setBusy(true);
    const today = new Date().toISOString().slice(0, 10);
    const r = await api<{ id: string }>("/api/teams", json("POST", { name: newName, startDate: today, endDate: today }));
    setMsg({ tone: r.body.status === "ok" ? "info" : "danger", text: r.body.message });
    if (r.body.data) setTeamId(r.body.data.id);
    setNewName("");
    setBusy(false);
    await loadTeams();
  }

  async function setConsent(consent: boolean) {
    setBusy(true);
    const r = await api("/api/teams/" + teamId + "/consent", json("POST", { consent }));
    setMsg({ tone: "info", text: r.body.message });
    setBusy(false);
    await loadTeams();
    await loadMembers(teamId);
    if (result?.uploadId) await refreshResult(result.uploadId);
  }

  function applyChatNames(names: ChatName[] | undefined) {
    setMapping(Object.fromEntries((names ?? []).map((n) => [n.name, n.memberId ?? ""])));
  }

  async function refreshResult(uploadId: string) {
    const r = await api<UploadResult>(`/api/uploads/${uploadId}`);
    if (r.body.data) {
      setResult((prev) => ({ ...prev, ...r.body.data! }));
      applyChatNames(r.body.data.chatNames);
    }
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
    if (r.body.data) {
      setResult(r.body.data);
      applyChatNames(r.body.data.chatNames);
    }
    setBusy(false);
  }

  async function saveMapping() {
    if (!result?.uploadId) return;
    setBusy(true);
    const mappings = Object.entries(mapping).map(([chatName, memberId]) => ({ chatName, memberId: memberId || null }));
    const r = await api<{ chatNames: ChatName[] }>(`/api/uploads/${result.uploadId}/mapping`, json("POST", { mappings }));
    setMsg({ tone: r.body.status === "ok" ? "info" : "danger", text: r.body.message });
    if (r.body.data) applyChatNames(r.body.data.chatNames);
    setBusy(false);
  }

  return (
    <main className="content" id="main">
      <PageTitle title="대화 업로드 확인 (개발용)" desc={<>이 페이지는 <strong>실제 데이터</strong>예요. 올린 파일의 원본은 저장하지 않고, 정리된 메시지만 저장해요.</>} />
      <div><Badge tone="success">실제 데이터</Badge></div>

      {state === "loading" && <Card><p role="status">불러오는 중…</p></Card>}
      {state === "error" && <Callout tone="danger" title="정보를 불러오지 못했어요">잠시 후 새로고침해 주세요.</Callout>}
      {state === "signed-out" && (
        <Card title="로그인이 필요해요">
          <a className="btn btn-kakao" href="/api/auth/kakao/login?next=/dev/upload">카카오로 로그인</a>
        </Card>
      )}

      {state === "ready" && (
        <>
          <Card title="팀">
            {teams.length > 0 && (
              <label className="field">
                <span className="field-label">팀 선택</span>
                <select value={teamId} onChange={(e) => { setTeamId(e.target.value); setResult(null); }}>
                  {teams.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.role === "leader" ? "팀장" : "팀원"})</option>)}
                </select>
              </label>
            )}
            <div className="field-row">
              <label className="field">
                <span className="field-label">새 팀 이름</span>
                <input value={newName} maxLength={40} onChange={(e) => setNewName(e.target.value)} placeholder="예: 생성형AI 7조" />
              </label>
              <button type="button" className="btn btn-secondary" disabled={busy || !newName.trim()} onClick={createTeam} style={{ alignSelf: "end" }}>팀 만들기</button>
            </div>
          </Card>

          {team && (
            <Card title="대화 분석 동의" action={<Badge tone={team.consent.consented === team.consent.members ? "success" : "warning"}>{team.consent.consented}/{team.consent.members}명 동의</Badge>}>
              <ul className="list">
                {members.map((m) => (
                  <li key={m.userId} className="list-row">
                    <span>{m.nickname ?? "닉네임 정보 없음"}{m.isMe && " (나)"} {m.role === "leader" && <Badge tone="primary">팀장</Badge>}</span>
                    {m.consentedAt ? <span className="muted small">동의 · {formatDateTime(m.consentedAt)}</span> : <Badge tone="warning">미동의</Badge>}
                  </li>
                ))}
              </ul>
              <div className="btn-row">
                {team.iConsented
                  ? <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => setConsent(false)}>내 동의 철회</button>
                  : <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => setConsent(true)}>대화 분석에 동의</button>}
              </div>
              <p className="field-help">팀원 모두가 동의하기 전에는 올린 대화를 저장만 하고 분석하지 않아요.</p>
            </Card>
          )}

          {team && (
            <Card title="파일 올리기">
              <div className="dropzone">
                <label className="btn btn-secondary file-btn">
                  파일 선택 (CSV·TXT·MD)
                  <input type="file" accept=".csv,.txt,.md,text/csv,text/plain,text/markdown" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
                </label>
                <p className="muted small">{file?.name ?? "선택한 파일 없음"}</p>
              </div>
              <p className="field-help">지금 확인된 형식은 카카오톡 Mac(CSV) 내보내기예요. Windows·Android·iOS TXT는 샘플로 확인되기 전까지 저장하지 않고 해석 실패로 알려 드려요.</p>
              <button type="button" className="btn btn-primary" disabled={busy || !file} onClick={upload}>업로드</button>
            </Card>
          )}

          {msg && <Callout tone={msg.tone}>{msg.text}</Callout>}

          {result && (
            <Card title="업로드 결과">
              <dl className="stats">
                <div><dt>전체</dt><dd>{result.totalLines}줄</dd></div>
                <div><dt>새 메시지</dt><dd>{result.newMessages}건</dd></div>
                <div><dt>중복</dt><dd>{result.duplicates}건</dd></div>
                <div><dt>해석 실패</dt><dd>{result.parseFailures}건</dd></div>
              </dl>
              <p className="muted small">형식 {result.format === "mac_csv" ? "카카오톡 Mac(CSV)" : "확인되지 않음"}{result.uploadId && ` · 업로드 ${result.uploadId}`}</p>
              {!!result.failures?.length && (
                <details className="evidence">
                  <summary>해석 실패 줄 {result.failures.length}{result.parseFailures > result.failures.length ? `(처음 ${result.failures.length}개만)` : ""}</summary>
                  <ul>{result.failures.map((f) => <li key={f.line}>{f.line}번째 줄 — {f.reason}</li>)}</ul>
                </details>
              )}
              {result.analysisAllowed === false && (
                <Callout tone="warning" title="분석 동의 미완료">대화는 저장했지만, 팀원 모두가 동의하기 전에는 분석하지 않아요.</Callout>
              )}
              {result.analysisAllowed === true && <Callout tone="info">팀원 모두 동의했어요. 아래에서 분석할 수 있어요.</Callout>}
            </Card>
          )}

          {result?.uploadId && !!result.chatNames?.length && (
            <Card title="대화 속 이름 ↔ 팀원 연결">
              <p className="field-help">확실한 이름만 연결하고, 모르겠으면 &lsquo;미연결&rsquo;로 두세요. 사이다는 추측해서 붙이지 않아요.</p>
              <ul className="list">
                {result.chatNames.map((n) => (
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
          {team && result?.uploadId && <AnalysisPanel teamId={team.id} uploadId={result.uploadId} allowed={!!result.analysisAllowed} />}
        </>
      )}
    </main>
  );
}
