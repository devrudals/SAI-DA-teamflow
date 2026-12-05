import Image from "next/image";
import Link from "next/link";
import { Saida } from "@/components/Saida";
import { KakaoLoginButton } from "@/components/KakaoLoginButton";

// 화면 1. 로그인
export default function LoginPage() {
  return (
    <main className="login login-retro" id="main">
      <section className="login-showcase" aria-label="사이:다 소개">
        <header className="login-brand-header">
          <Image src="/brand/dark.png" width={1405} height={609} alt="사이:다" className="login-showcase-logo" priority />
        </header>

        <div className="login-brand-content">
          <div className="login-promise">
            <h1 className="login-hero-slogan">흩어진 대화는 잇고,<br />못다 한 말은 전하다</h1>
            <p className="login-hero-desc">
              직접 말하기 어려운 이야기는 AI &lsquo;사이다&rsquo;가 다듬어 대신 전하고, 단톡방에 흩어진 대화는
              업무·결정 사항으로 정리해 리마인드해 드려요.
            </p>
          </div>

          <div className="login-stage">
            <Saida mood="hello" size={190} />
            <div className="login-dialogue">
              <p>안녕하세요, 사이다예요!</p>
            </div>
            <div className="login-pixel-ground" aria-hidden="true">
              <span className="login-pixel-spark login-pixel-spark-one" />
              <span className="login-pixel-spark login-pixel-spark-two" />
            </div>
          </div>

          <ul className="login-keyword-tags" aria-label="사이:다와 함께하는 활동">
            <li><span aria-hidden="true" />프로젝트</li>
            <li><span aria-hidden="true" />업무관리</li>
            <li><span aria-hidden="true" />대화정리</li>
            <li><span aria-hidden="true" />마음전달</li>
          </ul>
        </div>
      </section>

      <section className="login-start-panel">
        <div className="login-card">

          <section className="intro login-support" aria-labelledby="intro-title">
            <div className="intro-body">
              <h2 id="intro-title" className="intro-title">사이:다는 이렇게 지켜요</h2>
              <p className="intro-name">사람들 &lsquo;사이&rsquo;의 소통을 돕고, 팀원 &lsquo;다&rsquo; 함께 협업해요.</p>
              <ul className="intro-points">
                <li>보내는 말은 모두 내가 승인한 뒤에만 전달돼요.</li>
                <li>마음의 편지 원문은 나만 볼 수 있고, 읽음 여부는 남기지 않아요.</li>
                <li>대화 분석은 팀원 모두가 동의했을 때만 해요.</li>
                <li>채팅량으로 기여도를 점수화하거나 순위를 매기지 않아요.</li>
              </ul>
            </div>
          </section>

          <KakaoLoginButton />

          <Link href="/tour" className="btn btn-secondary btn-block">
            사이:다 둘러보기
          </Link>
          <a href="/demo/home?scene=0" className="btn btn-ghost btn-block">
            예시 데이터로 시연 보기
          </a>
        </div>
      </section>

    </main>
  );
}
