//! The same questions for Rig. Start fake-model.mjs first, on port 48101. This is `src/main.rs` of a new project:
//!
//!     cargo new rig-try --edition 2024
//!     cargo add anyhow rig@=0.47.2 serde --features serde/derive
//!     cargo add serde_json tokio --features tokio/macros,tokio/rt-multi-thread
//!     cargo add reqwest@0.13 --no-default-features --features json,rustls
//!     cargo run
use std::{
    collections::BTreeSet,
    convert::Infallible,
    sync::Mutex,
    time::Instant,
};

use rig::{
    agent::InvalidToolCallAction,
    completion::CompletionRequest,
    providers::anthropic::wire::AnthropicConfig,
    run::{AgentRun, AgentRunStep, ModelTurn, ModelTurnOutcome, PendingToolCall, TurnPolicy},
    tool::{Tool, ToolContext, ToolResult, ToolSet},
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

const BASE: &str = "http://127.0.0.1:48101";
static REFUNDS: Mutex<Vec<Refund>> = Mutex::new(Vec::new());

#[derive(Deserialize)]
struct Order {
    order_id: i64,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
struct Refund {
    order_id: i64,
    cents: i64,
}

struct FindOrder;
struct GiveRefund;

impl Tool for FindOrder {
    const NAME: &'static str = "find_order";
    type Args = Order;
    type Output = Value;
    type Error = Infallible;
    fn description(&self) -> String {
        "Find an order".into()
    }
    fn parameters(&self) -> Value {
        json!({"type": "object", "properties": {"order_id": {"type": "integer"}}, "required": ["order_id"]})
    }
    async fn call(&self, _: &mut ToolContext, order: Order) -> Result<Value, Infallible> {
        Ok(json!({"order_id": order.order_id, "cents": 500}))
    }
}

impl Tool for GiveRefund {
    const NAME: &'static str = "refund";
    type Args = Refund;
    type Output = String;
    type Error = Infallible;
    fn description(&self) -> String {
        "Give money back".into()
    }
    fn parameters(&self) -> Value {
        json!({"type": "object", "properties": {"order_id": {"type": "integer"}, "cents": {"type": "integer"}}, "required": ["order_id", "cents"]})
    }
    async fn call(&self, _: &mut ToolContext, refund: Refund) -> Result<String, Infallible> {
        REFUNDS.lock().unwrap().push(refund);
        Ok("refunded".into())
    }
}

/// Runs until the end or until a refund waits, and returns the text and the saved run.
/// `decision` is for the refunds that already wait.
async fn drive(scenario: &str, mut run: AgentRun, mut decision: Option<bool>) -> anyhow::Result<(String, String)> {
    let model = AnthropicConfig::new("fake-key")
        .with_base_url(format!("{BASE}/{scenario}"))
        .client()
        .completion("claude-opus-5-5");
    let mut tools = ToolSet::default();
    tools.add_tool(FindOrder);
    tools.add_tool(GiveRefund);
    loop {
        let saved = serde_json::to_string(&run)?;
        match run.next_step()? {
            AgentRunStep::CallModel { prompt, history, .. } => {
                let request = CompletionRequest::new(prompt)
                    .messages(history)
                    .max_tokens(1000)
                    .tools(tools.tool_definitions());
                let response = model.call(request).await?;
                let names: BTreeSet<String> = ["find_order".into(), "refund".into()].into();
                let mut outcome = run.model_response(ModelTurn::from_policy(
                    &response,
                    TurnPolicy::new(names, None, None)?,
                ))?;
                while let ModelTurnOutcome::NeedsResolution(_) = outcome {
                    outcome = run.resolve_invalid_tool_call(InvalidToolCallAction::fail())?;
                }
            }
            AgentRunStep::CallTools { calls } => {
                let refund = |call: &PendingToolCall| matches!(call, PendingToolCall::Execute(call) if call.name().as_str() == "refund");
                if decision.is_none() && calls.iter().any(refund) {
                    let waits: Vec<_> = calls.iter().map(|call| match call {
                        PendingToolCall::Execute(call) => format!("{}({})", call.name(), call.arguments()),
                        _ => "malformed".into(),
                    }).collect();
                    return Ok((format!("waits for {waits:?}"), saved));
                }
                for call in calls {
                    match call {
                        PendingToolCall::Execute(call) => {
                            let result = if call.name().as_str() == "refund" && decision == Some(false) {
                                ToolResult::skipped("denied")
                            } else {
                                tools.execute(call.name(), call.arguments().to_string(), &mut ToolContext::new()).await
                            };
                            run.answer(call.answer(result))?;
                        }
                        PendingToolCall::Malformed(call) => run.answer(call.answer(None))?,
                        other => anyhow::bail!("{other:?}"),
                    }
                }
                decision = None;
            }
            AgentRunStep::Done(response) => return Ok((response.output().to_string(), saved)),
        }
    }
}

fn new_run() -> AgentRun {
    AgentRun::new("Refund order 7").max_turns(5)
}

async fn show(label: &str, result: impl Future<Output = anyhow::Result<(String, String)>>) -> String {
    REFUNDS.lock().unwrap().clear();
    let result = result.await;
    let refunds = json!(*REFUNDS.lock().unwrap());
    let count = refunds.as_array().unwrap().len();
    match result {
        Ok((text, saved)) => {
            println!("{label} {count} refund(s) {refunds} | {text:.140}");
            saved
        }
        Err(error) => {
            println!("{label} {count} refund(s) | ERROR {:.180}", format!("{error:#}"));
            String::new()
        }
    }
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let saved = show("stops before the effect:", drive("refund", new_run(), None)).await;
    let resume = |saved: &str, value| drive("refund", serde_json::from_str(saved).unwrap(), Some(value));
    show("approve, after JSON:   ", resume(&saved, true)).await;
    show("same approval again:   ", async {
        resume(&saved, true).await?;
        resume(&saved, true).await
    }).await;
    show("deny:                  ", resume(&saved, false)).await;
    println!("saved run: {} bytes, starts {:.90}", saved.len(), saved);
    println!("--- failures");
    let http = reqwest::Client::new();
    for scenario in ["two", "loop", "badargs", "unknown", "cut", "refusal", "e401", "e429", "e500", "e529", "html", "redirect"] {
        http.delete(format!("{BASE}/requests")).send().await?;
        let start = Instant::now();
        show(&format!("{scenario:<9}"), drive(scenario, new_run(), None)).await;
        let seen: Vec<Value> = http.get(format!("{BASE}/requests")).send().await?.json().await?;
        let other: Vec<_> = seen.iter().filter(|r| r["headers"]["host"].as_str().unwrap().starts_with("localhost")).collect();
        println!("          requests {}, {} ms, other host got {}, key {}", seen.len(), start.elapsed().as_millis(), other.len(), other.first().map_or(&Value::Null, |r| &r["headers"]["x-api-key"]));
    }
    Ok(())
}
