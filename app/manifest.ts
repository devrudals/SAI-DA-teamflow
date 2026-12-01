import type { MetadataRoute } from "next";

// 홈 화면에 추가하면 앱처럼 열리게(설계 §2.3 standalone). 시작 화면은 사이다 화면(/home, 로그인 안 했으면 로그인 안내).
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "사이:다(SAI:DA)",
    short_name: "사이:다",
    description: "흩어진 대화는 잇고, 못다 한 말은 전하다 — 대학생 팀플 소통 도우미",
    lang: "ko",
    start_url: "/home",
    scope: "/",
    display: "standalone",
    background_color: "#fcfff9",
    theme_color: "#104d39",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
