# 저장해 둔 AI 예시 응답 (실제 AI 응답 아님, 테스트용으로 직접 쓴 것)

- `extraction-a-b.json`: `kakao-mac-a.csv` + `kakao-mac-b.csv`를 분석했을 때 나올 법한 응답. 일부러 잘못된 항목을 섞었다
  (없는 근거 m99, 다른 묶음 근거, 대화에 없는 마감 "12월 10일", 대화에 없는 담당자 "홍길동", 없는 기존 업무 t9).
- `extraction-followup.json`: 기존 업무가 있을 때의 응답(같은 제목 → 변경 제안, 바뀐 것 없음 → 버림, taskRef 변경).

단위 테스트(`npm run test:analysis`)는 이 파일만 쓰고 실제 AI를 부르지 않는다.
- `soften-samples.json`: 편지 예시 문장 6개(lib/letters/samples.ts)를 순화했을 때 나올 법한 응답(직접 쓴 것, 실제 AI 응답 아님).
- `soften-bad.json`: 서버 점검이 잡아야 하는 나쁜 응답(마감 '내일'이 빠짐, 익명인데 이름이 들어감).
