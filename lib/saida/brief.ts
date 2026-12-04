// 사이다가 대화로 알려 주는 '오늘 챙길 것'. AI를 쓰지 않는 고정 문장이고, 숫자는 넘겨받은 데이터에서만 센다.
// 외부 호출 없음(scripts/test-saida-brief.ts에서 바로 테스트).
import { daysUntil, type BoardTask } from "../model/board.ts";

export type MyNudge = {
  id: string; kind: string; topic: string; body: string; createdAt: string; linkPath?: string | null;
  // P9: 결과물을 낸 담당자에게 "끝남으로 바꿀까요?"(업무당 한 번). 업무가 이미 끝났으면 버튼 없이 보여 준다
  askDone?: { teamId: string; taskId: string; taskStatus: string | null } | null;
};

// 내 업무: 담당이 나이고 끝나지 않은 것
export const myOpenTasks = (tasks: BoardTask[], myId: string) => tasks.filter((t) => t.assignee?.userId === myId && t.status !== "done");

// 첫 말풍선(두 줄 이내): "오늘 마감 1개, 의견을 기다리는 논의가 1개 있어요."
export function briefLine(myTasks: BoardTask[], nudges: MyNudge[], today: string): string {
  const dueToday = myTasks.filter((t) => t.due !== null && daysUntil(t.due, today) === 0).length;
  const overdue = myTasks.filter((t) => t.due !== null && daysUntil(t.due, today) < 0).length;
  const week = myTasks.filter((t) => t.due !== null && daysUntil(t.due, today) > 0 && daysUntil(t.due, today) <= 7).length;
  const opinions = nudges.filter((n) => n.kind === "opinion_request").length;
  const parts: string[] = [];
  if (overdue) parts.push(`마감이 지난 일 ${overdue}개`);
  if (dueToday) parts.push(`오늘 마감 ${dueToday}개`);
  if (!dueToday && !overdue && week) parts.push(`이번 주 마감 ${week}개`);
  if (opinions) parts.push(`의견을 기다리는 논의가 ${opinions}개`);
  if (!parts.length) return myTasks.length ? "오늘 급한 마감은 없어요. 무엇을 도와드릴까요?" : "지금 맡은 일은 없어요. 무엇을 도와드릴까요?";
  return `${parts.join(", ")} 있어요.`;
}

const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
export function dDayLabel(due: string | null, today: string) {
  if (!due) return "마감 미정";
  const n = daysUntil(due, today);
  return n === 0 ? "오늘" : n > 0 ? `D-${n}` : `D+${-n}`;
}

// [이번 주 내 할 일] 답: 7일 안 마감(지난 것 포함) + 마감 미정. 마감 순.
export function weekReply(myTasks: BoardTask[], today: string): { text: string; rows: { id: string; label: string; title: string; due: string | null }[] } {
  const rows = myTasks
    .filter((t) => t.due === null || daysUntil(t.due, today) <= 7)
    .sort((a, b) => (a.due ?? "9999").localeCompare(b.due ?? "9999"))
    .map((t) => ({ id: t.id, label: dDayLabel(t.due, today), title: t.title, due: t.due ? md(t.due) : null }));
  if (!rows.length) return { text: "이번 주에 마감인 내 일은 없어요.", rows };
  const later = myTasks.length - rows.length;
  return { text: `이번 주 내 할 일은 ${rows.length}개예요.${later ? ` 그 뒤 마감인 일도 ${later}개 있어요.` : ""}`, rows };
}
