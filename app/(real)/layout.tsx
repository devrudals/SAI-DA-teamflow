import { AppShell } from "@/components/AppShell";

// 실제 데이터로 바뀐 화면들(9단계: 편지). "예시 데이터" 배너와 상태 미리보기를 보여 주지 않는다.
export default function RealLayout({ children }: LayoutProps<"/">) {
  return <AppShell demo={false}>{children}</AppShell>;
}
