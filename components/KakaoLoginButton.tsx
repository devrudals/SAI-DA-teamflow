"use client";

import { useEffect, useState } from "react";

const LOGIN_ERRORS: Record<string, string> = {
  cancelled: "카카오 로그인을 취소했어요. 다시 시도할 수 있어요.",
  state: "로그인 요청이 만료됐어요. 다시 시도해 주세요.",
  failed: "카카오 로그인에 실패했어요. 잠시 후 다시 시도해 주세요.",
};

// 카카오 로그인 시작(서버의 /api/auth/kakao/login이 카카오 인가 페이지로 보낸다)
export function KakaoLoginButton() {
  const [error, setError] = useState("");

  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get("login");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 주소의 로그인 결과는 마운트 후에만 읽을 수 있음
    if (code) setError(LOGIN_ERRORS[code] ?? LOGIN_ERRORS.failed);
  }, []);

  return (
    <>
      <a className="btn btn-kakao btn-block" href="/api/auth/kakao/login?next=/home">
        <svg viewBox="0 0 24 24" aria-hidden="true" width="18" height="18">
          <path fill="currentColor" d="M12 3C6.5 3 2 6.6 2 11c0 2.8 1.9 5.3 4.7 6.7l-1 3.6c-.1.3.3.6.6.4l4.2-2.8c.5.1 1 .1 1.5.1 5.5 0 10-3.6 10-8S17.5 3 12 3z" />
        </svg>
        카카오로 시작하기
      </a>
      <p className="login-hint" role={error ? "alert" : undefined}>{error || " "}</p>
    </>
  );
}
