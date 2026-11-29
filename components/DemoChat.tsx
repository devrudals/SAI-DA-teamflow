"use client";

// 예시 데이터(/demo)용 사이다 챗: 미리 준비된 답만 보여 준다. AI를 부르지 않고 아무것도 저장·발송하지 않는다.
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { MOCK_CHAT_INTRO, MOCK_CHAT_REPLY } from "@/lib/mock/data";
import type { ChatMessage } from "@/lib/mock/types";
import { Card } from "./ui";
import { Saida } from "./Saida";

const MAX_LEN = 1000;

export function DemoChat() {
  const [messages, setMessages] = useState<ChatMessage[]>(MOCK_CHAT_INTRO);
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState("");
  const [pending, setPending] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  function onFile(f: File | undefined) {
    setFileError("");
    if (!f) return setFile(null);
    if (!/\.(txt|md)$/i.test(f.name)) {
      setFile(null);
      setFileError("TXT 또는 MD 파일만 첨부할 수 있어요.");
      if (fileRef.current) fileRef.current.value = "";
      return;
    }
    setFile(f);
  }

  function send(e: React.FormEvent) {
    e.preventDefault();
    const body = text.trim();
    if ((!body && !file) || pending) return;
    const n = messages.length;
    setMessages((prev) => [...prev, { id: `C-u${n}`, role: "user", text: body || "(파일만 첨부)", attachment: file?.name }]);
    const attached = file;
    setText("");
    setFile(null);
    if (fileRef.current) fileRef.current.value = "";
    setPending(true);
    timer.current = setTimeout(() => {
      setMessages((prev) => [
        ...prev,
        attached
          ? { id: `C-s${n}`, role: "saida", text: `(예시 답변) '${attached.name}' 파일을 받았어요. 파일 내용은 아직 읽지 않았어요. 업로드 화면에서 예시 분석 결과를 확인해 보세요.` }
          : { ...MOCK_CHAT_REPLY, id: `C-s${n}` },
      ]);
      setPending(false);
    }, 600);
  }

  return (
    <Card
      title={
        <span className="chat-head">
          <Saida mood={pending ? "thinking" : "default"} size={44} />
          사이다 챗
        </span>
      }
      className="chat-card"
    >
      <ol className="chat-log" aria-live="polite">
        {messages.map((m) => (
          <li key={m.id} className={`chat-msg chat-${m.role}`}>
            <span className="sr-only">{m.role === "saida" ? "사이다:" : "나:"}</span>
            <p>{m.text}</p>
            {m.attachment && <p className="chat-attach">첨부: {m.attachment}</p>}
            {m.citations && (
              <p className="chat-cite">근거: {m.citations.join(", ")}</p>
            )}
          </li>
        ))}
        {pending && (
          <li className="chat-msg chat-saida chat-pending">
            <p>사이다가 답을 준비하고 있어요…</p>
          </li>
        )}
      </ol>
      {messages.some((m) => m.attachment) && (
        <p className="field-help">
          첨부 파일 분석은 <Link href="/demo/upload" className="link">업로드 화면</Link>에서 확인할 수 있어요.
        </p>
      )}
      <form className="chat-form" onSubmit={send}>
        <label className="sr-only" htmlFor="chat-input">사이다에게 보낼 메시지</label>
        <textarea
          id="chat-input"
          rows={2}
          maxLength={MAX_LEN}
          placeholder="예: 이번 주까지 내가 할 일 뭐야?"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) send(e);
          }}
        />
        <div className="chat-actions">
          <label className="btn btn-ghost btn-sm file-btn">
            파일 첨부
            <input ref={fileRef} type="file" accept=".txt,.md,text/plain,text/markdown" onChange={(e) => onFile(e.target.files?.[0])} />
          </label>
          {file && <span className="muted small">{file.name}</span>}
          <button type="submit" className="btn btn-primary btn-sm" disabled={pending || (!text.trim() && !file)}>
            보내기
          </button>
        </div>
        {fileError && <p className="field-error">{fileError}</p>}
        <p className="field-help">사이다는 확인하고 제안만 해요. 다른 팀원에게 직접 메시지를 보내지 않아요.</p>
      </form>
    </Card>
  );
}
