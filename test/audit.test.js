import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { audit } from "../cli.js";
function scan(t, files) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "audit-"));
  t.after(() => fs.rmSync(d, { recursive: true }));
  for (const [f, txt] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true });
    fs.writeFileSync(path.join(d, f), txt);
  }
  return audit(d);
}
const pkg = '{"scripts":{"test":"exit 1"},"packageManager":"pnpm@10"}';
test("closest package, no execution", (t) =>
  assert.deepEqual(
    scan(t, {
      "package.json": pkg,
      "AGENTS.md": "`pnpm test`",
      "ui/package.json": "{}",
      "ui/CLAUDE.md": "`pnpm test`",
    }).findings.map((f) => f.code),
    ["missing-script"],
  ));
test("mixed directions reference both guides", (t) =>
  assert.deepEqual(
    scan(t, {
      "package.json": pkg,
      "AGENTS.md": "`pnpm test`",
      "CLAUDE.md": "`npm test`",
    }).findings.map((f) => f.code),
    ["manager", "conflict"],
  ));
test("links, ignored directories and line numbers", (t) =>
  assert.deepEqual(
    scan(t, {
      "AGENTS.md": "[ok](#local)\n[bad](doc.md)\n[no](../readme)",
      "node_modules/AGENTS.md": "[hidden](broken)",
    }).findings.map((f) => f.line),
    [2, 3],
  ));
test("fenced commands and chaining", (t) =>
  assert.equal(
    scan(t, {
      "package.json": pkg,
      "AGENTS.md": "```sh\npnpm test && pnpm run build\n```",
    }).findings[0].line,
    2,
  ));
test("empty tree", (t) =>
  assert.equal(scan(t, {}).findings[0].code, "no-guides"));
test("conflicting lockfile", (t) =>
  assert.equal(
    scan(t, {
      "package.json": pkg,
      "package-lock.json": "{}",
      "AGENTS.md": "hello",
    }).findings[0].code,
    "lock-conflict",
  ));
