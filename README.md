# delete-comment

Put every code comment on trial, save what matters, delete the rest, and keep them banned with a lint ratchet.

## Install

```bash
npx skills add kleenpulse/delete-comment
```

Works with Claude Code, Codex, Cursor, Copilot, and anything else that reads `SKILL.md`.

## Why this one

"Delete the comments" by regex breaks code and loses real reasons. This skill reads each comment and decides what it is. Decision records become ADRs, excuses for hacks become issues, and noise goes. A TypeScript-AST codemod then strips the comments and proves the token stream did not change. ESLint's own bulk suppressions hold the leftovers, so you can clear one folder per PR and the count can only go down.

## What it does

- Classifies each comment as Tautology, Excuse, Stale or Decision Record, with evidence for Stale
- Writes one ADR per real decision in `docs/adr/`, with an index by file path
- Drafts one issue per hack, and files them only after you say yes
- Strips comments with `scripts/strip-comments.ts` and checks every file token by token
- Sets up a `local/no-comments` ESLint rule with a directive allowlist and a ratchet (`eslint-suppressions.json` + `--prune-suppressions`)
- Estimates lines shed with `--dry`

## What it refuses to do

- Touch vendored or copied code
- Strip comments by regex, or write a file whose tokens changed
- Raise a suppression count or edit the suppressions file by hand
- File public issues without your approval
- Call a comment stale without proof

## Usage

- "/delete-comment lib/kage"
- "Set up the no-comments rule with a ratchet"
- "How many lines would we shed by deleting all comments?"
- "Move the decision comments in components/mail into ADRs"

## Files

- `SKILL.md`: the method
- `references/rubric.md`: the four categories, hard calls, and worked examples
- `references/no-comments.mjs`, `no-comments.d.mts`, `no-comments.test.ts`: the ESLint rule, its types, and its tests
- `references/adr-template.md`: the ADR template
- `scripts/strip-comments.ts`: the codemod (`--dry`, `--json`, `--ignore <prefix>`)

## License

MIT
