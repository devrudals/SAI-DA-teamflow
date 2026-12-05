"use client";

// 로그인 후 화면의 틀: 상단(로고 + 프로필 메뉴) + 메뉴 3개(사이다 / 팀 현황 / 편지함, 휴대폰은 하단 탭).
// 설정·팀 관리·로그아웃은 오른쪽 위 프로필 메뉴에 둔다. 업로드는 메뉴에 없고 사이다에게 파일을 건넨다.
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import { Mail, MessageCircle, UsersRound, type LucideIcon } from "lucide-react";
import { SourceProvider } from "@/lib/client/source";
import { PresenceProvider } from "@/lib/client/presence";
import { armSound, setSoundOn, soundOn } from "@/lib/client/sound";
import { FloatingSaida } from "@/components/saida/FloatingSaida";
import { api } from "@/lib/client/teams";
import { DEMO_ME } from "@/lib/demo/board";
import { StatePanel } from "./StatePanel";
import { DemoControls, DemoSceneProvider } from "@/lib/client/demo-scene";

const NAV: { href: string; label: string; icon: LucideIcon }[] = [
  { href: "/home", label: "사이다", icon: MessageCircle },
  { href: "/team", label: "팀 현황", icon: UsersRound },
  { href: "/letters", label: "편지함", icon: Mail },
];


function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

// demo: 가상 데이터 화면(/demo 아래)이면 true. 주소로 판단하지 않고 레이아웃(app/demo, app/(real))이 정한다
// (공유 레이아웃은 미리 렌더링돼 주소에 따라 글자를 바꾸면 서버·브라우저 결과가 달라졌음).
export function AppShell({ children, demo }: { children: React.ReactNode; demo: boolean }) {
  const pathname = usePathname();
  const base = demo ? "/demo" : "";
  const activeIdx = NAV.findIndex((item) => isActive(pathname, base + item.href));
  // 휴대폰 큰 제목은 탭의 첫 화면에서만(하위 화면은 그 화면의 제목을 쓴다)
  const tabRoot = activeIdx >= 0 && pathname === base + NAV[activeIdx].href;
  // 사이다 화면에는 큰 사이다가 있으므로 따라다니는 작은 사이다는 그 밖의 화면에서만(한 화면에 하나)
  const floating = pathname !== `${base}/home`;

  return (
    <SourceProvider demo={demo}>
      <MaybeScene demo={demo}>
      <PresenceProvider floating={floating}>
      <div className="shell" data-skin="v2" data-tabroot={tabRoot ? "" : undefined}>
        {demo && (
          <div className="demo-banner" role="note">
            <strong>예시 데이터</strong>
            <span id="demo-note"><span className="demo-note-long">실제 사람·대화가 아닌 가상 데이터예요. AI를 부르지 않고 저장해 둔 결과로 재생하며, 저장·발송하지 않아요.</span><span className="demo-note-short">가상 데이터, AI·저장·발송 없음.</span> <Link href="/tour" className="link">둘러보기</Link> <Link href="/" className="link">처음으로</Link></span>
            <DemoControls />
          </div>
        )}
        <header className="topbar">
          <Link href={`${base}/home`} className="brand" aria-label="사이:다 사이다 화면으로">
            <Image src="/brand/dark.png" width={1405} height={609} alt="" className="brand-logo" priority />
          </Link>
          {tabRoot && <span className="tab-title" aria-hidden="true">{NAV[activeIdx].label}</span>}
          <ProfileMenu demo={demo} base={base} />
        </header>

        <nav className="nav" aria-label="주요 메뉴" style={{ "--i": activeIdx } as React.CSSProperties}>
          {NAV.map((item) => {
            const href = base + item.href;
            const active = isActive(pathname, href);
            return (
              <Link key={item.href} href={href} className={`nav-item ${active ? "is-active" : ""}`} data-demo-target={demo ? `nav-${item.href.slice(1)}` : undefined} aria-current={active ? "page" : undefined}>
                <item.icon aria-hidden="true" className="nav-icon" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <main className="content" id="main">
          {children}
        </main>

        {floating && <FloatingSaida />}
        {demo && <StatePanel />}
      </div>
      </PresenceProvider>
      </MaybeScene>
    </SourceProvider>
  );
}

// /demo에서만 시연 장면 상태를 둔다(정식 화면에는 없음)
function MaybeScene({ demo, children }: { demo: boolean; children: React.ReactNode }) {
  return demo ? <DemoSceneProvider>{children}</DemoSceneProvider> : <>{children}</>;
}

// 오른쪽 위 프로필 메뉴: 설정·팀 관리·로그아웃. Esc·바깥 클릭·이동하면 닫힌다.
function ProfileMenu({ demo, base }: { demo: boolean; base: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const [name, setName] = useState<string | null>(demo ? DEMO_ME.name : null);
  const [signedIn, setSignedIn] = useState(demo);
  const [open, setOpen] = useState(false);
  const [sound, setSound] = useState(false);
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
    armSound();
    const sync = () => setSound(soundOn());
    sync();
    window.addEventListener("saida-sound", sync);
    return () => window.removeEventListener("saida-sound", sync);
  }, []);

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
          <li><button type="button" aria-pressed={sound} onClick={() => setSoundOn(!sound)}>효과음 {sound ? "끄기" : "켜기"}</button></li>
          <li>{demo ? <Link href="/">처음으로</Link> : <button type="button" onClick={logout}>로그아웃</button>}</li>
        </ul>
      )}
    </div>
  );
}
