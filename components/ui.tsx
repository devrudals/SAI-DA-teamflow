// 공통 UI 조각. 결측값은 0·빈칸 대신 "정보 없음"/"확인 필요"로 보여 준다.
import type { EvidenceRef, TaskStatus } from "@/lib/mock/types";
import { formatDateTime } from "@/lib/format";

export function Card({ title, action, children, className = "" }: {
  title?: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={`card ${className}`}>
      {(title || action) && (
        <header className="card-head">
          {title && <h2 className="card-title">{title}</h2>}
          {action}
        </header>
      )}
      {children}
    </section>
  );
}

const STATUS_LABEL: Record<TaskStatus, string> = {
  planned: "예정",
  in_progress: "진행 중",
  done: "완료",
  needs_check: "확인 필요",
};

export function StatusBadge({ status }: { status: TaskStatus }) {
  return <span className={`badge badge-${status}`}>{STATUS_LABEL[status]}</span>;
}

export function Badge({ tone = "neutral", children }: { tone?: "neutral" | "primary" | "warning" | "danger" | "success"; children: React.ReactNode }) {
  return <span className={`badge badge-tone-${tone}`}>{children}</span>;
}

// 원본에 없는 값. kind로 "정보 없음"(결측)과 "확인 필요"(사람 확인 필요)를 구분한다.
// 메타 문구(이름·시각·상태 등)는 가운뎃점으로 잇지 않고 간격을 둔 조각으로 보여 준다(설계 §2.4)
export function Meta({ items, className = "" }: { items: React.ReactNode[]; className?: string }) {
  const shown = items.filter((x) => x !== null && x !== undefined && x !== false && x !== "");
  return <span className={`meta ${className}`}>{shown.map((x, i) => <span key={i}>{x}</span>)}</span>;
}

export function Missing({ kind = "none" }: { kind?: "none" | "check" }) {
  return <span className="missing">{kind === "check" ? "확인 필요" : "정보 없음"}</span>;
}

export function EvidenceList({ items, label = "근거 메시지" }: { items: EvidenceRef[]; label?: string }) {
  return (
    <details className="evidence">
      <summary>
        {label} {items.length}건
      </summary>
      <ul>
        {items.map((e) => (
          <li key={e.messageId}>
            <p className="evidence-text">&ldquo;{e.text}&rdquo;</p>
            <p className="evidence-meta">
              <Meta items={[e.sender, formatDateTime(e.sentAt), `업로드 ${e.uploadId}`, `메시지 ${e.messageId}`]} />
            </p>
          </li>
        ))}
      </ul>
    </details>
  );
}

export function PageTitle({ title, desc }: { title: string; desc?: React.ReactNode }) {
  return (
    <div className="page-title">
      <h1>{title}</h1>
      {desc && <p>{desc}</p>}
    </div>
  );
}

export function Callout({ tone = "info", title, children }: { tone?: "info" | "warning" | "danger"; title?: string; children: React.ReactNode }) {
  return (
    <div className={`callout callout-${tone}`} role={tone === "danger" ? "alert" : "note"}>
      {title && <strong className="callout-title">{title}</strong>}
      <div>{children}</div>
    </div>
  );
}
