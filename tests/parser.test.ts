import { test } from "node:test";
import assert from "node:assert/strict";
import { parseHttpFile } from "../src/parser.js";

test("parses a simple GET request", () => {
  const parsed = parseHttpFile(`### Get user
GET https://api.example.com/users
`);
  assert.equal(parsed.requests.length, 1);
  assert.equal(parsed.requests[0]!.method, "GET");
  assert.equal(parsed.requests[0]!.url, "https://api.example.com/users");
});

test("parses headers", () => {
  const parsed = parseHttpFile(`### Get user
GET https://api.example.com/users
Accept: application/json
Authorization: Bearer token
`);
  assert.equal(parsed.requests[0]!.headers["Accept"], "application/json");
  assert.equal(parsed.requests[0]!.headers["Authorization"], "Bearer token");
});

test("parses file variables and extracts url variables", () => {
  const parsed = parseHttpFile(`@baseUrl = https://api.example.com
@id = 42

### Get user
GET {{baseUrl}}/users/{{id}}
`);
  assert.equal(parsed.variables.baseUrl, "https://api.example.com");
  assert.equal(parsed.variables.id, "42");
  assert.deepEqual(parsed.requests[0]!.variables.sort(), ["baseUrl", "id"]);
});

test("parses named request via # @name", () => {
  const parsed = parseHttpFile(`###
# @name getUser
GET https://api.example.com/users
`);
  assert.equal(parsed.requests[0]!.name, "getUser");
});

test("parses body", () => {
  const parsed = parseHttpFile(`### Create user
POST https://api.example.com/users
Content-Type: application/json

{
  "name": "Ben"
}
`);
  assert.equal(parsed.requests[0]!.method, "POST");
  assert.equal(parsed.requests[0]!.body, `{\n  "name": "Ben"\n}`);
});

test("parses multiple requests", () => {
  const parsed = parseHttpFile(`### Get user
GET https://api.example.com/users/1

### List users
GET https://api.example.com/users
`);
  assert.equal(parsed.requests.length, 2);
  assert.equal(parsed.requests[0]!.name, "get_user");
  assert.equal(parsed.requests[1]!.name, "list_users");
});