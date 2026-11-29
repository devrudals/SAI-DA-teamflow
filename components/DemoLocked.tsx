// /demo(예시 데이터) 화면의 저장·발송 버튼: 눌러도 동작하지 않는다. 이유는 화면 맨 위 배너(id="demo-note")가 알려 준다.
export function DemoLockedButton({ className = "btn btn-primary", children }: { className?: string; children: React.ReactNode }) {
  return (
    <button type="button" className={className} disabled aria-describedby="demo-note">
      {children}
    </button>
  );
}
