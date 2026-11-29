import { notFound } from "next/navigation";

// /dev 아래 화면은 개발용(next dev)에서만 연다. 배포(production)에서는 404.
export default function DevLayout({ children }: { children: React.ReactNode }) {
  if (process.env.NODE_ENV !== "development") notFound();
  return <>{children}</>;
}
