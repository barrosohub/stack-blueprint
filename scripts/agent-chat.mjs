// Talks to the example program of an agent template in its terminal, with a server that answers as
// a model on your own machine does. The Rust and the Python templates share it.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { setTimeout } from "node:timers/promises";

function answer(messages) {
  const { role, content } = messages.at(-1);
  if (role !== "user" || !content.includes("late")) {
    const message = { role: "assistant", content: `answer to ${role}` };
    return { index: 0, message, finish_reason: "stop" };
  }
  const call = {
    id: "call_1",
    type: "function",
    function: {
      name: "give_credit",
      arguments: '{"cents":500,"reason":"The order was late"}',
    },
  };
  const message = { role: "assistant", content: null, tool_calls: [call] };
  return { index: 0, message, finish_reason: "tool_calls" };
}

/**
 * `waits` is the line of the program for a proposal, and `credits` reads the sum of the credits
 * from the database, as text.
 */
export async function testAgentChat(
  command,
  args,
  { cwd, env, waits, credits },
) {
  const model = createServer(async (request, response) => {
    let body = "";
    for await (const part of request) body += part;
    response.setHeader("content-type", "application/json");
    response.end(
      JSON.stringify({
        id: "chat_1",
        object: "chat.completion",
        created: 0,
        model: "local",
        choices: [answer(JSON.parse(body).messages)],
      }),
    );
  }).listen(0, "127.0.0.1");
  await once(model, "listening");
  const url = `http://127.0.0.1:${model.address().port}/v1`;
  const chat = spawn(command, args, {
    cwd,
    env: { ...env, MODEL_URL: url, MODEL: "local" },
    stdio: ["pipe", "pipe", "inherit"],
  });
  try {
    const output = [];
    chat.stdout.setEncoding("utf8").on("data", (text) => output.push(text));
    const say = async (line, expected) => {
      output.length = 0;
      chat.stdin.write(`${line}\n`);
      for (let attempt = 0; !output.join("").includes(expected); attempt += 1) {
        if (attempt === 80) {
          throw new Error(`${line}: no "${expected}" in "${output.join("")}"`);
        }
        await setTimeout(250);
      }
    };
    // The code adds the customer. The model did not send one.
    await say("My order was late", waits);
    if (credits() !== "0") throw new Error("a credit without an approval");
    chat.stdin.write("/allow\n");
    await say("Thank you", "answer to user");
    if (output.join("").includes("waits")) throw new Error("it still waits");
    if (credits() !== "500") throw new Error("no credit after the approval");
  } finally {
    chat.kill("SIGKILL");
    model.close();
  }
}
