"use client";

// 팀 현황(설계 §6, 팀원 모두가 보는 정보): 프로젝트 기간 → 바뀐 결정 확인 → 이번 주 할 일 → [노선도 | 사람별 | 대화 속 자료] → 확인 필요 → 팀 공지.
// 넓은 화면 사이다 화면의 오른쪽 칸과 /team이 같이 쓴다. 개인 요청·리마인드·편지는 여기 없다.
// 역을 누르면 역 상세(근거·자료·AI 정리·고치기·되돌리기). 바뀐 곳(내 마지막 방문 이후, 브리핑과 같은 기준)과 방금 정리한 파일의 칸을 반짝 표시한다.
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api, json } from "@/lib/client/teams";
import { Badge, Meta, Missing, StatusBadge } from "@/components/ui";
import { StatusFigure } from "@/components/Saida";
import { Metro } from "@/components/team/Metro";
import { AckBlock, ResourceList, StationDetail, type BoardActions } from "@/components/team/StationDetail";
import { NameLinker, OrganizeTools } from "@/components/team/OrganizeTools";
import { formatDate, formatDateTime } from "@/lib/format";
import { boardIsEmpty, weekTodo, type Board, type BoardTask } from "@/lib/model/board";
import { buildMetro, type Station } from "@/lib/model/metro";
import { attachResources, changedStations, initial, meetingAgenda, peopleView, periodView } from "@/lib/model/team-view";
import { dDayLabel } from "@/lib/saida/brief";
import { useSource } from "@/lib/client/source";
import { useDemoScene } from "@/lib/client/demo-scene";
import { DEMO_SUBMISSIONS, DEMO_TK01_SUBMISSION } from "@/lib/demo/board";
import { SUBMIT_LINK } from "@/lib/demo/steps";

const NOTICE_LABEL = { notice: "공지", deadline: "마감 리마인드", opinion_request: "전체 의견 요청" } as const;
const STATUS_WORD = { planned: "예정", in_progress: "진행 중", done: "해결", needs_check: "확인 필요" } as const;
type View = "metro" | "people" | "resources";

// standalone: /team처럼 이 패널이 화면 전체일 때 제목을 h1로 쓴다. highlightUpload: 방금 정리한 업로드(바뀐 칸 강조)
export function TeamPanel({ board, today, figure = true, compact = false, standalone = false, highlightUpload = null, onChanged, openStation, children }: {
  board: Board; today: string; figure?: boolean; compact?: boolean; standalone?: boolean; highlightUpload?: string | null;
  onChanged?: () => Promise<void>; openStation?: string | null; children?: React.ReactNode;
}) {
  const { base, demo } = useSource();
  const scene = useDemoScene();
  const [view, setView] = useState<View>("metro");
  // /demo/team?view=people(시연 끝 카드의 [사람별 참여 기록 보기])로 들어오면 사람별 탭을 연다
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 주소의 보기 탭을 처음 한 번 읽음
    if (demo && new URLSearchParams(window.location.search).get("view") === "people") setView("people");
  }, [demo]);
  const [selected, setSelected] = useState<string | null>(null);
  const [agenda, setAgenda] = useState(false);
  // /demo 따라 보는 시연(P13): 보기 탭·열린 역은 단계 상태를 따른다(←로 돌아가도 같은 화면)
  const flowView = scene?.flow.teamView;
  const flowStation = scene?.flow.station;
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 단계 상태가 바뀔 때만 맞춤
    if (flowView) setView(flowView);
  }, [flowView]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 단계 상태가 바뀔 때만 맞춤
    if (scene) setSelected(flowStation ?? null);
  }, [flowStation, scene ? 1 : 0]); // eslint-disable-line react-hooks/exhaustive-deps

  const metro = useMemo(() => buildMetro(board, today), [board, today]);
  const attached = useMemo(() => attachResources(metro, board.resources ?? []), [metro, board.resources]);
  const changed = useMemo(() => changedStations(metro, board.changed), [metro, board.changed]);
  const highlight = useMemo(() => {
    const set = new Set(changed.stations);
    if (highlightUpload) for (const l of metro.lines) for (const s of l.stations) if (s.prov.uploadId === highlightUpload) set.add(s.id);
    return set;
  }, [changed, highlightUpload, metro]);

  // 개인 요청의 링크(/team?station=d:…)로 들어오면 그 역을 바로 연다
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 주소로 받은 역을 처음 한 번 연다
    if (openStation) setSelected(openStation);
  }, [openStation]);

  const actions: BoardActions = useMemo(() => {
    const call = async (path: string, init: RequestInit) => {
      const r = await api(path, init);
      if (r.http >= 200 && r.http < 300) { await onChanged?.(); return null; }
      return r.body.message;
    };
    return {
      demo,
      // 시연에서 낸 링크는 하늘이 입력칸에 쓴 그 링크(SUBMIT_LINK)로 이력에 보인다
      demoSubmissions: demo ? (scene?.submitted ? { ...DEMO_SUBMISSIONS, "TK-01": [{ ...DEMO_TK01_SUBMISSION, url: SUBMIT_LINK }] } : DEMO_SUBMISSIONS) : undefined,
      demoFlow: scene ? { link: scene.live?.field === "sub" ? scene.live.value : scene.flow.subLink, submit: () => scene.tryFx("submit") } : undefined,
      edit: (body) => call(`/api/teams/${board.teamId}/items`, json("PATCH", body)),
      revert: (entity, id) => call(`/api/teams/${board.teamId}/revert`, json("POST", { entity, id })),
      changeDecision: (decisionId, content) => call(`/api/teams/${board.teamId}/items`, json("POST", { decisionId, content })),
      ack: async (decisionId, on) => {
        if (scene) { scene.ack(decisionId, on); return null; }
        if (demo) return "예시 화면에서는 저장하지 않아요.";
        return call(`/api/decisions/${decisionId}/ack`, { method: on ? "POST" : "DELETE" });
      },
      refresh: async () => { await onChanged?.(); },
    };
  }, [board.teamId, demo, onChanged, scene]);


  const station: Station | null = selected ? metro.lines.flatMap((l) => l.stations).find((s) => s.id === selected) ?? null : null;
  const line = station ? metro.lines.find((l) => l.stations.some((s) => s.id === station.id)) ?? null : null;
  const close = useCallback(() => setSelected(null), []);

  if (boardIsEmpty(board)) {
    const text = board.lastUploadAt ? "올라온 대화를 정리하는 중이거나, 정리할 내용이 아직 없어요." : "대화 파일을 건네주시면 주제별로 정리해 둘게요.";
    return (
      <section className="panel" aria-labelledby="board-title">
        <PanelHead board={board} standalone={standalone} />
        <PeriodBar board={board} today={today} />
        {figure ? (
          <StatusFigure mood="sleep" size={56}><p>아직 정리된 내용이 없어요.</p><p className="muted small">{text}</p></StatusFigure>
        ) : <p className="muted">아직 정리된 내용이 없어요. {text}</p>}
        <div className="btn-row">
          <Link className="btn btn-secondary btn-sm" href={`${base}/home?give=1`}>대화 파일 건네기</Link>
          <Link className="btn btn-ghost btn-sm" href={`${base}/teams/new`}>팀원 초대하기</Link>
        </div>
        <PendingNote board={board} base={base} />
        {children}
        <FutureNote />
      </section>
    );
  }

  const todo = weekTodo(board.tasks, today);
  const checks = board.clarifications.filter((c) => c.status === "open");
  const changedDecisions = board.decisions.filter((d) => d.supersedesId && board.acks?.[d.id]).slice(0, 5);
  const newCount = changed.stations.size + (board.changed ?? []).filter((k) => k.startsWith("notice:")).length;

  const ackRow = changedDecisions[0] ? board.acks?.[changedDecisions[0].id] : undefined;
  const lastRun = board.runs?.[0]?.createdAt ?? null;
  const lastSorted = [board.lastUploadAt, lastRun].filter(Boolean).sort().at(-1) ?? null;
  const pv = periodView(board.period, today);
  const loose = metro.lines.find((l) => l.topicId === null)?.stations.length ?? 0;

  const views = (
    <div className="board-block">
      <div className="view-tabs" role="tablist" aria-label="팀 현황 보기">
        {([["metro", "주제별 노선도"], ["people", "사람별"], ["resources", `대화 속 자료 ${board.resources?.length ?? 0}`]] as const).map(([k, l]) => (
          <button key={k} type="button" role="tab" id={`vt-${k}`} data-demo-target={`tab-${k}`} aria-controls={`vp-${k}`} aria-selected={view === k} tabIndex={view === k ? 0 : -1} className={`view-tab ${view === k ? "is-on" : ""}`}
            onClick={() => setView(k)}
            onKeyDown={(e) => {
              const order: View[] = ["metro", "people", "resources"];
              const i = order.indexOf(view);
              if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
                const next = order[(i + (e.key === "ArrowRight" ? 1 : 2)) % 3];
                setView(next);
                document.getElementById(`vt-${next}`)?.focus();
              }
            }}>{l}</button>
        ))}
      </div>
      <div role="tabpanel" id={`vp-${view}`} aria-labelledby={`vt-${view}`}>
        {view === "metro" && <Metro metro={metro} today={today} onSelect={(s) => setSelected(s.id)} highlight={highlight} changedLines={changed.lines} resourceCount={attached.byStation} />}
        {view === "people" && <PeopleView board={board} today={today} onOpen={(id) => setSelected(`t:${id}`)} />}
        {view === "resources" && <ResourcesView board={board} metro={metro} attached={attached} />}
      </div>
      {view === "metro" && loose > 0 && metro.lines.length > 0 && (
        <p className="small muted">&lsquo;주제 없이 정리된 항목&rsquo;이 {loose}개예요. 아래 [주제 다시 묶기]로 주제별로 나눌 수 있어요.</p>
      )}
    </div>
  );
  const todoBlock = (
    <div className="board-block side-card">
      <h3 className="board-h">이번 주 할 일 <span className="muted small">{todo.length}개</span></h3>
      {todo.length === 0 ? <p className="muted small">이번 주에 마감인 일은 없어요.</p> : (
        <ul className="todo-list">
          {todo.map((t) => <TodoRow key={t.id} t={t} today={today} fresh={highlight.has(`t:${t.id}`)} justApproved={!!scene?.justApproved.has(t.id)} onOpen={() => setSelected(`t:${t.id}`)} />)}
        </ul>
      )}
    </div>
  );
  const changedBlock = changedDecisions.length > 0 && (
    <div className="board-block side-card">
      <h3 className="board-h">바뀐 결정 <span className="muted small">{changedDecisions.length}개</span></h3>
      <ul className="changed-list">
        {changedDecisions.map((d) => {
          const before = board.decisions.find((x) => x.id === d.supersedesId);
          return (
            <li key={d.id} className="changed-row">
              <button type="button" className="link-button changed-title" onClick={() => setSelected(`d:${d.id}`)}>◇ {d.content}</button>
              {before && <p className="small muted">바뀌기 전: {before.content}</p>}
              <AckBlock ack={board.acks![d.id]} decisionId={d.id} actions={actions} />
            </li>
          );
        })}
      </ul>
    </div>
  );
  const checksBlock = checks.length > 0 && (
    <div className="board-block side-card">
      <h3 className="board-h">확인 필요 <span className="muted small">{checks.length}개</span></h3>
      <ul className="check-list">
        {checks.map((c) => (
          <li key={c.id}>
            <button type="button" className="link-button" onClick={() => setSelected(`t:${c.taskId}`)}>{c.taskTitle}</button>
            <span className="small muted">{c.field === "done" ? "끝났는지 분명하지 않아요" : `${c.field === "assignee" ? "담당자" : "마감"}${c.reason === "conflict" ? "가 대화에서 서로 달라요" : c.reason === "unknown_name" ? "가 팀원과 연결되지 않았어요" : "가 대화에 없어요"}`}</span>
          </li>
        ))}
      </ul>
    </div>
  );
  const noticeBlock = (
    <div className="board-block side-card">
      <h3 className="board-h">팀 공지·리마인드</h3>
      {board.notices.length === 0 ? <p className="muted small">아직 팀 공지가 없어요.</p> : (
        <ul className="list">
          {board.notices.slice(0, compact ? 3 : 10).map((n) => (
            <li key={n.id} className={`notice-row ${(board.changed ?? []).includes(`notice:${n.id}`) ? "is-new" : ""}`}>
              <Badge tone={n.kind === "deadline" ? "warning" : n.kind === "opinion_request" ? "primary" : "neutral"}>{NOTICE_LABEL[n.kind]}</Badge>
              <div>
                <p className="task-title">{n.title}</p>
                {n.body && <p className="small">{n.body}</p>}
                <p className="muted small"><Meta items={[n.author, formatDateTime(n.createdAt)]} /></p>
              </div>
            </li>
          ))}
        </ul>
      )}
      {children}
    </div>
  );

  return (
    <section className={`panel ${compact ? "panel-compact" : "panel-full"}`} aria-labelledby="board-title">
      <PanelHead board={board} standalone={standalone}>
        <button type="button" className="btn btn-ghost btn-sm" aria-expanded={agenda} onClick={() => setAgenda((v) => !v)}>회의 안건 만들기</button>
      </PanelHead>
      {agenda && <AgendaBox board={board} today={today} onClose={() => setAgenda(false)} />}

      {/* 요약 타일(설계 §6 대시보드): 남은 기간·이번 주 할 일·확인 필요·바뀐 결정 확인·마지막 정리. 숫자는 팀 현황 데이터에서만 */}
      <ul className="tiles" aria-label="팀 현황 요약">
        <li className="tile"><span className="tile-label">남은 기간</span><span className="tile-value num">{!pv.known ? "정보 없음" : pv.state === "after" ? "끝남" : pv.state === "before" ? `시작 D-${-pv.elapsedDays}` : pv.left === 0 ? "오늘 끝" : `D-${pv.left}`}</span></li>
        <li className="tile"><span className="tile-label">이번 주 할 일</span><span className="tile-value num">{todo.length}개</span></li>
        <li className={`tile ${checks.length ? "is-warn" : ""}`}><span className="tile-label">확인 필요</span><span className="tile-value num">{checks.length}개</span></li>
        <li className="tile"><span className="tile-label">바뀐 결정 확인</span><span className="tile-value num">{ackRow ? `${ackRow.acked}/${ackRow.total}명` : "없음"}</span></li>
        <li className="tile"><span className="tile-label">마지막 정리</span><span className="tile-value tile-small num">{lastSorted ? formatDateTime(lastSorted) : "아직 없음"}</span></li>
      </ul>

      <PeriodBar board={board} today={today} />

      <PendingNote board={board} base={base} />

      {newCount > 0 && (
        <p className="changed-note small" role="status">지난번 이후 바뀐 곳 <b className="num">{newCount}</b>개를 <span className="glow-sample" aria-hidden="true" />반짝 표시했어요.</p>
      )}

      <div className="board-grid">
        <div className="board-main">
          {compact && changedBlock}
          {compact && todoBlock}
          {views}
          <OrganizeTools board={board} onChanged={onChanged} />
          <NameLinker board={board} onChanged={onChanged} />
        </div>
        {!compact && (
          <div className="board-side">
            {todoBlock}
            {checksBlock}
            {changedBlock}
            {noticeBlock}
          </div>
        )}
      </div>
      {compact && checksBlock}
      {compact && noticeBlock}
      <FutureNote />

      <StationDetail station={station} line={line} board={board} today={today} resources={station ? attached.byStation.get(station.id) ?? [] : []}
        ack={station?.ref.entity === "decision" ? board.acks?.[station.ref.id] : undefined} actions={actions} onClose={close} />
    </section>
  );
}

function PanelHead({ board, standalone, children }: { board: Board; standalone: boolean; children?: React.ReactNode }) {
  const H = standalone ? "h1" : "h2";
  return (
    <header className="panel-head">
      <div>
        <H id="board-title" className="panel-title">팀 현황</H>
        <p className="muted small"><Meta items={[board.teamName, board.lastUploadAt ? `마지막 파일 ${formatDateTime(board.lastUploadAt)}` : "건넨 파일 없음"]} /></p>
      </div>
      {children}
    </header>
  );
}

// 프로젝트 기간 막대(§6.3): 시작일~종료일, 오늘 위치, 남은 할 일·확인 필요 수
function PeriodBar({ board, today }: { board: Board; today: string }) {
  const p = periodView(board.period, today);
  const left = board.tasks.filter((t) => t.status !== "done").length;
  const checks = board.clarifications.filter((c) => c.status === "open").length;
  const label = !p.known ? "프로젝트 기간 정보 없음"
    : p.state === "before" ? `시작 ${-p.elapsedDays}일 전` : p.state === "after" ? `종료 후 ${-p.left}일` : p.left === 0 ? "오늘 종료" : `종료까지 ${p.left}일`;
  return (
    <div className="period">
      <div className="period-top">
        <p className="period-label"><strong>{label}</strong></p>
        <p className="small"><Meta items={[<>남은 할 일 <b className="num">{left}</b>개</>, <>확인 필요 <b className="num">{checks}</b>개</>]} /></p>
      </div>
      {p.known ? (
        <>
          <div className="period-track" role="img" aria-label={`프로젝트 기간 ${formatDate(p.start)}부터 ${formatDate(p.end)}까지, 오늘은 ${Math.round(p.pct)}% 지점`}>
            <span className="period-fill" style={{ width: `${p.pct}%` }} />
            <span className="period-today" style={{ left: `${p.pct}%` }} aria-hidden="true" />
          </div>
          <p className="period-ends small muted" aria-hidden="true"><span>{formatDate(p.start)}</span><span>{formatDate(p.end)}</span></p>
        </>
      ) : <p className="small muted">팀 관리에서 시작일·종료일을 정하면 오늘 위치를 보여 줘요.</p>}
    </div>
  );
}

function TodoRow({ t, today, fresh, justApproved = false, onOpen }: { t: BoardTask; today: string; fresh: boolean; justApproved?: boolean; onOpen: () => void }) {
  const label = dDayLabel(t.due, today);
  return (
    <li className={`todo-row ${fresh ? "is-new" : ""}`}>
      <span className={`dday ${label === "오늘" || label.startsWith("D+") ? "is-urgent" : ""}`}>{label}</span>
      <button type="button" className="todo-title link-button" onClick={onOpen}>{t.title}</button>
      {justApproved && <span className="pill-approved" data-demo-target="just-approved">방금 승인</span>}
      <span className="todo-who small">
        {t.status === "needs_check" || !t.assignee ? <Missing kind="check" /> : null}
        {t.assignee ? <span className="initial" title={t.assignee.name} aria-hidden="true">{initial(t.assignee.name)}</span>
          : t.assigneeAlias ? <span className="initial is-unlinked" title={`${t.assigneeAlias}(팀원과 연결 안 됨)`} aria-hidden="true">{initial(t.assigneeAlias)}</span> : null}
        {t.assignee ? <span className="sr-only">담당 {t.assignee.name}</span> : t.assigneeAlias ? <span className="sr-only">담당 {t.assigneeAlias}, 팀원과 연결 안 됨</span> : null}
      </span>
    </li>
  );
}

// 사람별 보기(§6.5): 맡은 일과 상태만. 대화량·접속 기록·점수·순위 없음
function PeopleView({ board, today, onOpen }: { board: Board; today: string; onOpen: (taskId: string) => void }) {
  const rows = peopleView(board);
  return (
    <div className="people">
      <p className="small muted">맡은 일, 낸 결과물처럼 행동만 기록해요. 대화량·접속 기록은 세지 않고 점수나 순위도 매기지 않아요. 결정 확인 수는 내 것만 보여요.</p>
      <ul className="people-list" data-demo-target="people-list">
        {rows.map((r) => (
          <li key={r.userId ?? "none"} className="person">
            <p className="person-head">
              <span className={`initial ${r.unlinked ? "is-unlinked" : ""}`} aria-hidden="true">{r.userId || r.unlinked ? initial(r.name) : "?"}</span>
              <strong>{r.name}{r.isMe ? " (나)" : ""}</strong>
              {r.unlinked && <span className="pill-unlinked">팀원과 연결 안 됨</span>}
              <span className="small muted"><Meta items={(["planned", "in_progress", "done", "needs_check"] as const).filter((k) => r.counts[k]).map((k) => `${STATUS_WORD[k]} ${r.counts[k]}`)} /></span>
            </p>
            {r.record && (r.record.few ? <p className="small muted">아직 기록이 적어요.</p> : (
              <p className="small person-record">
                <Meta items={[`담당 업무 ${r.record.tasks}개(끝남 ${r.record.done}개)`, `제출 정시 ${r.record.onTime}개`, `지각 ${r.record.late}개`, r.record.acks !== null && `결정 확인 ${r.record.acks}개(나만 보기)`]} />
              </p>
            ))}
            {r.tasks.length === 0 ? (r.record?.few ? null : <p className="small muted">맡은 일이 없어요.</p>) : (
              <ul className="person-tasks">
                {r.tasks.map((t) => (
                  <li key={t.id}>
                    <button type="button" className="link-button" onClick={() => onOpen(t.id)}>{t.title}</button>
                    <StatusBadge status={t.status} />
                    <span className="small muted num">{t.due ? (t.status === "done" ? formatDate(t.due) : dDayLabel(t.due, today)) : "마감 미정"}</span>
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

// 대화 속 자료(§6.6): 링크·파일 이름을 주제별로. 파일 자체는 저장하지 않는다
function ResourcesView({ board, metro, attached }: { board: Board; metro: ReturnType<typeof buildMetro>; attached: ReturnType<typeof attachResources> }) {
  const all = board.resources ?? [];
  if (!all.length) return <p className="small muted">대화에서 공유된 링크나 파일 이름이 아직 없어요.</p>;
  return (
    <div className="resources">
      <p className="small muted">대화에 나온 링크와 파일 이름만 모았어요. 파일은 저장하지 않아요.</p>
      {metro.lines.filter((l) => attached.byLine.get(l.key)?.length).map((l) => (
        <section key={l.key} aria-label={l.title}>
          <h4 className="metro-vtitle">{l.title}</h4>
          <ResourceList items={attached.byLine.get(l.key)!} />
        </section>
      ))}
      {attached.loose.length > 0 && (
        <section aria-label="주제를 찾지 못한 자료">
          <h4 className="metro-vtitle">주제를 찾지 못한 자료</h4>
          <ResourceList items={attached.loose} />
        </section>
      )}
    </div>
  );
}

// 회의 안건 초안(§4.7): 쟁점·확인 필요·마감 임박 항목으로만. 고친 뒤 복사해 단톡방에 붙여 넣는다. 결정은 사람이 회의에서
function AgendaBox({ board, today, onClose }: { board: Board; today: string; onClose: () => void }) {
  const draft = useMemo(() => meetingAgenda(board, today), [board, today]);
  const [text, setText] = useState(draft.text);
  const [copied, setCopied] = useState("");
  async function copy() {
    try { await navigator.clipboard.writeText(text); setCopied("복사했어요. 단톡방에 붙여 넣어 주세요."); }
    catch { setCopied("복사하지 못했어요. 글을 직접 선택해 복사해 주세요."); }
  }
  return (
    <div className="agenda">
      <label className="field" htmlFor="agenda-text">
        <span className="field-label">회의 안건 초안 <span className="muted small">항목 {draft.count}개</span></span>
        <textarea id="agenda-text" value={text} onChange={(e) => setText(e.target.value)} rows={Math.min(14, text.split("\n").length + 1)} />
      </label>
      <p className="field-help">팀 현황의 쟁점·확인 필요·{3}일 안 마감인 일로만 만들었어요. 결정은 회의에서 사람이 해요.</p>
      <div className="btn-row">
        <button type="button" className="btn btn-primary btn-sm" onClick={copy}>복사</button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setText(draft.text)}>처음 초안으로</button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>닫기</button>
      </div>
      {copied && <p className="small" role="status">{copied}</p>}
    </div>
  );
}

function FutureNote() {
  return (
    <details className="more">
      <summary>앞으로 추가될 기능</summary>
      <p className="field-help">&ldquo;(논의 중) 어디 계신가요?&rdquo; 실시간 알림은 단톡방 실시간 연동이 필요해 아직 제공하지 않아요. 지금은 대화 파일을 건넨 뒤 &ldquo;(논의 후) 의견을 주세요!&rdquo; 요청까지 지원해요.</p>
    </details>
  );
}

// 반영 대기(P8): 승인 전 후보는 노선도·사람별에 넣지 않고 개수만 보여 준다. 확인 카드는 사이다 대화에 있다
function PendingNote({ board, base }: { board: Board; base: string }) {
  const n = board.pending ?? 0;
  if (!n) return null;
  return (
    <p className="pending-note small" role="status" data-demo-target="pending-note">
      <span>반영 대기 <b className="num">{n}</b>개</span>
      <span className="muted">승인하기 전에는 팀 현황에 나오지 않아요.</span>
      <Link className="link" href={`${base}/home?review=1`} data-demo-target="pending-go">확인하기</Link>
    </p>
  );
}
