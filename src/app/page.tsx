import Link from "next/link";

export default function HomePage() {
  return (
    <section>
      <h1>목표 플래너</h1>
      <p>1년 목표 &gt; 주간 계획 &gt; 일일 할 일을 연결해 진행률을 확인하세요.</p>
      <p>
        <Link href="/goals">연간 목표 보기</Link> · <Link href="/today">오늘 할 일 보기</Link>
      </p>
    </section>
  );
}
