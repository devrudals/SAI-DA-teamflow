-- 사이:다(SAI:DA) DB 스키마 (5단계)
-- 원칙: 여러 번 실행해도 안전(IF NOT EXISTS), 기존 테이블·데이터를 지우는 문장(DROP·TRUNCATE·DELETE)은 쓰지 않는다.
-- 각 문장은 세미콜론+줄바꿈으로 끝낸다(scripts/init-db.ts가 문장 단위로 나눠 한 트랜잭션으로 실행).
-- ID는 UUID(gen_random_uuid, PostgreSQL 13+ 기본 제공).
-- 읽음 기록(읽은 시각·읽음 여부) 컬럼은 어떤 테이블에도 만들지 않는다. 편지 읽음 기록은 앞으로도 만들지 않는다.
-- 예외 1건(리디자인 v2, 2026-12-01 사용자 허락): 바뀐 결정에 사용자가 직접 누른 [확인했어요]만 decision_acks(결정 id, 사용자 id, 시각)에 저장한다.
--   API는 팀에 "N명 중 M명 확인" 개수만 돌려주고, 누가 눌렀는지는 본인 것만 돌려준다. 탈퇴하면 함께 지운다(ON DELETE CASCADE).

-- 사용자 (카카오 로그인)
CREATE TABLE IF NOT EXISTS users (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kakao_id    bigint NOT NULL UNIQUE,
  nickname    text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- 카카오 토큰: 액세스·리프레시 토큰은 TOKEN_ENCRYPTION_KEY로 암호화한 문자열만 저장
CREATE TABLE IF NOT EXISTS kakao_tokens (
  user_id             uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  access_token_enc    text NOT NULL,
  refresh_token_enc   text NOT NULL,
  access_expires_at   timestamptz NOT NULL,
  refresh_expires_at  timestamptz,
  scopes              text[] NOT NULL DEFAULT '{}',          -- 동의한 scope (talk_message 포함 여부로 메시지 동의 판단)
  notify_enabled      boolean NOT NULL DEFAULT false,         -- 「나에게 보내기」 알림 켜짐. 동의 전에는 꺼짐
  quiet_from_hour     smallint CHECK (quiet_from_hour BETWEEN 0 AND 23),  -- 알림 금지 시간(시작, 시)
  quiet_to_hour       smallint CHECK (quiet_to_hour BETWEEN 0 AND 23),    -- 알림 금지 시간(끝, 시)
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CHECK ((quiet_from_hour IS NULL) = (quiet_to_hour IS NULL))
);

-- 팀
CREATE TABLE IF NOT EXISTS teams (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name         text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 40),
  start_date   date,
  end_date     date,
  invite_code  text UNIQUE,                                   -- 초대 링크용(없으면 초대 꺼짐)
  created_by   uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  CHECK (start_date IS NULL OR end_date IS NULL OR start_date <= end_date)
);

-- 팀 구성원: 팀장은 여러 명 가능(role='leader'). 대화 분석 동의 시각이 null이면 미동의
CREATE TABLE IF NOT EXISTS team_members (
  team_id       uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role          text NOT NULL DEFAULT 'member' CHECK (role IN ('leader', 'member')),
  consented_at  timestamptz,
  aliases       text[] NOT NULL DEFAULT '{}',                 -- 대화 속 이름 별칭(사람이 연결한 것만)
  joined_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (team_id, user_id)
);
CREATE INDEX IF NOT EXISTS team_members_user_idx ON team_members (user_id);

-- 업로드: 원본 파일은 저장하지 않고 집계만
CREATE TABLE IF NOT EXISTS uploads (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id         uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  uploaded_by     uuid REFERENCES users(id) ON DELETE SET NULL,
  format          text NOT NULL,                              -- 7단계 파서가 판별한 형식
  total_lines     integer NOT NULL DEFAULT 0 CHECK (total_lines >= 0),
  new_messages    integer NOT NULL DEFAULT 0 CHECK (new_messages >= 0),
  duplicates      integer NOT NULL DEFAULT 0 CHECK (duplicates >= 0),
  parse_failures  integer NOT NULL DEFAULT 0 CHECK (parse_failures >= 0),
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS uploads_team_idx ON uploads (team_id, created_at DESC);

-- 대화 메시지: 팀별 dedupe_key로 중복 제거
CREATE TABLE IF NOT EXISTS chat_messages (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id         uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  upload_id       uuid REFERENCES uploads(id) ON DELETE SET NULL,  -- 이 메시지를 처음 가져온 업로드
  sent_at         timestamptz NOT NULL,
  sender_name     text NOT NULL,                              -- 대화 속 이름 그대로
  member_user_id  uuid REFERENCES users(id) ON DELETE SET NULL,   -- 사람이 연결한 팀원(미연결이면 null)
  content         text NOT NULL,
  is_system       boolean NOT NULL DEFAULT false,
  dedupe_key      text NOT NULL,
  UNIQUE (team_id, dedupe_key)
);
CREATE INDEX IF NOT EXISTS chat_messages_team_time_idx ON chat_messages (team_id, sent_at);

-- AI 추출 후보: 근거 메시지가 하나 이상 있어야 함. 사람이 승인·거절
CREATE TABLE IF NOT EXISTS extractions (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id               uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  upload_id             uuid REFERENCES uploads(id) ON DELETE SET NULL,
  kind                  text NOT NULL CHECK (kind IN ('topic', 'issue', 'decision', 'undecided', 'task', 'change')),
  content               jsonb NOT NULL,
  evidence_message_ids  uuid[] NOT NULL CHECK (cardinality(evidence_message_ids) >= 1),
  status                text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  decided_by            uuid REFERENCES users(id) ON DELETE SET NULL,
  decided_at            timestamptz,
  created_at            timestamptz NOT NULL DEFAULT now(),
  CHECK (status = 'pending' OR decided_at IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS extractions_team_status_idx ON extractions (team_id, status);

-- 업무(승인된 것만). 담당자·마감이 null이면 "확인 필요"/"정보 없음"
CREATE TABLE IF NOT EXISTS tasks (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id               uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  title                 text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 100),
  assignee_user_id      uuid REFERENCES users(id) ON DELETE SET NULL,
  due                   date,
  due_computed          boolean NOT NULL DEFAULT false,       -- "다음 주까지" 같은 상대 날짜를 계산한 값
  status                text NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'in_progress', 'done', 'needs_check')),
  evidence_message_ids  uuid[] NOT NULL DEFAULT '{}',
  source_extraction_id  uuid REFERENCES extractions(id) ON DELETE SET NULL,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tasks_team_idx ON tasks (team_id, due);
CREATE INDEX IF NOT EXISTS tasks_assignee_idx ON tasks (assignee_user_id);

-- 결정·미결정 사항
CREATE TABLE IF NOT EXISTS decisions (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id               uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  content               text NOT NULL,
  kind                  text NOT NULL CHECK (kind IN ('decided', 'undecided')),
  evidence_message_ids  uuid[] NOT NULL DEFAULT '{}',
  source_extraction_id  uuid REFERENCES extractions(id) ON DELETE SET NULL,
  created_at            timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS decisions_team_idx ON decisions (team_id, created_at DESC);

-- 기존 업무 변경 제안
CREATE TABLE IF NOT EXISTS proposals (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id               uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  task_id               uuid NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  before                jsonb NOT NULL,
  after                 jsonb NOT NULL,
  reason                text,
  evidence_message_ids  uuid[] NOT NULL DEFAULT '{}',
  status                text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  decided_by            uuid REFERENCES users(id) ON DELETE SET NULL,
  decided_at            timestamptz,
  created_at            timestamptz NOT NULL DEFAULT now(),
  CHECK (status = 'pending' OR decided_at IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS proposals_team_status_idx ON proposals (team_id, status);

-- 마음의 편지: 원문은 암호화해 저장(보낸 사람만 볼 수 있음). 받는 사람이 null이면 팀 전체.
-- 읽음 여부 컬럼은 만들지 않는다. 보낸 사람이 탈퇴하면 원문이 남지 않도록 편지도 함께 지운다.
CREATE TABLE IF NOT EXISTS letters (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id            uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  sender_user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recipient_user_id  uuid REFERENCES users(id) ON DELETE CASCADE,
  original_enc       text NOT NULL,
  softened           text,
  changes            jsonb NOT NULL DEFAULT '[]',
  anonymous          boolean NOT NULL DEFAULT true,
  status             text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sent', 'held')),
  risk_flag          boolean NOT NULL DEFAULT false,
  risk_reason        text,
  sent_at            timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'sent' OR (softened IS NOT NULL AND sent_at IS NOT NULL)),
  CHECK (recipient_user_id IS NULL OR recipient_user_id <> sender_user_id)
);
CREATE INDEX IF NOT EXISTS letters_recipient_idx ON letters (recipient_user_id, sent_at DESC);
CREATE INDEX IF NOT EXISTS letters_sender_idx ON letters (sender_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS letters_team_idx ON letters (team_id, sent_at DESC);

-- 팀 전체 공지·마감 리마인드·전체 의견 요청(팀 구성원 모두 봄)
CREATE TABLE IF NOT EXISTS notices (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id          uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  kind             text NOT NULL CHECK (kind IN ('notice', 'deadline', 'opinion_request')),
  title            text NOT NULL,
  body             text NOT NULL DEFAULT '',
  created_by       uuid REFERENCES users(id) ON DELETE SET NULL,   -- null이면 사이다(자동)
  related_task_id  uuid REFERENCES tasks(id) ON DELETE SET NULL,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS notices_team_idx ON notices (team_id, created_at DESC);

-- 개인 참여 요청·리마인드: 받는 팀원 1명만 조회(앱 쿼리는 항상 recipient_user_id = 로그인 사용자로 거른다)
CREATE TABLE IF NOT EXISTS nudges (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id            uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  recipient_user_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind               text NOT NULL CHECK (kind IN ('opinion_request', 'deadline_reminder', 'self_reminder')),
  topic              text NOT NULL,
  body               text NOT NULL DEFAULT '',
  link_path          text CHECK (link_path IS NULL OR link_path LIKE '/%'),
  related_task_id    uuid REFERENCES tasks(id) ON DELETE SET NULL,
  scheduled_for      timestamptz,                             -- 나에게 예약한 리마인드
  created_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS nudges_recipient_idx ON nudges (recipient_user_id, created_at DESC);

-- 알림 발송 기록: 중복 발송·하루 상한 확인용
CREATE TABLE IF NOT EXISTS notification_log (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel     text NOT NULL CHECK (channel IN ('kakao_memo', 'web')),
  kind        text NOT NULL,
  target_id   uuid,
  sent_at     timestamptz NOT NULL DEFAULT now(),
  result      text NOT NULL CHECK (result IN ('sent', 'skipped', 'failed')),
  error_code  text
);
CREATE INDEX IF NOT EXISTS notification_log_user_time_idx ON notification_log (user_id, sent_at DESC);
-- 같은 대상·같은 종류 알림은 한 번만 '보냄'으로 남는다
CREATE UNIQUE INDEX IF NOT EXISTS notification_log_once_idx ON notification_log (user_id, channel, kind, target_id) WHERE result = 'sent' AND target_id IS NOT NULL;

-- 에이전트 실행 기록(질문 원문이 아닌 요약만)
CREATE TABLE IF NOT EXISTS agent_traces (
  id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id           uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  team_id           uuid REFERENCES teams(id) ON DELETE CASCADE,
  question_summary  text NOT NULL,
  tools_used        text[] NOT NULL DEFAULT '{}',
  duration_ms       integer CHECK (duration_ms >= 0),
  error             text,
  created_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS agent_traces_user_idx ON agent_traces (user_id, created_at DESC);

-- 8단계: 분석한 메시지 표시(새 메시지만 분석하기 위함). 기존 데이터는 그대로 두고 컬럼만 더한다.
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS analyzed_at timestamptz;
CREATE INDEX IF NOT EXISTS chat_messages_unanalyzed_idx ON chat_messages (team_id, sent_at) WHERE analyzed_at IS NULL;

-- 9단계: 순화 결과 보조 정보(유지한 요청, 서버가 점검한 경고). 읽음 여부 컬럼은 여전히 만들지 않는다.
ALTER TABLE letters ADD COLUMN IF NOT EXISTS kept_requests jsonb NOT NULL DEFAULT '[]';
ALTER TABLE letters ADD COLUMN IF NOT EXISTS check_warnings jsonb NOT NULL DEFAULT '[]';

-- 10단계: 리마인드·참여 요청
-- 참여 요청 받기(설정에서 끌 수 있음)
ALTER TABLE users ADD COLUMN IF NOT EXISTS participation_requests_enabled boolean NOT NULL DEFAULT true;
-- 알림 금지 시간 사용 여부. quiet_from_hour/quiet_to_hour가 비어 있으면 기본값 23시~9시를 쓴다
ALTER TABLE kakao_tokens ADD COLUMN IF NOT EXISTS quiet_hours_enabled boolean NOT NULL DEFAULT true;
-- 같은 공지·요청이 두 번 만들어지지 않게 하는 키(Cron이 겹쳐 실행되거나 다시 실행돼도 안전)
ALTER TABLE notices ADD COLUMN IF NOT EXISTS notice_key text;
CREATE UNIQUE INDEX IF NOT EXISTS notices_team_key_idx ON notices (team_id, notice_key) WHERE notice_key IS NOT NULL;
ALTER TABLE nudges ADD COLUMN IF NOT EXISTS nudge_key text;
-- 참여 요청은 사람당 하루 1회: nudge_key = 'opinion_request:<날짜>'
CREATE UNIQUE INDEX IF NOT EXISTS nudges_recipient_key_idx ON nudges (recipient_user_id, nudge_key) WHERE nudge_key IS NOT NULL;

-- 12단계(선택): 기록 의미 검색. 대화 묶음 1개 = 검색 문서 1개. 차원 4096 = nvidia/nemotron-3.5-embed-8b:free(첫 호출로 확인).
-- pgvector 색인(HNSW 등)은 2000차원까지라 색인 없이 정확 검색(Exact Search)만 쓴다(소규모). 모델을 바꾸면 차원도 바뀌니 새 컬럼이 필요하다.
CREATE EXTENSION IF NOT EXISTS vector;
CREATE TABLE IF NOT EXISTS segment_docs (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id          uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  message_ids      uuid[] NOT NULL CHECK (cardinality(message_ids) >= 1),
  first_at         timestamptz NOT NULL,
  last_at          timestamptz NOT NULL,
  summary          text NOT NULL,
  embedding_text   text NOT NULL,
  embedding        vector(4096),
  embedding_model  text,
  embedding_hash   text NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (team_id, embedding_hash)
);
CREATE INDEX IF NOT EXISTS segment_docs_team_idx ON segment_docs (team_id);

-- 13+ 개선(데이터 삭제): 탈퇴한 사람이 보낸 편지 중 이미 전달된 것은 받은 사람 편지함에 순화본만 남긴다.
-- 탈퇴 때 앱이 그 편지의 sender_user_id와 original_enc를 먼저 비우고 계정을 지운다(그래서 두 열이 비어 있을 수 있음).
-- 아직 보내지 않은 편지(초안·보류)는 계정과 함께 지워진다(ON DELETE CASCADE 그대로).
ALTER TABLE letters ALTER COLUMN sender_user_id DROP NOT NULL;
ALTER TABLE letters ALTER COLUMN original_enc DROP NOT NULL;

-- 리디자인 v2 P2(브리핑): 팀원별 마지막 방문 시각. 본인 브리핑("지난번 이후 바뀐 것 N개")과 바뀐 곳 강조에만 쓰고,
-- 다른 사람에게는 어떤 화면·API로도 보여 주지 않는다(접속 기록으로 쓰지 않음).
ALTER TABLE team_members ADD COLUMN IF NOT EXISTS last_seen_at timestamptz;

-- ── 리디자인 v2 P3: 파일 건네기 → 분석 → 자동 반영(설계 §5, PROGRESS.md 체크포인트 4) ──
-- 원칙 변경: 대화에 근거가 있는 정리는 'AI 정리' 표시와 근거를 달아 자동 반영하고 언제든 고치거나 되돌릴 수 있다.
-- 되돌리기는 행을 지우지 않고 reverted_at을 찍어 숨긴다(되돌리기를 다시 되돌릴 수 있게).

-- 업로드: 파일 중복(file_hash = 정규화한 파일 전체의 HMAC), 실제 처리 단계, 가린 정보 수, 파일 단위 되돌리기
ALTER TABLE uploads ADD COLUMN IF NOT EXISTS file_hash text;
ALTER TABLE uploads ADD COLUMN IF NOT EXISTS stage text NOT NULL DEFAULT 'saved' CHECK (stage IN ('saved', 'grouping', 'organizing', 'done', 'partial', 'failed'));
ALTER TABLE uploads ADD COLUMN IF NOT EXISTS masked_count integer NOT NULL DEFAULT 0 CHECK (masked_count >= 0);
ALTER TABLE uploads ADD COLUMN IF NOT EXISTS reverted_at timestamptz;
ALTER TABLE uploads ADD COLUMN IF NOT EXISTS reverted_by uuid REFERENCES users(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS uploads_team_hash_idx ON uploads (team_id, file_hash);

-- 분석 묶음: 검증을 통과한 묶음만 반영하고, 실패한 묶음은 이유와 함께 남겨 [다시 시도]
CREATE TABLE IF NOT EXISTS upload_batches (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  upload_id     uuid NOT NULL REFERENCES uploads(id) ON DELETE CASCADE,
  team_id       uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  seq           integer NOT NULL CHECK (seq >= 1),
  status        text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'running', 'ok', 'failed')),
  message_ids   uuid[] NOT NULL CHECK (cardinality(message_ids) >= 1),
  attempts      integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  error_code    text,
  error_reason  text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  finished_at   timestamptz,
  UNIQUE (upload_id, seq)
);

-- 메시지 본문은 민감 정보를 가린 글로 저장한다(원문은 저장하지 않음). dedupe_key는 원문의 HMAC.
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS masked_count smallint NOT NULL DEFAULT 0 CHECK (masked_count >= 0);

-- 주제(노선도의 한 줄)
CREATE TABLE IF NOT EXISTS topics (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id      uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  title        text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 80),
  origin       text NOT NULL DEFAULT 'ai' CHECK (origin IN ('ai', 'human')),
  upload_id    uuid REFERENCES uploads(id) ON DELETE SET NULL,
  created_by   uuid REFERENCES users(id) ON DELETE SET NULL,
  edited_by    uuid REFERENCES users(id) ON DELETE SET NULL,
  edited_at    timestamptz,
  merged_into  uuid REFERENCES topics(id) ON DELETE SET NULL,
  reverted_at  timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS topics_team_idx ON topics (team_id, created_at);

-- 논의 흐름(●). 주제가 없으면 '주제 없이 정리된 항목'
CREATE TABLE IF NOT EXISTS topic_notes (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id               uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  topic_id              uuid REFERENCES topics(id) ON DELETE CASCADE,
  content               text NOT NULL CHECK (char_length(content) BETWEEN 1 AND 300),
  evidence_message_ids  uuid[] NOT NULL DEFAULT '{}',
  origin                text NOT NULL DEFAULT 'ai' CHECK (origin IN ('ai', 'human')),
  upload_id             uuid REFERENCES uploads(id) ON DELETE SET NULL,
  edited_by             uuid REFERENCES users(id) ON DELETE SET NULL,
  edited_at             timestamptz,
  reverted_at           timestamptz,
  created_at            timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS topic_notes_team_idx ON topic_notes (team_id, topic_id);

-- 업무: 주제, 만든 쪽, 정한 사람(대화·질문 답·본인), 고친 사람, 완료 근거, 되돌림
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS topic_id uuid REFERENCES topics(id) ON DELETE SET NULL;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS upload_id uuid REFERENCES uploads(id) ON DELETE SET NULL;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS origin text NOT NULL DEFAULT 'human' CHECK (origin IN ('ai', 'human'));
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS assigned_by uuid REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS assigned_via text CHECK (assigned_via IN ('chat', 'answer', 'self'));
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS edited_by uuid REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS edited_at timestamptz;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS done_evidence_message_ids uuid[] NOT NULL DEFAULT '{}';
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS reverted_at timestamptz;

-- 결정·쟁점: 주제, 만든 쪽, 고친 사람, 바뀐 결정(supersedes_id), 되돌림
ALTER TABLE decisions ADD COLUMN IF NOT EXISTS topic_id uuid REFERENCES topics(id) ON DELETE SET NULL;
ALTER TABLE decisions ADD COLUMN IF NOT EXISTS upload_id uuid REFERENCES uploads(id) ON DELETE SET NULL;
ALTER TABLE decisions ADD COLUMN IF NOT EXISTS origin text NOT NULL DEFAULT 'human' CHECK (origin IN ('ai', 'human'));
ALTER TABLE decisions ADD COLUMN IF NOT EXISTS edited_by uuid REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE decisions ADD COLUMN IF NOT EXISTS edited_at timestamptz;
ALTER TABLE decisions ADD COLUMN IF NOT EXISTS supersedes_id uuid REFERENCES decisions(id) ON DELETE SET NULL;
ALTER TABLE decisions ADD COLUMN IF NOT EXISTS reverted_at timestamptz;

-- 확인 필요: 담당·마감이 없거나 서로 다르거나, 완료가 애매한 것. 업로드 1건당 5개까지 대화에서 묻는다
CREATE TABLE IF NOT EXISTS clarifications (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id      uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  upload_id    uuid REFERENCES uploads(id) ON DELETE SET NULL,
  task_id      uuid NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  field        text NOT NULL CHECK (field IN ('assignee', 'due', 'done')),
  reason       text NOT NULL CHECK (reason IN ('missing', 'conflict', 'unknown_name', 'vague_done')),
  options      jsonb NOT NULL DEFAULT '[]',
  ask_in_chat  boolean NOT NULL DEFAULT false,
  status       text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'answered', 'dismissed')),
  answer       jsonb,
  answered_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  answered_at  timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  CHECK (status = 'open' OR answered_at IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS clarifications_team_idx ON clarifications (team_id, status);

-- 모든 변경 기록(되돌리기의 근거). actor_user_id가 비면 AI(자동 반영)
CREATE TABLE IF NOT EXISTS change_log (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  team_id        uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  entity         text NOT NULL CHECK (entity IN ('topic', 'topic_note', 'task', 'decision', 'upload', 'clarification')),
  entity_id      uuid NOT NULL,
  action         text NOT NULL CHECK (action IN ('create', 'update', 'revert', 'revert_upload', 'answer', 'merge', 'move')),
  before         jsonb,
  after          jsonb,
  actor_user_id  uuid REFERENCES users(id) ON DELETE SET NULL,
  upload_id      uuid REFERENCES uploads(id) ON DELETE SET NULL,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS change_log_entity_idx ON change_log (entity, entity_id, id DESC);
CREATE INDEX IF NOT EXISTS change_log_team_idx ON change_log (team_id, created_at DESC);
CREATE INDEX IF NOT EXISTS change_log_upload_idx ON change_log (upload_id);

-- 개인 요청 종류 넓히기(CLAUDE.md 안전장치 예외 2: 이 제약 교체 1건만, 한 트랜잭션 안에서. 데이터는 지워지지 않음)
--   assignment = 다른 사람이 내 담당·마감을 정함, decision_changed = 결정이 바뀜(P4), status_check = 내 업무 상태 확인 요청
ALTER TABLE nudges DROP CONSTRAINT IF EXISTS nudges_kind_check;
ALTER TABLE nudges ADD CONSTRAINT nudges_kind_check CHECK (kind IN ('opinion_request', 'deadline_reminder', 'self_reminder', 'assignment', 'decision_changed', 'status_check'));

-- 예전 승인 흐름으로 들어온 업무·결정(추출 후보에서 온 것)은 AI가 정리한 것으로 표시한다(사람이 고친 것은 그대로)
UPDATE tasks SET origin = 'ai' WHERE source_extraction_id IS NOT NULL AND origin = 'human' AND edited_by IS NULL;
UPDATE decisions SET origin = 'ai' WHERE source_extraction_id IS NOT NULL AND origin = 'human' AND edited_by IS NULL;

-- ── 리디자인 v2 P4: 바뀐 결정 [확인했어요](설계 §6.7, 머리말의 읽음 기록 예외 1) ──
-- 사용자가 직접 누른 확인만 저장한다(결정 id, 사용자 id, 팀 id, 시각). 팀에는 "N명 중 M명"만, 누가 눌렀는지는 본인 것만 돌려준다.
-- 팀에서 나가거나 탈퇴하면(team_members 행이 지워지면) 함께 지워진다. 결정이 지워져도 함께 지워진다. '확인은 동의가 아님'.
CREATE TABLE IF NOT EXISTS decision_acks (
  decision_id  uuid NOT NULL REFERENCES decisions(id) ON DELETE CASCADE,
  team_id      uuid NOT NULL,
  user_id      uuid NOT NULL,
  acked_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (decision_id, user_id),
  FOREIGN KEY (team_id, user_id) REFERENCES team_members(team_id, user_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS decision_acks_team_idx ON decision_acks (team_id, decision_id);

-- ── 실제 데이터 정리 개선(A54~): 담당자로 나온 대화 속 이름(아직 팀원과 연결 안 됨). 사람이 그 이름을 팀원에 연결하면 담당자가 채워진다.
-- 추측 연결은 하지 않는다(연결은 사람이 고른 aliases만). 연결되면 이 값은 기록으로만 남는다.
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS assignee_alias text CHECK (assignee_alias IS NULL OR char_length(assignee_alias) BETWEEN 1 AND 50);

-- 정리 실행 기록(A55): [주제 다시 묶기]·[이 대화 다시 정리하기]가 바꾼 것을 한 번에 되돌리려고 묶는다. 바뀐 기록은 change_log.run_id로 잇는다.
CREATE TABLE IF NOT EXISTS ai_runs (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id      uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  kind         text NOT NULL CHECK (kind IN ('regroup', 'reanalyze')),
  upload_id    uuid REFERENCES uploads(id) ON DELETE SET NULL,   -- 다시 정리: 다시 정리한 원래 업로드
  new_upload_id uuid REFERENCES uploads(id) ON DELETE SET NULL,  -- 다시 정리: 새로 만든 정리용 업로드
  summary      jsonb NOT NULL DEFAULT '{}',
  created_by   uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  reverted_at  timestamptz,
  reverted_by  uuid REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS ai_runs_team_idx ON ai_runs (team_id, created_at DESC);
ALTER TABLE change_log ADD COLUMN IF NOT EXISTS run_id uuid REFERENCES ai_runs(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS change_log_run_idx ON change_log (run_id);
-- 다시 정리용 업로드: 원래 업로드의 메시지를 다시 분석한다(파일은 다시 받지 않음)
ALTER TABLE uploads ADD COLUMN IF NOT EXISTS reanalysis_of uuid REFERENCES uploads(id) ON DELETE SET NULL;

-- ── B안 통합 P9-DB(2026-12-04): 업무 수행 조건·설명, 결과물 제출 ──
-- 수행 조건(requirements)·설명(description)은 사람이 적는 글. 비어 있으면 '정보 없음'으로 보여 준다.
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS requirements text CHECK (requirements IS NULL OR char_length(requirements) <= 2000);
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS description text CHECK (description IS NULL OR char_length(description) <= 2000);
-- 제출이 업무와 같은 팀인지 DB에서 막으려고 (id, team_id) 쌍을 유일 인덱스로 둔다(id가 이미 유일하므로 데이터에는 영향 없음)
CREATE UNIQUE INDEX IF NOT EXISTS tasks_id_team_uniq ON tasks (id, team_id);
-- 결과물 제출(링크만, 파일은 받지 않음). 다시 제출하면 행을 지우지 않고 쌓아 이력으로 쓴다(최신 = submitted_at이 가장 늦은 행).
-- submitted_at은 서버 시각(now()), late_minutes는 마감보다 늦은 분(정시·마감 없음이면 0, 서버가 계산).
-- 제출한 사람이 탈퇴하면 이력은 남기고 제출자만 비운다. 업무·팀이 지워지면 함께 지워진다.
CREATE TABLE IF NOT EXISTS task_submissions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id       uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  task_id       uuid NOT NULL,
  submitted_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  url           text NOT NULL CHECK (char_length(url) BETWEEN 1 AND 2048 AND url ~* '^https?://'),
  submitted_at  timestamptz NOT NULL DEFAULT now(),
  late_minutes  integer NOT NULL DEFAULT 0 CHECK (late_minutes >= 0),
  FOREIGN KEY (task_id, team_id) REFERENCES tasks(id, team_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS task_submissions_task_idx ON task_submissions (task_id, submitted_at DESC);
CREATE INDEX IF NOT EXISTS task_submissions_team_idx ON task_submissions (team_id, submitted_at DESC);
