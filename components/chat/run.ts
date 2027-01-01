import type { AgentUIMessage } from "../../lib/agent/tools";
import { captureEvent } from "../../lib/analytics/client";
import { questionMetadata } from "../../lib/analytics/events";
import { messageText } from "./message";

// What every place that runs the chat does when an answer ends, well or badly.

export function readableError(error: Error) {
  try {
    const parsed = JSON.parse(error.message) as { error?: string };
    if (parsed?.error) return parsed.error;
  } catch {
    // not JSON
  }
  return error.message || "Something went wrong.";
}

export function reportRun({ message, messages, isAbort, isError }: { message: AgentUIMessage; messages: AgentUIMessage[]; isAbort: boolean; isError: boolean }) {
  // The server saves and titles the thread when the stream ends.
  setTimeout(() => window.dispatchEvent(new Event("yc-threads-changed")), 1200);
  if (isAbort) return;
  if (isError) {
    captureEvent("assistant_run_failed", { run_id: message.id, $insert_id: `run-failed:${message.id}`, reason: "agent_error" });
    return;
  }
  const question = [...messages].reverse().find((entry) => entry.role === "user");
  captureEvent("assistant_run_completed", {
    run_id: message.id,
    $insert_id: `run-completed:${message.id}`,
    question_id: question?.id,
    ...questionMetadata(question ? messageText(question) : ""),
    duration_ms: message.metadata?.durationMs,
    outcome: messageText(message) ? "answer" : "empty",
    message_count: messages.length,
  });
}
