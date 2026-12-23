import { test } from "node:test";
import assert from "node:assert/strict";
import { jsonToTsType } from "../src/typer.js";

test("primitives", () => {
  assert.equal(jsonToTsType("hello"), "string");
  assert.equal(jsonToTsType(42), "number");
  assert.equal(jsonToTsType(true), "boolean");
  assert.equal(jsonToTsType(null), "null");
});

test("arrays", () => {
  assert.equal(jsonToTsType([1, 2, 3]), "number[]");
  assert.equal(jsonToTsType([1, "a"]), "(number | string)[]");
  assert.equal(jsonToTsType([]), "unknown[]");
});

test("object", () => {
  assert.equal(
    jsonToTsType({ id: 1, name: "Alice" }),
    `{\n  id: number;\n  name: string;\n}`
  );
});

test("nested", () => {
  assert.equal(
    jsonToTsType({ user: { id: 1 } }),
    `{\n  user: {\n    id: number;\n  };\n}`
  );
});

test("object with quoted keys", () => {
  assert.equal(
    jsonToTsType({ "foo-bar": 1 }),
    `{\n  "foo-bar": number;\n}`
  );
});

test("empty object", () => {
  assert.equal(jsonToTsType({}), "{}");
});