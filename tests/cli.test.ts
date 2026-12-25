import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdtemp,
  mkdir,
  writeFile,
  readFile,
  rm,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generate, capture } from "../src/cli.js";

async function withTempDir(fn: (dir: string) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), "httpmod-cli-"));
  try {
    await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

async function silent<T>(fn: () => Promise<T>): Promise<T> {
  const origLog = console.log;
  const origErr = console.error;
  console.log = () => {};
  console.error = () => {};
  try {
    return await fn();
  } finally {
    console.log = origLog;
    console.error = origErr;
  }
}

async function withMockFetch(
  response: () => Response,
  fn: (calls: { url: string; init?: RequestInit }[]) => Promise<void>
): Promise<void> {
  const original = globalThis.fetch;
  const calls: { url: string; init?: RequestInit }[] = [];
  globalThis.fetch = (async (input: any, init?: RequestInit) => {
    calls.push({ url: String(input), init });
    return response();
  }) as typeof fetch;
  try {
    await fn(calls);
  } finally {
    globalThis.fetch = original;
  }
}

test("generate creates a .d.ts for each .http file in a directory tree", async () => {
  await withTempDir(async (dir) => {
    const sub = join(dir, "sub");
    await mkdir(sub, { recursive: true });
    await writeFile(join(dir, "a.http"), `### A\nGET https://a.example.com\n`);
    await writeFile(join(sub, "b.http"), `### B\nGET https://b.example.com\n`);

    const result = await silent(() => generate(dir));
    assert.equal(result.generated, 2);
    assert.equal(result.failed, 0);

    const dtsA = await readFile(join(dir, "a.http.d.ts"), "utf8");
    const dtsB = await readFile(join(sub, "b.http.d.ts"), "utf8");
    assert.match(dtsA, /export function a/);
    assert.match(dtsB, /export function b/);
  });
});

test("generate skips node_modules and hidden directories", async () => {
  await withTempDir(async (dir) => {
    await mkdir(join(dir, "node_modules"));
    await mkdir(join(dir, ".hidden"));
    await writeFile(
      join(dir, "node_modules", "skip.http"),
      `### Skip\nGET https://x.com\n`
    );
    await writeFile(
      join(dir, ".hidden", "skip.http"),
      `### Skip\nGET https://x.com\n`
    );
    await writeFile(join(dir, "keep.http"), `### Keep\nGET https://x.com\n`);

    const result = await silent(() => generate(dir));
    assert.equal(result.generated, 1);

    await assert.rejects(() =>
      readFile(join(dir, "node_modules", "skip.http.d.ts"))
    );
    await assert.rejects(() =>
      readFile(join(dir, ".hidden", "skip.http.d.ts"))
    );

    const dts = await readFile(join(dir, "keep.http.d.ts"), "utf8");
    assert.match(dts, /export function keep/);
  });
});

test("generate accepts a single .http file path", async () => {
  await withTempDir(async (dir) => {
    const file = join(dir, "api.http");
    await writeFile(file, `### A\nGET https://a.example.com\n`);

    const result = await silent(() => generate(file));
    assert.equal(result.generated, 1);

    const dts = await readFile(`${file}.d.ts`, "utf8");
    assert.match(dts, /export function a/);
  });
});

test("generate throws on a non-.http file", async () => {
  await withTempDir(async (dir) => {
    const file = join(dir, "not-http.txt");
    await writeFile(file, `hello`);

    await assert.rejects(() => generate(file), /not a \.http file/);
  });
});

test("capture executes the request and writes the response fixture", async () => {
  await withTempDir(async (dir) => {
    const httpFile = join(dir, "api.http");
    await writeFile(
      httpFile,
      `@baseUrl = https://api.example.com

### Get user
# @name getUser
GET {{baseUrl}}/users/{{id}}
Accept: application/json
`
    );

    await withMockFetch(
      () =>
        new Response(JSON.stringify({ id: 1, name: "Ben" }), {
          status: 200,
        }),
      async (calls) => {
        await silent(() => capture(httpFile, "getUser", { id: "1" }));

        assert.equal(calls.length, 1);
        assert.equal(calls[0]!.url, "https://api.example.com/users/1");
        assert.deepEqual(calls[0]!.init?.headers, {
          Accept: "application/json",
        });
      }
    );

    const fixture = JSON.parse(
      await readFile(`${httpFile}.getUser.response.json`, "utf8")
    );
    assert.deepEqual(fixture, { id: 1, name: "Ben" });
  });
});

test("capture throws when the request name is unknown", async () => {
  await withTempDir(async (dir) => {
    const httpFile = join(dir, "api.http");
    await writeFile(httpFile, `### A\nGET https://a.example.com\n`);

    await assert.rejects(
      () => capture(httpFile, "missing"),
      /not found/
    );
  });
});

test("capture throws when a variable is missing", async () => {
  await withTempDir(async (dir) => {
    const httpFile = join(dir, "api.http");
    await writeFile(
      httpFile,
      `### Get user
# @name getUser
GET https://api.example.com/users/{{id}}
`
    );

    await assert.rejects(
      () => capture(httpFile, "getUser", {}),
      /Missing variable/
    );
  });
});

test("capture throws on non-2xx responses", async () => {
  await withTempDir(async (dir) => {
    const httpFile = join(dir, "api.http");
    await writeFile(
      httpFile,
      `### Get user
# @name getUser
GET https://api.example.com/users
`
    );

    await withMockFetch(
      () =>
        new Response("Not found", {
          status: 404,
          statusText: "Not Found",
        }),
      async () => {
        await assert.rejects(
          () => capture(httpFile, "getUser"),
          /HTTP 404/
        );
      }
    );
  });
});
