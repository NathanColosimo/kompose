import { expect, test } from "bun:test";
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { mcpRegistrar } from "./tools";

test("an agent is told which task fields are dates and times", async () => {
  const handler = createMcpHandler(async () => {
    const server = new McpServer({ name: "kompose", version: "1.0.0" });
    await mcpRegistrar.register(server, {
      context: () => {
        throw new Error("Listing the tools calls none of them");
      },
    });
    return server;
  });

  const response = await handler.fetch(
    new Request("http://localhost/api/mcp", {
      body: JSON.stringify({ id: 1, jsonrpc: "2.0", method: "tools/list" }),
      headers: {
        accept: "application/json, text/event-stream",
        "content-type": "application/json",
      },
      method: "POST",
    })
  );
  // The answer is one server-sent event.
  const [, data = ""] = (await response.text()).split("data: ");
  const { tools } = JSON.parse(data).result;
  const schemas = Object.fromEntries(
    tools.map((tool: { name: string }) => [tool.name, tool])
  );

  const text = (format: string) => ({ format, type: "string" });
  const { dueDate, startTime } = schemas.create_task.inputSchema.properties;
  expect(dueDate).toMatchObject({ anyOf: [text("date"), { type: "null" }] });
  // JSON Schema's `time` format would demand an offset.
  expect(startTime.anyOf[0]).toMatchObject({ type: "string" });
  expect(startTime.anyOf[0]).not.toHaveProperty("format");
  expect(schemas.get_task.outputSchema.properties).toMatchObject({
    completedAt: { anyOf: [text("date-time"), { type: "null" }] },
    createdAt: text("date-time"),
    startDate: { anyOf: [text("date"), { type: "null" }] },
  });
});
