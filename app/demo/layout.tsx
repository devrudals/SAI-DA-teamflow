import { AppShell } from "@/components/AppShell";

// 예시 데이터 화면(/demo 아래, 읽기 전용): 맨 위에 "예시 데이터" 배너와 상태 미리보기 패널을 표시한다.
// 저장·발송 버튼은 DemoLockedButton으로 막고, 사이다 챗은 미리 준비된 답만 보여 준다(AI 호출 없음).
export default function DemoLayout({ children }: { children: React.ReactNode }) {
  return <AppShell demo>{children}</AppShell>;
}
