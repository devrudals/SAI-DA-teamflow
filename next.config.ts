import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // 개발 서버 전용: 브라우저 화면 점검을 127.0.0.1에서 해 사용자의 localhost 로그인 쿠키를 건드리지 않기 위함(배포에는 영향 없음)
  allowedDevOrigins: ["127.0.0.1"],
  experimental: {
    // 개발 서버 전용: 디스크 캐시를 쓰면 `next build` 뒤 개발 서버에서 화면이 무한 새로고침됨(13단계에서 재현). 배포·빌드에는 영향 없음
    turbopackFileSystemCacheForDev: false,
  },
};

export default nextConfig;
