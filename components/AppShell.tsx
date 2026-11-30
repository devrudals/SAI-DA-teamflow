"use client";

// 로그인 후 화면의 틀: 상단(로고 + 프로필 메뉴) + 메뉴 3개(사이다 / 팀 현황 / 편지함, 휴대폰은 하단 탭).
// 설정·팀 관리·로그아웃은 오른쪽 위 프로필 메뉴에 둔다. 업로드는 메뉴에 없고 사이다에게 파일을 건넨다.
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { SourceProvider } from "@/lib/client/source";
import { api } from "@/lib/client/teams";
import { DEMO_ME } from "@/lib/demo/board";
import { StatePanel } from "./StatePanel";

const NAV = [
  { href: "/home", label: "사이다", icon: "M4 5h16v11H9l-5 4zM8.5 10.5h.01M12 10.5h.01M15.5 10.5h.01" },
  { href: "/team", label: "팀 현황", icon: "M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm8 0a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM2 20c0-3 3-5 6-5s6 2 6 5M14 15.2c.6-.1 1.3-.2 2-.2 3 0 6 2 6 5" },
  { href: "/letters", label: "편지함", icon: "M3 6h18v12H3zM3 7l9 6 9-6" },
];

function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

// demo: 가상 데이터 화면(/demo 아래)이면 true. 주소로 판단하지 않고 레이아웃(app/demo, app/(real))이 정한다
// (공유 레이아웃은 미리 렌더링돼 주소에 따라 글자를 바꾸면 서버·브라우저 결과가 달라졌음).
export function AppShell({ children, demo }: { children: React.ReactNode; demo: boolean }) {
  const pathname = usePathname();
  const base = demo ? "/demo" : "";

  return (
    <SourceProvider demo={demo}>
      <div className="shell">
        {demo && (
          <div className="demo-banner" role="note">
            <strong>예시 데이터</strong>
            <span id="demo-note">실제 사람·대화가 아닌 가상 데이터로 보여 주는 화면이에요. 저장·발송 버튼은 눌러도 동작하지 않아요. <Link href="/" className="link">처음으로</Link></span>
          </div>
        )}
        <header className="topbar">
          <Link href={`${base}/home`} className="brand" aria-label="사이:다 사이다 화면으로">
            사이<span className="brand-colon">:</span>다
          </Link>
          <ProfileMenu demo={demo} base={base} />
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

        {demo && <StatePanel />}
      </div>
    </SourceProvider>
  );
}

// 오른쪽 위 프로필 메뉴: 설정·팀 관리·로그아웃. Esc·바깥 클릭·이동하면 닫힌다.
function ProfileMenu({ demo, base }: { demo: boolean; base: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const [name, setName] = useState<string | null>(demo ? DEMO_ME.name : null);
  const [signedIn, setSignedIn] = useState(demo);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (demo) return;
    api<{ nickname: string | null }>("/api/me").then((r) => {
      if (r.http === 200 && r.body.data) {
        setSignedIn(true);
        setName(r.body.data.nickname);
      }
    });
  }, [demo]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 다른 화면으로 가면 메뉴를 닫음
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        btn.current?.focus();
      }
    };
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
    };
  }, [open]);

  if (!signedIn) return null;

  async function logout() {
    await api("/api/auth/logout", { method: "POST" });
    router.push("/");
    router.refresh();
  }

  const label = name ?? "내 계정";
  return (
    <div className="profile" ref={ref}>
      <button ref={btn} type="button" className="profile-btn" aria-expanded={open} aria-controls="profile-menu" onClick={() => setOpen((v) => !v)}>
        <span className="avatar" aria-hidden="true">{label.slice(0, 1)}</span>
        <span className="profile-name">{label}</span>
        <span className="sr-only"> 프로필 메뉴</span>
      </button>
      {open && (
        <ul className="profile-menu" id="profile-menu">
          <li><Link href={`${base}/settings`}>설정</Link></li>
          <li><Link href={`${base}/teams/new`}>팀 관리·초대</Link></li>
          <li>{demo ? <Link href="/">처음으로</Link> : <button type="button" onClick={logout}>로그아웃</button>}</li>
        </ul>
      )}
    </div>
  );
}
