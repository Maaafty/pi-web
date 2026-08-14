import { NextResponse } from "next/server";
import { resolveSessionPath } from "@/lib/session-reader";
import { startRpcSession, getRpcSession } from "@/lib/rpc-manager";
import { readSubagentTranscript } from "@/lib/subagent-transcript";

function redactSecrets(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactSecrets);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, item]) => [
    key,
    /^(?:authorization|api[_-]?key|access[_-]?token|refresh[_-]?token|secret|credential)$/i.test(key) ? "[redacted]" : redactSecrets(item),
  ]));
}

// POST /api/agent/[id] - Send a command to an existing session
export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  let commandType: string | undefined;
  let promptAccepted = false;

  try {
    const body = await req.json() as { type: string; [key: string]: unknown };
    commandType = typeof body.type === "string" ? body.type : undefined;
    const subagentCommandKeys: Record<string, ReadonlySet<string>> = {
      subagent_get_result: new Set(["type", "agentId", "verbose"]),
      subagent_steer: new Set(["type", "agentId", "message"]),
      subagent_get_transcript: new Set(["type", "agentId", "outputFile"]),
    };
    const allowedSubagentKeys = commandType ? subagentCommandKeys[commandType] : undefined;
    if (allowedSubagentKeys && Object.keys(body).some((key) => !allowedSubagentKeys.has(key))) {
      return NextResponse.json({ error: "Invalid subagent control request" }, { status: 400 });
    }

    // Transcript reads are bounded local file reads and must not revive an old
    // parent session merely to inspect historical agent output.
    if (commandType === "subagent_get_transcript") {
      const entries = await readSubagentTranscript(body.agentId, body.outputFile, id);
      return NextResponse.json({ success: true, data: { entries } });
    }

    // Fast path: already-running session
    const existing = getRpcSession(id);
    if (existing?.isAlive()) {
      const result = await existing.send(body);
      promptAccepted = body.type === "prompt";
      return NextResponse.json({ success: true, data: commandType?.startsWith("subagent_") ? redactSecrets(result) : result });
    }

    const filePath = await resolveSessionPath(id);
    if (!filePath) {
      return NextResponse.json({
        error: "Session not found",
        ...(body.type === "prompt"
          ? { code: "prompt_rejected", accepted: false }
          : {}),
      }, { status: 404 });
    }

    const { session } = await startRpcSession(id, filePath, undefined);
    const result = await session.send(body);
    promptAccepted = body.type === "prompt";

    return NextResponse.json({ success: true, data: commandType?.startsWith("subagent_") ? redactSecrets(result) : result });
  } catch (error) {
    const safeSubagentError = commandType?.startsWith("subagent_") ? "Subagent control request failed" : (error instanceof Error ? error.message : String(error));
    return NextResponse.json({
      error: safeSubagentError,
      ...(commandType === "prompt" && !promptAccepted
        ? { code: "prompt_rejected", accepted: false }
        : {}),
    }, { status: 500 });
  }
}

// GET /api/agent/[id] - Get current agent state
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  try {
    const session = getRpcSession(id);
    if (!session || !session.isAlive()) {
      return NextResponse.json({ running: false });
    }

    const state = await session.send({ type: "get_state" });
    return NextResponse.json({ running: true, state });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}
