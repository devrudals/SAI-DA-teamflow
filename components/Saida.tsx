// 사이다 캐릭터. 상태를 알리는 자리에만 한 화면에 하나 쓰고, 같은 뜻의 글을 옆에 둔다.
// 옆 글이 같은 내용을 전하므로 기본 alt는 비운다(스크린리더 중복 낭독 방지).
import Image from "next/image";

export type SaidaMood = "default" | "hello" | "thinking" | "talking" | "great" | "alert" | "worried" | "sleep";

export function Saida({ mood, size = 56, alt = "" }: { mood: SaidaMood; size?: number; alt?: string }) {
  return <Image src={`/brand/saida-${mood}.webp`} width={size} height={size} alt={alt} className="saida" />;
}

// 캐릭터 + 같은 뜻의 짧은 글
export function StatusFigure({ mood, size = 56, children }: { mood: SaidaMood; size?: number; children: React.ReactNode }) {
  return (
    <div className="status-figure">
      <Saida mood={mood} size={size} />
      <div>{children}</div>
    </div>
  );
}
