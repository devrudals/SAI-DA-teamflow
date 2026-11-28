"use client";

import { useState } from "react";

// 카카오 로그인은 6단계에서 연결한다. 지금은 눌러도 이동하지 않는다.
export function KakaoLoginButton() {
  const [notice, setNotice] = useState(false);

  return (
    <>
      <button type="button" className="btn btn-kakao btn-block" onClick={() => setNotice(true)}>
        <svg viewBox="0 0 24 24" aria-hidden="true" width="18" height="18">
          <path fill="currentColor" d="M12 3C6.5 3 2 6.6 2 11c0 2.8 1.9 5.3 4.7 6.7l-1 3.6c-.1.3.3.6.6.4l4.2-2.8c.5.1 1 .1 1.5.1 5.5 0 10-3.6 10-8S17.5 3 12 3z" />
        </svg>
        카카오로 시작하기
      </button>
      <p className="login-hint" aria-live="polite">
        {notice ? "아직 카카오 로그인이 연결되지 않았어요. 아래 '예시 데이터로 둘러보기'를 눌러 주세요." : " "}
      </p>
    </>
  );
}
