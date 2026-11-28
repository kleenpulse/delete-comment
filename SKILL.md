---
name: delete-comment
description: Put every code comment in a JS/TS repo (or one area of it) on trial and delete it. Tautologies and stale comments are deleted. Excuses that let a hack slide are deleted and filed as issues. Decision records are moved into ADRs in docs/adr first. Then the comments stay banned by a local ESLint rule whose bulk-suppressions file works as a ratchet, so the count can only go down. Ships a codemod that strips comments from the TypeScript AST and proves the token stream did not change. Use when the user says "/delete-comment", "delete the comments in <area>", "purge comments", "ban comments", "move comments into ADRs", "comments to ADRs", "classify these comments", "comment ratchet", "next comment area", "set up the no-comments rule", or "how many lines would we shed by deleting comments".
license: MIT
---

# Delete Comment: Every Comment Stands Trial, Then Goes

This skill makes the agent read each comment in an area, sort it into one of four kinds, act on that kind, delete it, and lock the result in with a lint ratchet. It is for repos that want the "why" in reviewed documents (ADRs) and hacks in an issue tracker, not in comments that drift.

## When to Use

- "/delete-comment", "/delete-comment lib/kage", "do the next comment area"
- "Ban comments", "set up the no-comments lint rule", "add a comment ratchet"
- "Move our decision comments into ADRs", "classify every comment"
- "How many lines would we shed by deleting comments?" (run the dry run only)

**Do not use for:** vendored or copied code (shadcn `components/ui`, code copied from another repo). Its comments belong upstream. Don't use it for non-JS/TS files either (CSS, YAML, shell): the rule and the codemod only cover JS/TS. And don't use it on a repo whose owner hasn't agreed to ban comments. Ask first.

## Core Principle

**Every comment gets deleted. The category only decides what is saved first.** A decision goes to an ADR, a hack goes to an issue, and noise just goes. Nothing is kept "for now". Leftovers are held by the ratchet, not by exceptions.

## Rules

1. Classify with [references/rubric.md](references/rubric.md). Stale needs evidence (grep, `git log -L`). Decision Records must pass the "fix it back into a bug" test.
2. One area per PR (a folder such as `lib/mail`). Prune the suppressions file in the same PR.
3. Excuses are filed as public issues. **Show the user the list of issues and get a yes before you create them.**
4. Write ADRs from the current code, not from the comment alone. Check every number and name the ADR repeats.
5. Strip only with `scripts/strip-comments.ts`. It refuses to write a file whose token stream changed. Never strip by regex.
6. Never edit `eslint-suppressions.json` by hand, and never raise a count. Only `--suppress-rule` (once, at setup) and `--prune-suppressions` touch it.
7. Write ADR prose in plain English. If a `use-simple-english` skill is installed, use it.
8. Use the repo's own package manager and runner. Examples here use Bun.

## What to Keep (Untouchables)

- Tool directives: `eslint-disable … -- reason`, `eslint-enable`, block `eslint rule: …`, block `global` / `exported`, `@ts-expect-error`, `@ts-ignore`, `@ts-nocheck`, `@ts-check`, `#__PURE__` / `@__PURE__`, `webpack*` / `turbopack*` magic comments, `/// <reference>`, shebangs.
- `//` and `/*` inside strings, template literals, regexes and JSX text. These are not comments, and the AST knows that.
- Vendored folders listed in the rule's `ignores`.
- Code. The codemod only removes comment trivia, and verify mode proves it.

## Method

### First time in a repo: setup (its own PR, or the first area's PR)

1. Confirm the scope with the user: which folders the rule covers, and which are vendored and ignored.
2. Copy `references/no-comments.mjs`, `references/no-comments.d.mts` and `references/no-comments.test.ts` into `lint/` at the repo root. The `.d.mts` gives the rule real types, so there's no JSDoc and no cast.
3. Add a block to `eslint.config.mjs`:
   ```js
   import local from "./lint/no-comments.mjs";
   // …
   {
     files: ["**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}"],
     ignores: ["components/ui/**"],
     plugins: { local },
     rules: { "local/no-comments": "error" },
   },
   ```
   Make sure every gitignored folder ESLint might see locally is in `globalIgnores`, such as build output and generated media. If it isn't, local suppressions name files CI never sees.
4. Lint must be clean apart from the new rule. Then seed the ratchet: `bun run lint --suppress-rule local/no-comments`. This writes `eslint-suppressions.json`. Commit it.
5. Add `"lint:prune": "eslint --prune-suppressions"` to `package.json`. CI keeps running plain `lint`. ESLint 9.24+ fails it both when a file gains a comment and when a fixed one isn't pruned.
6. Scaffold `docs/adr/`: `README.md` (how to find and write ADRs, plus an index with an **Applies to** column), `0000-template.md` (from `references/adr-template.md`), and `0001-no-code-comments.md` (the ban, the allowlist, the ratchet, the exemptions).
7. Estimate the payoff: `bun <skill>/scripts/strip-comments.ts --dry <folders…> --ignore <vendored/>`. It prints the comment count (it should equal the suppressions total) and the lines that would be shed. The script loads the TypeScript compiler API from the project it runs in: the `typescript` package up to version 6, or `@typescript/typescript6` when the project is on TypeScript 7, which no longer ships that API (`bun add -d @typescript/typescript6`).

### Each area (one PR)

1. **Inventory.** List the area's files, with counts from `eslint-suppressions.json`. Split them into batches of about 30 comments-heavy files.
2. **Classify.** One read-only agent per batch writes a JSON ledger (row shape in the rubric) to a scratch folder. Give each agent the rubric rules word for word. Have it extract comments with the TypeScript AST and cross-check with a grep, so no comment is missed.
3. **Review.** Read every Excuse and Stale row against the code yourself. Read Decision Records grouped by `adr_topic`. Merge topics into one ADR per real decision, and put the tiny ones in one "small decisions" ADR.
4. **Write ADRs.** Re-check every number and name against the code. Add each one to the index. Search the files for em dashes and filler words.
5. **Issues.** Draft one issue per distinct hack: title, `file:line`, the deleted comment quoted, what is wrong, the fix. Show the list to the user. After a yes, create the `tech-debt` label if it is missing (`gh label create tech-debt`), then `gh issue create` for each. Put the issue numbers into any ADR that mentions the gap.
6. **Strip.** `bun <skill>/scripts/strip-comments.ts <area>`. Every file must say verified. A `SKIP` line (a multi-line block comment sharing a line with code) means hand removal, keeping a newline where the comment had one.
7. **Ratchet.** `bun run lint` now fails with "suppressions left that do not occur anymore". Run `bun run lint:prune` and commit the smaller file.
8. **Check.** Lint, typecheck, the full test suite and the production build all pass. Read `git diff --stat`: only the area, the ADRs, and `eslint-suppressions.json` changed.
9. **PR.** Body: counts per category, ADRs written, issues filed, lines shed, suppressions before and after.

## Worked Example

**Before** (`lib/mail/imap.ts`):

```ts
// Gmail allows ~15 concurrent IMAP connections per account; stay well under.
const connections = createKeyedSemaphore(4);
```

**After:** the code line stays and the comment is gone. ADR `0005-imap-connection-budget.md` now says "each mailbox gets 4 connections (`createKeyedSemaphore(4)`), well under Gmail's limit of about 15". Its **Applies to** line lists `lib/mail/imap.ts`, so `git grep -n "lib/mail/imap.ts" -- docs/adr` finds it.

The decision moved to a reviewed document, and the code shrank by one line.

## Self-Check Before You Deliver

1. `bun run lint` exits 0, and the area has no entries left in `eslint-suppressions.json`.
2. The suppressions total went down by exactly the number of comments stripped.
3. The strip run printed `0 failed verification` and no `SKIP` lines (or each skip was removed by hand).
4. Every Decision Record row maps to an ADR section. Every Excuse row maps to an issue the user approved. Every Stale row has evidence.
5. `git grep -c "—" -- docs/adr` finds nothing.
6. Typecheck, tests and the build pass.
7. Nothing in a vendored folder changed.
