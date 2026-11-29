"use client";

// 실제 데이터 화면들이 함께 쓰는 상태 표시: 불러오는 중 · 로그인 필요 · 팀 없음 · 오류 · 팀 고르기.
// 빈 상태는 안내문 대신 사이다 한마디 + 다음 행동 버튼으로 보여 준다(문장은 정해진 것, AI 호출 없음).
import Link from "next/link";
import { Card } from "./ui";
import { StatusFigure } from "./Saida";
import type { MyTeam } from "@/lib/client/teams";

export function LoadingCard() {
  return <Card><p role="status">불러오는 중…</p></Card>;
}

export function SignInCard({ next }: { next: string }) {
  return (
    <Card>
      <StatusFigure mood="hello" size={56}>
        <p><strong>로그인하면 사이다가 도와드릴게요.</strong></p>
        <p className="muted small">카카오 계정으로 시작해요.</p>
      </StatusFigure>
      <div className="btn-row">
        <a className="btn btn-kakao" href={`/api/auth/kakao/login?next=${encodeURIComponent(next)}`}>카카오로 로그인</a>
        <Link className="btn btn-ghost" href="/demo">예시 데이터로 둘러보기</Link>
      </div>
    </Card>
  );
}

export function NoTeamCard() {
  return (
    <Card>
      <StatusFigure mood="hello" size={56}>
        <p><strong>아직 함께하는 팀이 없어요.</strong></p>
        <p className="muted small">팀을 만들거나 받은 초대 링크로 들어와 주세요.</p>
      </StatusFigure>
      <div className="btn-row">
        <Link className="btn btn-primary" href="/teams/new">팀 만들기·참여</Link>
      </div>
    </Card>
  );
}

export function ErrorCard({ onRetry }: { onRetry?: () => void }) {
  return (
    <Card>
      <StatusFigure mood="worried" size={56}>
        <p><strong>정보를 불러오지 못했어요.</strong></p>
        <p className="muted small">잠시 후 다시 시도해 주세요.</p>
      </StatusFigure>
      {onRetry && <div className="btn-row"><button type="button" className="btn btn-secondary" onClick={onRetry}>다시 시도</button></div>}
    </Card>
  );
}

// 팀이 2개 이상일 때만 보인다
export function TeamPicker({ teams, teamId, onChange }: { teams: MyTeam[]; teamId: string; onChange: (id: string) => void }) {
  if (teams.length < 2) return null;
  return (
    <label className="field team-picker">
      <span className="field-label">팀</span>
      <select value={teamId} onChange={(e) => onChange(e.target.value)}>
        {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
      </select>
    </label>
  );
}
