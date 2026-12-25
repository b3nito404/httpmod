#!/usr/bin/env node
//cli

import {
  readFile,
  writeFile,
  readdir,
  stat,
} from "node:fs/promises";
import { join, resolve, dirname } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { parseHttpFile } from "./parser.js";
import { emitDts } from "./emit.js";

const SKIP_DIRS = new Set([
  "node_modules",
  "dist",
  "build",
  "out",
  "coverage",
  ".next",
  ".nuxt",
  ".turbo",
]);

async function* walk(dir: string): AsyncGenerator<string> {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name) || entry.name.startsWith(".")) continue;
      yield* walk(path);
    } else if (entry.name.endsWith(".http")) {
      yield path;
    }
  }
}

export interface GenerateResult {
  generated: number;
  failed: number;
}

export async function generate(target: string): Promise<GenerateResult> {
  const abs = resolve(target);
  const info = await stat(abs);

  let files: string[] = [];
  if (info.isFile()) {
    if (!abs.endsWith(".http")) {
      throw new Error(`${abs} is not a .http file`);
    }
    files = [abs];
  } else if (info.isDirectory()) {
    for await (const f of walk(abs)) files.push(f);
  } else {
    throw new Error(`${abs} is neither a file nor a directory`);
  }

  let generated = 0;
  let failed = 0;

  for (const file of files) {
    try {
      const dts = await emitDts(file);
      await writeFile(`${file}.d.ts`, dts);
      console.log(` ${file}.d.ts`);
      generated++;
    } catch (err: any) {
      console.error(` ${file}: ${err?.message ?? err}`);
      failed++;
    }
  }

  console.log(`\nGenerated ${generated} declaration file(s).`);
  if (failed > 0) console.error(`Failed: ${failed}`);
  return { generated, failed };
}

export async function capture(
  file: string,
  name: string,
  extraVars: Record<string, string> = {}
): Promise<void> {
  const absFile = resolve(file);
  const content = await readFile(absFile, "utf8");
  const parsed = parseHttpFile(content, absFile);

  const req = parsed.requests.find((r) => r.name === name);
  if (!req) {
    const available = parsed.requests.map((r) => r.name).join(", ") || "(none)";
    throw new Error(
      `Request "${name}" not found in ${file}. Available: ${available}`
    );
  }

  const vars: Record<string, string> = {
    ...parsed.variables,
    ...extraVars,
  };

  const missing = req.variables.filter((v) => !(v in vars));
  if (missing.length > 0) {
    throw new Error(
      `Missing variable(s): ${missing.join(", ")}. ` +
        `Define them in ${file} as \`@${missing[0]} = value\` ` +
        `or pass via --var ${missing[0]}=value`
    );
  }

  const sub = (s: string) =>
    s.replace(/\{\{(\w+)\}\}/g, (_, key) => vars[key]!);

  const url = sub(req.url);
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(req.headers)) {
    headers[k] = sub(v);
  }

  const body = req.body ? sub(req.body) : undefined;
  const allowsBody = req.method !== "GET" && req.method !== "HEAD";

  console.log(`→ ${req.method} ${url}`);

  const response = await fetch(url, {
    method: req.method,
    headers,
    body: allowsBody ? body : undefined,
  });

  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(
      `HTTP ${response.status} ${response.statusText}` +
        (text ? `\n${text.slice(0, 500)}` : "")
    );
  }

  const data = await response.json();
  const out = `${absFile}.${req.name}.response.json`;
  await writeFile(out, JSON.stringify(data, null, 2) + "\n");
  console.log(` Captured ${out}`);
  console.log(
    `  Next: run \`httpmod generate ${dirname(absFile)}\` to refresh the .d.ts`
  );
}

function printHelp(): void {
  console.log(`httpmod - TypeScript content mapper for .http files

Usage:
  httpmod generate [dir|file]           Generate .d.ts files for .http files
  httpmod capture <file> <name>         Execute a request and save its fixture
  httpmod --help                        Show this help

Options (capture):
  --var <key=value>                     Provide a variable value (repeatable)

Examples:
  httpmod generate src/
  httpmod generate src/api.http
  httpmod capture src/api.http getUser
  httpmod capture src/api.http getUser --var id=42
`);
}

export async function main(argv: string[] = process.argv.slice(2)): Promise<void> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      help: { type: "boolean", short: "h" },
      var: { type: "string", multiple: true },
    },
  });

  if (values.help) {
    printHelp();
    return;
  }

  const [command, ...rest] = positionals;

  switch (command) {
    case "generate":
    case "gen": {
      const result = await generate(rest[0] ?? ".");
      if (result.failed > 0) process.exitCode = 1;
      break;
    }

    case "capture": {
      const [file, name] = rest;
      if (!file || !name) {
        console.error("Usage: httpmod capture <file.http> <request-name>");
        process.exitCode = 1;
        return;
      }
      const extraVars: Record<string, string> = {};
      for (const raw of values.var ?? []) {
        const eq = raw.indexOf("=");
        if (eq === -1) {
          console.error(`Invalid --var "${raw}". Expected --var key=value.`);
          process.exitCode = 1;
          return;
        }
        extraVars[raw.slice(0, eq)] = raw.slice(eq + 1);
      }
      await capture(file, name, extraVars);
      break;
    }

    case undefined:
      printHelp();
      break;

    default:
      console.error(`Unknown command: ${command}`);
      console.error(`Run \`httpmod --help\` for usage.`);
      process.exitCode = 1;
  }
}

const invokedDirectly =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  main().catch((err) => {
    console.error(err?.message ?? err);
    process.exit(1);
  });
}
