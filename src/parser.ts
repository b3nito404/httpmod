import type { HttpFile, HttpRequest, HttpMethod } from "./types.js";

const METHOD_RE = /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+(.+)$/i;
const NAME_RE = /^#\s*@name\s+(\S+)/;
const VAR_RE = /^@(\w+)\s*=\s*(.*)$/;

type Phase = "idle" | "headers" | "body";

export function parseHttpFile(content: string, file = "<anonymous>"): HttpFile {
  const lines = content.split(/\r?\n/);
  const variables: Record<string, string> = {};
  const requests: HttpRequest[] = [];

  let phase: Phase = "idle";
  let pendingName: string | null = null;
  let current: Partial<HttpRequest> | null = null;
  let currentName: string | null = null;
  let currentHeaders: Record<string, string> = {};
  let currentBody: string[] = [];
  let currentLine = -1;

  const flush = () => {
    if (!current || !current.method || !current.url) return;

    const name =
      currentName ?? pendingName ?? `request_${requests.length + 1}`;

    const bodyText = currentBody.join("\n").trim() || undefined;
    const vars = new Set<string>();
    for (const text of [current.url, bodyText ?? "", ...Object.values(currentHeaders)]) {
      const re = /\{\{(\w+)\}\}/g;
      let m: RegExpExecArray | null;
      while ((m = re.exec(text))) vars.add(m[1]!);
    }

    requests.push({
      name,
      method: current.method,
      url: current.url,
      headers: currentHeaders,
      body: bodyText,
      variables: [...vars],
      line: currentLine,
    });

    current = null;
    currentName = null;
    pendingName = null;
    currentHeaders = {};
    currentBody = [];
    currentLine = -1;
    phase = "idle";
  };

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]!;
    const trimmed = raw.trim();

    // separator: `###` or `### Name`
    if (/^###/.test(trimmed)) {
      flush();
      const after = trimmed.replace(/^#+\s*/, "");
      if (after) pendingName = sanitize(after);
      phase = "idle";
      continue;
    }

    // `# @name xxx`  explicit request name
    const nameMatch = trimmed.match(NAME_RE);
    if (nameMatch) {
      if (current) currentName = nameMatch[1]!;
      else pendingName = nameMatch[1]!;
      continue;
    }

    // Comment
    if (/^#/.test(trimmed)) continue;

    // File-level variable (only before first request)
    if (phase === "idle" && !current) {
      const varMatch = trimmed.match(VAR_RE);
      if (varMatch) {
        variables[varMatch[1]!] = varMatch[2]!.trim();
        continue;
      }
    }

    // blank line
    if (trimmed === "") {
      if (phase === "headers") phase = "body";
      continue;
    }

    // Request line in idle phase only
    if (phase === "idle" && !current) {
      const m = trimmed.match(METHOD_RE);
      if (m) {
        current = {
          method: m[1]!.toUpperCase() as HttpMethod,
          url: m[2]!.trim(),
        };
        currentLine = i + 1;
        phase = "headers";
        continue;
      }
    }

    // Inside request
    if (current) {
      if (phase === "headers") {
        const colon = trimmed.indexOf(":");
        if (colon > 0) {
          currentHeaders[trimmed.slice(0, colon).trim()] =
            trimmed.slice(colon + 1).trim();
          continue;
        }
        phase = "body";
      }
      currentBody.push(raw);
    }
  }

  flush();
  return { file, variables, requests };
}

function sanitize(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "");
}