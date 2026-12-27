// A stand-in for a language model. It speaks the Messages API of Claude, streamed or not.
// Start it before the other files of this folder:
//
//     node fake-model.mjs 48101
//
// The first part of the path chooses what it does: http://127.0.0.1:<port>/<scenario>/v1/messages
import { createServer } from "node:http";

const port = Number(process.argv[2]);
const requests = [];
let calls = 0;

const text = (value) => ({
  stop_reason: "end_turn",
  content: [{ type: "text", text: value }],
});
const use = (...tools) => ({
  stop_reason: "tool_use",
  content: tools.map(([name, input]) => ({
    type: "tool_use",
    id: `toolu_${++calls}`,
    name,
    input,
  })),
});

/** Results of tools in the last message, as [name, text]. */
function lastResults(messages) {
  const last = messages.at(-1);
  if (last.role !== "user" || !Array.isArray(last.content)) return [];
  const names = new Map(
    messages
      .flatMap((m) => (Array.isArray(m.content) ? m.content : []))
      .filter((b) => b.type === "tool_use")
      .map((b) => [b.id, b.name]),
  );
  return last.content
    .filter((block) => block.type === "tool_result")
    .map((block) => [
      names.get(block.tool_use_id),
      typeof block.content === "string"
        ? block.content
        : JSON.stringify(block.content),
    ]);
}

const scenarios = {
  // Reads the order, asks for a refund, and then says what the tool answered.
  refund({ messages }) {
    const results = lastResults(messages);
    const refund = results.find(([name]) => name === "refund");
    if (refund) return text(`refund said: ${refund[1]}`);
    if (results.length > 0) return use(["refund", { order_id: 7, cents: 500 }]);
    return use(["find_order", { order_id: 7 }]);
  },
  // Asks for two refunds in the same answer.
  two({ messages }) {
    const results = lastResults(messages);
    if (results.length > 0)
      return text(
        results.map(([name, value]) => `${name}: ${value}`).join(" | "),
      );
    return use(
      ["refund", { order_id: 7, cents: 500 }],
      ["refund", { order_id: 8, cents: 900 }],
    );
  },
  // Never stops asking for the same tool.
  loop: () => use(["find_order", { order_id: 7 }]),
  // Arguments that do not match the schema.
  badargs: ({ messages }) =>
    lastResults(messages).length > 0
      ? text(lastResults(messages)[0][1])
      : use(["refund", { order_id: 7, cents: "all of it" }]),
  // A tool that nobody defined.
  unknown: ({ messages }) =>
    lastResults(messages).length > 0
      ? text(lastResults(messages)[0][1])
      : use(["delete_everything", {}]),
  // The answer stops in the middle of a tool call.
  cut: () => ({
    stop_reason: "max_tokens",
    content: [
      {
        type: "tool_use",
        id: `toolu_${++calls}`,
        name: "refund",
        input: { order_id: 7, cents: 500 },
      },
    ],
  }),
  refusal: () => ({ stop_reason: "refusal", content: [] }),
};

const errors = {
  e401: [401, "authentication_error"],
  e429: [429, "rate_limit_error"],
  e500: [500, "api_error"],
  e529: [529, "overloaded_error"],
};

function stream(response, message) {
  const send = (type, data) =>
    response.write(
      `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`,
    );
  response.writeHead(200, { "content-type": "text/event-stream" });
  send("message_start", {
    message: {
      ...message,
      content: [],
      stop_reason: null,
      usage: { input_tokens: 10, output_tokens: 1 },
    },
  });
  message.content.forEach((block, index) => {
    const tool = block.type === "tool_use";
    send("content_block_start", {
      index,
      content_block: tool
        ? { ...block, input: {} }
        : { type: "text", text: "" },
    });
    const delta = tool
      ? { type: "input_json_delta", partial_json: JSON.stringify(block.input) }
      : { type: "text_delta", text: block.text };
    send("content_block_delta", { index, delta });
    send("content_block_stop", { index });
  });
  send("message_delta", {
    delta: { stop_reason: message.stop_reason, stop_sequence: null },
    usage: { output_tokens: 10 },
  });
  send("message_stop", {});
  response.end();
}

const server = createServer(async (request, response) => {
  let raw = "";
  for await (const chunk of request) raw += chunk;
  const json = (status, body, headers = {}) => {
    response.writeHead(status, {
      "content-type": "application/json",
      ...headers,
    });
    response.end(JSON.stringify(body));
  };
  if (request.url === "/requests") {
    json(200, requests);
    if (request.method === "DELETE") requests.length = 0;
    return;
  }
  const scenario = request.url.split("/")[1];
  const body = raw ? JSON.parse(raw) : null;
  requests.push({
    scenario,
    method: request.method,
    url: request.url,
    headers: request.headers,
    body,
  });
  if (errors[scenario]) {
    const [status, type] = errors[scenario];
    return json(
      status,
      {
        type: "error",
        error: { type, message: `fake ${type}` },
        request_id: "req_fake",
      },
      { "retry-after": "0" },
    );
  }
  if (scenario === "redirect") {
    response.writeHead(307, {
      location: `http://localhost:${port}/elsewhere${request.url.slice("/redirect".length)}`,
    });
    return response.end();
  }
  if (scenario === "slow") return; // never answers
  if (scenario === "html") {
    response.writeHead(200, { "content-type": "text/html" });
    return response.end("<html>login</html>");
  }
  const play = scenarios[scenario] ?? scenarios.refund;
  const message = {
    id: `msg_${requests.length}`,
    type: "message",
    role: "assistant",
    model: body.model,
    stop_sequence: null,
    ...play(body),
    usage: { input_tokens: 10, output_tokens: 10 },
  };
  return body.stream ? stream(response, message) : json(200, message);
});
server.listen(port, () => console.log(`fake model on ${port}`));
