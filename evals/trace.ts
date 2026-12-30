// Reads the stream-json output of one `claude -p` run.

export type ToolCall = {
  id: string;
  name: string;
  input: Record<string, unknown>;
  output: string;
  failed: boolean;
};

export type Trace = {
  calls: ToolCall[];
  final: string;
  init: Record<string, unknown> | null;
  result: Record<string, unknown> | null;
};

type Block = {
  type: string;
  id?: string;
  name?: string;
  input?: Record<string, unknown>;
  tool_use_id?: string;
  content?: unknown;
  is_error?: boolean;
};

const text = (content: unknown): string =>
  typeof content === "string"
    ? content
    : Array.isArray(content)
      ? content.map((part) => text(part?.text ?? "")).join("\n")
      : "";

export function parseTrace(jsonl: string): Trace {
  const trace: Trace = { calls: [], final: "", init: null, result: null };
  const byId = new Map<string, ToolCall>();
  for (const line of jsonl.split("\n")) {
    if (!line.startsWith("{")) continue;
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      continue; // A timed-out run can end mid-line.
    }
    if (event.type === "system" && event.subtype === "init") trace.init = event;
    if (event.type === "result") {
      trace.result = event;
      trace.final = typeof event.result === "string" ? event.result : "";
    }
    const content: unknown = event.message?.content;
    if (!Array.isArray(content)) continue;
    for (const block of content as Block[]) {
      if (block.type === "tool_use" && block.id && block.name) {
        const call: ToolCall = {
          id: block.id,
          name: block.name,
          input: block.input ?? {},
          output: "",
          failed: false,
        };
        trace.calls.push(call);
        byId.set(call.id, call);
      }
      if (block.type === "tool_result" && block.tool_use_id) {
        const call = byId.get(block.tool_use_id);
        if (!call) continue;
        call.output = text(block.content);
        call.failed = block.is_error === true;
      }
    }
  }
  return trace;
}

export const command = (call: ToolCall) =>
  call.name === "Bash" && typeof call.input.command === "string"
    ? call.input.command
    : "";

/**
 * Index of the first call that writes a file matching `path`, or -1. Shell
 * writes count when the command redirects to, or edits in place, such a path,
 * even if a later part of the command failed.
 */
export function firstWrite(trace: Trace, path: RegExp) {
  return trace.calls.findIndex((call) => {
    if (call.name === "Edit" || call.name === "Write")
      return !call.failed && path.test(String(call.input.file_path));
    const script = command(call);
    if (/\bperl -\S*i/.test(script) && path.test(script)) return true;
    const writes = script.match(
      /(?:>>?|\btee(?: -a)?|sed -i\S*(?: ''| "")?[^|;&\n]*?|open\()\s*['"]?[^\s'"|;&)]+/g,
    );
    return writes?.some((write) => path.test(write)) ?? false;
  });
}
