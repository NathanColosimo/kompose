/**
 * A server that exists only while it is used. The system's service manager
 * owns the listening socket and starts this on the first connection: launchd
 * hands the socket over as descriptor 0, systemd as descriptor 3. It leaves
 * after IDLE_MS without a request, and the next connection starts it again.
 */
import http from "node:http";

const idle = Number(process.env.IDLE_MS ?? 1500);
let last = Date.now();

http
  .createServer((_, response) => {
    last = Date.now();
    response.end(`${process.pid}`);
  })
  .listen({ fd: Number(process.env.LISTEN_FD ?? 0) });

setInterval(() => {
  if (Date.now() - last > idle) {
    process.exit(0);
  }
}, 100);
