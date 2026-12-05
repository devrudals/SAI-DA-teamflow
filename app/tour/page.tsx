import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { CARDS, FUTURE, PROBLEMS } from "@/lib/tour";

// /tour '둘러보기'(설계 §8.2): 로그인 전 첫 화면에서 들어온다. 문제 → 기능 카드(무엇을·왜·지킨 원칙) → /demo 장면 바로가기.
// 발표를 이 페이지 하나로 진행할 수 있게 만든다. 장면 바로가기는 새로 불러오기(<a>)라서 /demo가 매번 그 장면부터 시작한다.
export const metadata: Metadata = { title: "둘러보기 | 사이:다(SAI:DA)" };

export default function TourPage() {
  return (
    <main className="tour" id="main">
      <header className="tour-hero">
        <Image src="/brand/dark.png" width={1405} height={609} alt="사이:다" className="tour-brand-logo" priority />
        <h1 className="tour-title tour-display-heading">흩어진 대화는 잇고, 못다 한 말은 전하다</h1>
        <p className="tour-lead">대학생 팀플에서 직접 말하기 어려운 이야기는 AI &lsquo;사이다&rsquo;가 다듬어 대신 전하고, 단톡방에 흩어진 대화는 정리해 중요한 일을 놓치지 않게 도와요.</p>
        <div className="btn-row">
          <a className="btn btn-primary" href="/demo/home?scene=0">시연 처음부터 보기</a>
          <Link className="btn btn-ghost" href="/">로그인 화면으로</Link>
        </div>
        <p className="small muted">시연은 실제 사람·대화가 아닌 예시 데이터로, AI를 부르지 않고 저장해 둔 결과를 재생해요.</p>
      </header>

      <section className="tour-section" aria-labelledby="tour-problems">
        <h2 id="tour-problems" className="tour-h tour-display-heading">팀플에서 자주 생기는 문제</h2>
        <ol className="tour-problems">
          {PROBLEMS.map((p, i) => (
            <li key={p.title} className="tour-problem"><span className="tour-num num" aria-hidden="true">{i + 1}</span><div><h3>{p.title}</h3><p>{p.body}</p></div></li>
          ))}
        </ol>
      </section>

      <section className="tour-section" aria-labelledby="tour-features">
        <h2 id="tour-features" className="tour-h tour-display-heading">사이:다가 하는 일</h2>
        <ul className="tour-cards">
          {CARDS.map((c) => (
            <li key={c.title} className="tour-card">
              <h3 className="tour-card-title">{c.title}</h3>
              <dl className="tour-dl">
                <div><dt>무엇을</dt><dd>{c.what}</dd></div>
                <div><dt>왜</dt><dd>{c.why}</dd></div>
                <div><dt>지킨 원칙</dt><dd>{c.rule}</dd></div>
              </dl>
              <a className="btn btn-secondary btn-sm tour-go" href={c.href}>{c.scene} 보기<span className="sr-only"> ({c.title})</span></a>
            </li>
          ))}
        </ul>
      </section>

      <section className="tour-section" aria-labelledby="tour-future">
        <h2 id="tour-future" className="tour-h tour-display-heading">앞으로</h2>
        <ul className="tour-future">
          {FUTURE.map((f) => <li key={f.title}><span className="tour-pill">앞으로</span><div><h3>{f.title}</h3><p className="small">{f.body}</p></div></li>)}
        </ul>
      </section>

      <section className="tour-section" aria-labelledby="tour-files">
        <h2 id="tour-files" className="tour-h tour-display-heading">실제 화면에서 해 보기</h2>
        <p>로그인한 뒤 사이다에게 아래 가상 대화 파일을 순서대로 건네면, 주제 노선도·반영 대기 비교·승인·바뀐 결정·민감 정보 가리기·중복 거르기를 실제 정리로 볼 수 있어요(AI를 불러요).</p>
        <ul className="tour-future">
          <li><span className="tour-pill">1</span><div><h3><a className="link" href="/demo/saida-demo-chat-1.csv" download>saida-demo-chat-1.csv</a></h3><p className="small">카톡 Mac CSV, 11/17~11/30 대화 74줄</p></div></li>
          <li><span className="tour-pill">2</span><div><h3><a className="link" href="/demo/saida-demo-chat-2.csv" download>saida-demo-chat-2.csv</a></h3><p className="small">앞 파일과 7줄이 겹치는 12/1 회의(결정이 바뀜)</p></div></li>
          <li><span className="tour-pill">3</span><div><h3><a className="link" href="/demo/saida-demo-meeting.md" download>saida-demo-meeting.md</a></h3><p className="small">말한 사람 표시가 없는 회의록</p></div></li>
        </ul>
        <p className="small muted">모두 가상 인물·가상 대화예요. 어떤 줄이 어떤 기능을 보여 주는지는 <a className="link" href="/demo/GUIDE.md">안내</a>에 있어요.</p>
      </section>

      <footer className="tour-foot">
        <a className="btn btn-primary" href="/demo/home?scene=0">시연 처음부터 보기</a>
      </footer>
    </main>
  );
}
