// npm run dev 전에 3000 포트가 비어 있는지 확인한다.
// 카카오 리다이렉트 URI가 http://localhost:3000/... 으로 등록돼 있어서, 다른 포트로 뜨거나
// localhost:3000을 다른 프로그램이 받으면 로그인이 실패한다.
// 127.0.0.1만 쓰는 프로그램이 있어도 :: 에는 바인딩이 되므로 주소별로 따로 확인한다.
import { createServer } from "node:net";

const PORT = 3000;
const HOSTS = ["127.0.0.1", "::1", "0.0.0.0", "::"];

function tryListen(host) {
  return new Promise((resolve) => {
    const srv = createServer();
    srv.once("error", (e) => resolve(e.code === "EADDRINUSE" ? "in-use" : "skip")); // EADDRNOTAVAIL 등은 그 주소가 없는 것
    srv.listen({ port: PORT, host, exclusive: true }, () => srv.close(() => resolve("free")));
  });
}

for (const host of HOSTS) {
  if ((await tryListen(host)) === "in-use") {
    console.error(`\n${PORT} 포트(${host})를 이미 다른 프로그램이 쓰고 있어요.`);
    console.error(`카카오 리다이렉트 URI가 localhost:${PORT}으로 등록돼 있어 다른 포트로는 띄우지 않아요.`);
    console.error(`확인: lsof -nP -iTCP:${PORT} -sTCP:LISTEN  → 그 프로그램을 끈 뒤 다시 npm run dev\n`);
    process.exit(1);
  }
}
