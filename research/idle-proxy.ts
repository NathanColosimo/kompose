/**
 * The least a sandbox's front door can be: it listens, and sends each request
 * on to UPSTREAM. Measured idle under Node, Bun and `bun compile`, to see
 * what the runtime alone costs.
 */
import http from "node:http";
import type { AddressInfo } from "node:net";

const upstream = Number(process.env.UPSTREAM);

const server = http.createServer((request, response) => {
  const out = http.request(
    {
      agent: false,
      headers: request.headers,
      host: "127.0.0.1",
      method: request.method,
      path: request.url,
      port: upstream,
    },
    (answer) => {
      response.writeHead(answer.statusCode ?? 502, answer.headers);
      answer.pipe(response);
    }
  );
  out.on("error", () => response.destroy());
  request.pipe(out);
});

server.listen(0, "127.0.0.1", () => {
  const { port } = server.address() as AddressInfo;
  console.log(`listening ${port}`);
});
