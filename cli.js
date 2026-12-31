#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";

const names = ["AGENTS.md", "CLAUDE.md", "GEMINI.md"];
const skip = new Set([
  ".git",
  "node_modules",
  "dist",
  "build",
  ".next",
  "vendor",
  ".wrangler",
  "coverage",
]);
export function audit(root) {
  root = fs.realpathSync(root);
  const findings = [],
    scopes = [],
    packages = new Map(),
    instructions = [];
  const rel = (f) => path.relative(root, f) || ".";
  const inside = (f) => f === root || f.startsWith(root + path.sep);
  function walk(dir, inherited) {
    const files = fs
      .readdirSync(dir, { withFileTypes: true })
      .sort((a, b) => a.name.localeCompare(b.name));
    const has = (n) => files.some((f) => f.isFile() && f.name === n);
    const manifest = path.join(dir, "package.json");
    let pkg = inherited;
    const locks = [
      ["pnpm-lock.yaml", "pnpm"],
      ["package-lock.json", "npm"],
      ["yarn.lock", "yarn"],
      ["bun.lock", "bun"],
      ["bun.lockb", "bun"],
    ].filter(([n]) => has(n));
    if (has("package.json")) {
      const meta = JSON.parse(fs.readFileSync(manifest, "utf8"));
      const manager =
        meta.packageManager?.split("@")[0] ||
        locks[0]?.[1] ||
        inherited?.manager;
      pkg = {
        dir: rel(dir),
        manager,
        scripts: Object.keys(meta.scripts || {}).sort(),
      };
      packages.set(dir, pkg);
      if (locks.some((l) => l[1] !== manager))
        findings.push({
          file: rel(manifest),
          line: 1,
          code: "lock-conflict",
          message: "Lockfiles disagree with the selected package manager.",
        });
    }
    for (const n of names)
      if (has(n)) instructions.push({ file: path.join(dir, n), dir, pkg });
    for (const f of files)
      if (f.isDirectory() && !skip.has(f.name))
        walk(path.join(dir, f.name), pkg);
  }
  walk(root);
  const managers = new Map();
  for (const { file, dir, pkg } of instructions) {
    const at = rel(file),
      lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
    const commands = [];
    scopes.push({ file: at, package: pkg?.dir ?? null, commands });
    let fence = null;
    let openingLine;
    for (const [i, line] of lines.entries()) {
      const note = (code, message) =>
        findings.push({ file: at, line: i + 1, code, message });
      const marker = line.match(/^\s*(`{3,}|~{3,})(.*)$/);
      if (marker) {
        const [, run, tail] = marker;
        if (!fence) {
          fence = run;
          openingLine = i + 1;
        }
        else if (run.startsWith(fence) && !tail.trim()) fence = null;
        continue;
      }
      if (!fence)
        for (const [, raw] of line.matchAll(
          /\]\((<[^>\r\n]+>|[^\s)]+)(?:\s+"[^"]*")?\)/g,
        )) {
          const href = raw.startsWith("<") ? raw.slice(1, -1) : raw;
          if (/^(?:[a-z]+:|#|\/)/i.test(href)) continue;
          let target;
          try {
            target = path.resolve(
              dir,
              decodeURIComponent(href.split(/[?#]/)[0]),
            );
          } catch {
            note("bad-url", "Invalid link encoding");
            continue;
          }
          if (!inside(target)) {
            note("outside", "Link points outside checkout");
            continue;
          }
          if (!fs.existsSync(target)) {
            note("missing-link", "Missing local file " + rel(target));
            continue;
          }
          if (!inside(fs.realpathSync(target)))
            note("outside", "Linked file resolves outside checkout");
        }
      const snippets = fence
        ? [line]
        : [...line.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
      for (const snippet of snippets)
        for (const part of snippet.split(/\s*(?:&&|\|\||;)\s*/)) {
          const match = part
            .trim()
            .match(
              /^(?:\$\s+)?(npm|pnpm|yarn|bun)\s+(?:(run(?:-script)?)\s+)?([\w:.-]+)(?:\s|$)/,
            );
          if (!match) continue;
          const [, manager, run, script] = match;
          if (
            script.startsWith("-") ||
            (!run &&
              [
                "install",
                "i",
                "ci",
                "add",
                "dlx",
                "exec",
                "init",
                "create",
                "update",
                "remove",
                "audit",
                "link",
                "publish",
                "config",
                "run",
                "why",
                "list",
                "version",
              ].includes(script))
          )
            continue;
          if (
            manager === "npm" &&
            !run &&
            !["test", "start", "stop", "restart"].includes(script)
          )
            continue;
          commands.push({ manager, script, line: i + 1 });
          if (!pkg) {
            note("no-package", "No parent package.json for " + script);
            continue;
          }
          if (!pkg.scripts.includes(script))
            note(
              "missing-script",
              script + " is absent in " + pkg.dir + "/package.json",
            );
          if (pkg.manager && manager !== pkg.manager)
            note(
              "manager",
              "Expected " +
                pkg.manager +
                " for " +
                pkg.dir +
                ", found " +
                manager,
            );
          const prior = managers.get(pkg.dir);
          if (prior && prior.manager !== manager)
            note(
              "conflict",
              "Different manager in " + prior.file + ":" + prior.line,
            );
          else if (!prior)
            managers.set(pkg.dir, { manager, file: at, line: i + 1 });
        }
    }
    if (fence)
      findings.push({
        file: at,
        line: openingLine,
        code: "unclosed-fence",
        message: "Close the code fence so later instructions render as Markdown.",
      });
  }
  if (!scopes.length)
    findings.push({
      file: ".",
      line: 1,
      code: "no-guides",
      message: "No instruction files found",
    });
  return { scopes, packages: [...packages.values()], findings };
}
function manual(report) {
  const safe = (x) => String(x).replace(/[^\w.:/@-]/g, "_");
  return [
    "# Repository orientation",
    "",
    ...report.packages.flatMap((p) => [
      "## " + safe(p.dir),
      "",
      "Package manager: " + safe(p.manager || "unspecified"),
      "",
      "Available package scripts: " +
        (p.scripts.map((s) => "`" + safe(s) + "`").join(", ") || "none"),
      "",
    ]),
    "## Instruction files",
    ...report.scopes.map(
      (s) => "- " + safe(s.file) + " → " + safe(s.package ?? "no package"),
    ),
    "",
    "## Review before running",
    ...report.findings.map(
      (f) => "- " + safe(f.file) + ":" + f.line + " • " + f.code,
    ),
  ].join("\n");
}
if (import.meta.main) {
  try {
    const {
      values: v,
      positionals: [dir = "."],
    } = parseArgs({
      allowPositionals: true,
      options: {
        json: { type: "boolean" },
        guide: { type: "boolean" },
        help: { type: "boolean" },
      },
    });
    if (v.help) console.log("agentaudit [directory] [--json | --guide]");
    else {
      const report = audit(dir);
      if (v.json) console.log(JSON.stringify(report, null, 2));
      else if (v.guide) console.log(manual(report));
      else {
        for (const f of report.findings)
          console.log(f.file + ":" + f.line + " [" + f.code + "] " + f.message);
        console.log(
          report.scopes.length +
            " guides • " +
            report.packages.length +
            " packages • " +
            report.findings.length +
            " findings",
        );
      }
      if (report.findings.length && !v.guide) process.exitCode = 1;
    }
  } catch {
    console.error(
      "Cannot audit. Check the directory, package.json files and arguments.",
    );
    process.exitCode = 2;
  }
}
