import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequest } from "../src/runtime.js";

async function withTempDir(fn: (dir: string) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), "httpmod-runtime-"));
  try {
    await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

interface FetchCall {
  url: string;
  init: RequestInit | undefined;
}

async function withMockFetch(
  response: () => Response,
  fn: (calls: FetchCall[]) => Promise<void>
): Promise<void> {
  const original = globalThis.fetch;
  const calls: FetchCall[] = [];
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

test("executes a GET request with headers and no body", async () => {
  await withTempDir(async (dir) => {
    const httpFile = join(dir, "api.http");
    await writeFile(
      httpFile,
      `### List users
# @name listUsers
GET https://api.example.com/users
Accept: application/json
`
    );

    await withMockFetch(
      () => new Response(JSON.stringify([{ id: 1 }]), { status: 200 }),
      async (calls) => {
        const listUsers = createRequest({
          file: httpFile,
          name: "listUsers",
        });
        const data = await listUsers();

        assert.deepEqual(data, [{ id: 1 }]);
        assert.equal(calls.length, 1);
        assert.equal(calls[0]!.url, "https://api.example.com/users");
        assert.equal(calls[0]!.init?.method, "GET");
        assert.deepEqual(calls[0]!.init?.headers, {
          Accept: "application/json",
        });
        assert.equal(calls[0]!.init?.body, undefined);
      }
    );
  });
});

test("substitutes variables in URL and body for POST", async () => {
  await withTempDir(async (dir) => {
    const httpFile = join(dir, "api.http");
    await writeFile(
      httpFile,
      `@baseUrl = https://api.example.com

### Create user
# @name createUser
POST {{baseUrl}}/users
Content-Type: application/json

{
  "name": "{{name}}"
}
`
    );

    await withMockFetch(
      () =>
        new Response(JSON.stringify({ id: 1, name: "Ben" }), {
          status: 200,
        }),
      async (calls) => {
        const createUser = createRequest({
          file: httpFile,
          name: "createUser",
        });
        const data = await createUser({ name: "Ben" });

        assert.deepEqual(data, { id: 1, name: "Ben" });
        assert.equal(calls[0]!.url, "https://api.example.com/users");
        assert.equal(calls[0]!.init?.method, "POST");
        assert.deepEqual(calls[0]!.init?.headers, {
          "Content-Type": "application/json",
        });
        assert.equal(calls[0]!.init?.body, `{\n  "name": "Ben"\n}`);
      }
    );
  });
});

test("throws when a variable is missing", async () => {
  await withTempDir(async (dir) => {
    const httpFile = join(dir, "api.http");
    await writeFile(
      httpFile,
      `### Get user
# @name getUser
GET https://api.example.com/users/{{id}}
`
    );

    await withMockFetch(
      () => new Response("{}", { status: 200 }),
      async () => {
        const getUser = createRequest({ file: httpFile, name: "getUser" });
        await assert.rejects(() => getUser({}), /missing variable "id"/);
      }
    );
  });
});

test("throws when the request name is unknown", async () => {
  await withTempDir(async (dir) => {
    const httpFile = join(dir, "api.http");
    await writeFile(
      httpFile,
      `### List users
GET https://api.example.com/users
`
    );

    await withMockFetch(
      () => new Response("{}", { status: 200 }),
      async () => {
        const fn = createRequest({ file: httpFile, name: "doesNotExist" });
        await assert.rejects(
          () => fn(),
          /request "doesNotExist" not found/
        );
      }
    );
  });
});

test("throws on non-2xx responses", async () => {
  await withTempDir(async (dir) => {
    const httpFile = join(dir, "api.http");
    await writeFile(
      httpFile,
      `### List users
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
        const listUsers = createRequest({
          file: httpFile,
          name: "list_users",
        });
        await assert.rejects(() => listUsers(), /HTTP 404 Not Found/);
      }
    );
  });
});

test("GET requests never send a body, even if the file has one", async () => {
  await withTempDir(async (dir) => {
    const httpFile = join(dir, "api.http");
    await writeFile(
      httpFile,
      `### Weird GET
# @name weirdGet
GET https://api.example.com/users
Content-Type: application/json

{"ignored": true}
`
    );

    await withMockFetch(
      () => new Response("{}", { status: 200 }),
      async (calls) => {
        const fn = createRequest({ file: httpFile, name: "weirdGet" });
        await fn();

        assert.equal(calls[0]!.init?.body, undefined);
      }
    );
  });
});

test("prepends baseUrl to relative URLs", async () => {
  await withTempDir(async (dir) => {
    const httpFile = join(dir, "api.http");
    await writeFile(
      httpFile,
      `### Users
# @name users
GET /users
`
    );

    await withMockFetch(
      () => new Response("{}", { status: 200 }),
      async (calls) => {
        const fn = createRequest({
          file: httpFile,
          name: "users",
          baseUrl: "https://api.example.com/",
        });
        await fn();

        assert.equal(calls[0]!.url, "https://api.example.com/users");
      }
    );
  });
});
