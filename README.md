# AgentAudit

Find stale setup advice before a contributor or coding agent follows it. AgentAudit maps each AGENTS.md, CLAUDE.md and GEMINI.md to its nearest package.json and checks script names, package managers and relative links. It has no runtime dependencies and never runs instructions from the files.

**v0.1.0 · Developer preview · MIT · Node.js 24.11+**

## Try it locally

```sh
git clone https://github.com/rhfardin/agentaudit.git
cd agentaudit
npm ci
npm test
node cli.js .
node cli.js . --guide
```

The bundled [guide](AGENTS.md) should pass. To audit another checkout, run `node cli.js /path/to/repo --json`. Use `node cli.js /path/to/repo --guide > orientation.md` for a Markdown inventory of packages, scripts, instructions and findings.

## What a finding means

Suppose `apps/web/AGENTS.md` says to run `pnpm run verify`. A script named `verify` only exists at the root. If the web package has its own manifest, the result looks like this.

```text
apps/web/AGENTS.md:3 [missing-script] verify is absent in apps/web/package.json
```

Check the working directory before changing the instructions. A manager mismatch uses the packageManager field, a recognized lockfile or an inherited manager. Conflicting guidance for the same package points back to the first guide. Links are checked relative to their document. Generated directories and directory symlinks are skipped.

## Scope

The command parser reads inline code and fenced blocks for npm, pnpm, Yarn and Bun. It recognizes common script invocations and simple chains. It does not simulate shell state, resolve workspace selectors or infer contradictions in natural language. Scripts are checked for existence only. The Markdown link scanner covers simple local links and skips fragment checks.

Exit codes are 0 for a clean audit or generated guide, 1 for findings including an empty tree, and 2 for input errors.

## Related projects

[agnix](https://github.com/agent-sh/agnix) offers editor integrations and broad configuration linting. [agentlint](https://github.com/agentlint/agentlint) scores repository readiness. AgentAudit focuses on a concrete question for a monorepo review. Does the command in this guide exist in the package where a contributor would try it?

## GitHub Actions

Run this job on a Linux runner. The composite action installs its own dependencies and runs the check on your checkout. Pin the action to a reviewed commit for sensitive projects.

```yaml
name: AgentAudit
on: [pull_request]
permissions:
  contents: read
jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          persist-credentials: false
      - uses: rhfardin/agentaudit@v0.1.0
```

## Contributing

Add a fixture for a workspace selector such as pnpm --filter web test and resolve it against a named local package. See [the contribution guide](CONTRIBUTING.md) and [MIT license](LICENSE).

## Checking a guide with spaces in a path

Write `[Setup](<My Docs/setup.md#start>)` in an instruction file. The checker resolves the file relative to that guide and ignores the fragment. It also handles longer outer Markdown fences and recognizes both `bun.lock` and the older `bun.lockb` when checking package manager instructions.

An `unclosed-fence` finding identifies the opening line of an unfinished backtick or tilde block. Close it with the same character repeated at least as many times.
