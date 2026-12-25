import { readFile } from "node:fs/promises";
import { parseHttpFile } from "./parser.js";
import type { HttpFile } from "./types.js";

const cache = new Map<string, HttpFile>();

async function loadHttpFile(file: string): Promise<HttpFile> {
  const cached = cache.get(file);
  if (cached) return cached;
  const content = await readFile(file, "utf8");
  const parsed = parseHttpFile(content, file);
  cache.set(file, parsed);
  return parsed;
}

export interface CreateRequestOptions {
  /** Absolute path to the .http file. */
  file: string;
  /** Name of the request inside the file*/
  name: string;
  /** Optional base URL, prepended if the request URL is relative */
  baseUrl?: string;
  /** Extra variables, merged over file-level ones */
  variables?: Record<string, string>;
}

export type RequestFn = (
  params?: Record<string, unknown>
) => Promise<unknown>;

/**
 * Build a callable function for a named request inside a .http file
 *
 * variables are resolved in this order (later wins):
 *   1- File-level `@var = value` declarations
 *   2- `opts.variables`
 *   3- Call-time `params`
 */
export function createRequest(opts: CreateRequestOptions): RequestFn {
  return async (params: Record<string, unknown> = {}) => {
    const parsed = await loadHttpFile(opts.file);
    const req = parsed.requests.find((r) => r.name === opts.name);
    if (!req) {
      throw new Error(
        `httpmod: request "${opts.name}" not found in ${opts.file}. ` +
          `Available: ${parsed.requests.map((r) => r.name).join(", ") || "(none)"}`
      );
    }

    const vars: Record<string, string> = {
      ...parsed.variables,
      ...opts.variables,
      ...Object.fromEntries(
        Object.entries(params)
          .filter(([, v]) => v !== undefined)
          .map(([k, v]) => [k, String(v)])
      ),
    };

    const sub = (s: string, where: string) =>
      s.replace(/\{\{(\w+)\}\}/g, (_, key) => {
        const val = vars[key];
        if (val === undefined) {
          throw new Error(
            `httpmod: missing variable "${key}" for "${req.name}" (${where})`
          );
        }
        return val;
      });

    let url = sub(req.url, "url");
    if (opts.baseUrl && !/^https?:\/\//.test(url)) {
      url = opts.baseUrl.replace(/\/$/, "") + "/" + url.replace(/^\//, "");
    }

    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries(req.headers)) {
      headers[k] = sub(v, `header "${k}"`);
    }

    const body = req.body ? sub(req.body, "body") : undefined;
    const method = req.method;
    const allowsBody = method !== "GET" && method !== "HEAD";

    const response = await fetch(url, {
      method,
      headers,
      body: allowsBody ? body : undefined,
    });

    if (!response.ok) {
      const text = await response.text().catch(() => "");
      throw new Error(
        `httpmod: ${method} ${url} ->  HTTP ${response.status} ${response.statusText}` +
          (text ? `\n${text.slice(0, 200)}` : "")
      );
    }

    return response.json();
  };
}
