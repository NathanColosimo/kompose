import { handleMcpRequest } from "@kompose/api/mcp/handler";
import { defineHandler } from "nitro";

export default defineHandler(({ req }) =>
  // Stateless MCP: every JSON-RPC message is its own POST. Clients try a GET
  // for a stream and a DELETE to end a session, and expect a 405.
  req.method === "POST"
    ? handleMcpRequest(req)
    : new Response(null, { headers: { allow: "POST" }, status: 405 })
);
