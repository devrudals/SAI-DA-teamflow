"use client";

// 로그인 후 화면의 틀: 상단 팀 정보 + 내비게이션(모바일은 하단 탭).
import Link from "next/link";
import { usePathname } from "next/navigation";
import { MOCK_TEAM, ME } from "@/lib/mock/data";
import { StatePanel } from "./StatePanel";

const NAV = [
  { href: "/home", label: "내 화면", icon: "M3 11.5 12 4l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" },
  { href: "/team", label: "팀", icon: "M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm8 0a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM2 20c0-3 3-5 6-5s6 2 6 5M14 15.2c.6-.1 1.3-.2 2-.2 3 0 6 2 6 5" },
  { href: "/upload", label: "업로드", icon: "M12 16V4m0 0-4 4m4-4 4 4M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4" },
  { href: "/letters", label: "편지함", icon: "M3 6h18v12H3zM3 7l9 6 9-6" },
  { href: "/settings", label: "설정", icon: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" },
];

function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

// demo: 가상 데이터 화면(/demo 아래)이면 true. 주소로 판단하지 않고 레이아웃(app/demo, app/(real))이 정한다
// (공유 레이아웃은 미리 렌더링돼 주소에 따라 글자를 바꾸면 서버·브라우저 결과가 달라졌음).
// 예시 화면은 메뉴 링크도 /demo 아래로 간다.
export function AppShell({ children, demo }: { children: React.ReactNode; demo: boolean }) {
  const pathname = usePathname();
  const real = !demo;
  const base = demo ? "/demo" : "";

  return (
    <div className="shell">
      {!real && (
        <div className="demo-banner" role="note">
          <strong>예시 데이터</strong>
          <span id="demo-note">실제 사람·대화가 아닌 가상 데이터로 보여 주는 화면이에요. 저장·발송 버튼은 눌러도 동작하지 않아요. <Link href="/" className="link">처음으로</Link></span>
        </div>
      )}
      <header className="topbar">
        <Link href={`${base}/home`} className="brand" aria-label="사이:다 내 화면으로">
          사이<span className="brand-colon">:</span>다
        </Link>
        {real ? (
          <div className="topbar-team"><span className="topbar-team-name">실제 데이터</span></div>
        ) : (
          <div className="topbar-team">
            <span className="topbar-team-name">{MOCK_TEAM.name}</span>
            <span className="topbar-me">{ME.name} 님</span>
          </div>
        )}
      </header>

      <nav className="nav" aria-label="주요 메뉴">
        {NAV.map((item) => {
          const href = base + item.href;
          const active = isActive(pathname, href);
          return (
            <Link key={item.href} href={href} className={`nav-item ${active ? "is-active" : ""}`} aria-current={active ? "page" : undefined}>
              <svg viewBox="0 0 24 24" aria-hidden="true" className="nav-icon">
                <path d={item.icon} />
              </svg>
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>

      <main className="content" id="main">
        {children}
      </main>

      {!real && <StatePanel />}
    </div>
  );
}
