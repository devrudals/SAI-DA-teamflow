import { redirect } from "next/navigation";

// /demo → 예시 데이터의 내 화면
export default function DemoIndex() {
  redirect("/demo/home");
}
