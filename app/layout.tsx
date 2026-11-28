import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { DemoStateProvider } from "@/lib/demo-state";
import "./globals.css";

// Pretendard (OFL-1.1). 산돌 고고라운드는 웹 사용 라이선스가 있을 때 --font-sans만 바꾸면 된다.
const pretendard = localFont({
  src: "../node_modules/pretendard/dist/web/variable/woff2/PretendardVariable.woff2",
  weight: "45 920",
  display: "swap",
  variable: "--font-pretendard",
});

export const metadata: Metadata = {
  // 공유 미리보기(app/opengraph-image.png)의 절대 주소 기준. 배포 후 APP_BASE_URL을 배포 주소로 설정.
  metadataBase: new URL(process.env.APP_BASE_URL || "http://localhost:3000"),
  title: "사이:다(SAI:DA)",
  description: "흩어진 대화는 잇고, 못다 한 말은 전하다 — 대학생 팀플 소통 도우미",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#104d39",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ko" className={pretendard.variable}>
      <body>
        <a href="#main" className="skip-link">본문으로 건너뛰기</a>
        <div className="demo-banner" role="note">
          <strong>예시 데이터</strong>
          <span>실제 사람·대화가 아닌 가상 데이터로 보여 주는 화면이에요. 아직 서버와 연결되지 않았어요.</span>
        </div>
        <DemoStateProvider>{children}</DemoStateProvider>
      </body>
    </html>
  );
}
