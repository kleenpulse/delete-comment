# Classification rubric

Every comment gets exactly one of four labels. Every comment gets deleted. The label only decides what else happens.

| Label | Test | Action |
|---|---|---|
| Tautology | The code next to it already says this: names, types, obvious behaviour. A JSDoc that restates the function name. | Delete. |
| Excuse | It lets a hack or a known bug sit there: "for now", "until X", "close enough", "workaround", a parked `BUG:` note, a bare `eslint-disable` with no reason, an `as unknown as` cast explained away. | Delete, and file one issue per distinct hack. |
| Stale | It names code, files, symbols, numbers or history that are gone or different. | Delete. |
| Decision Record | It is the only record of a non-obvious why: a constraint, a trade-off, a security rule, a provider or browser quirk, a number picked on purpose. | Move into an ADR, then delete. |

## Rules for hard calls

1. **Stale is a checkable claim.** Before you call a comment Stale, prove it with `git grep`, `git log -L` or by reading the code, and write the evidence down. No evidence, no Stale label.
2. **The "fix it back into a bug" test.** If deleting the comment would make a careful maintainer "fix" the code back into a bug, it is a Decision Record.
3. **Don't upgrade to save a comment.** A Decision Record must be non-obvious. "Sort ascending" above a sort is a Tautology even if it feels helpful.
4. **Merge decisions, not files.** Several comments, even across files, that record the same decision share one `adr_topic` and become one ADR. Aim for ADRs that each name one real decision. Collect the genuinely tiny ones into a single "small decisions" ADR with one section each.
5. **A Decision Record can carry a stale detail.** Keep the decision and drop the drifted detail (a wrong line number, an old version, a caller list that has grown). Check the current code and write the ADR from that.
6. **Known bugs are Excuses.** A `BUG:` note above a `test.todo` is a bug report living in a comment. Its issue should say "turn the `test.todo` into a real test" as part of the fix.
7. **Directives are not comments.** `eslint-disable … -- reason`, `@ts-expect-error`, `/// <reference>`, `#__PURE__` and bundler magic comments stay. A bare `eslint-disable` with no reason is an Excuse.

## Worked examples (Raven, lib/mail, 2026-11)

**Tautology**
```ts
/** Whether the sanitized HTML would fetch anything remote (images, CSS). */
export function hasRemoteContent(html: string): boolean {
```
The name already says it.

**Decision Record** (became ADR 0002)
```ts
/**
 * Output renders inside a sandboxed, script-less iframe with a CSP, so
 * presentational markup (classes, inline styles, <style>) is kept for fidelity;
 * scripts, handlers, forms and embeds are still stripped.
 */
```
Without it, someone "hardens" the sanitizer and breaks every newsletter.

**Decision Record** (became ADR 0004)
```ts
// Bytes per FETCH. Each window is one round trip to the mail server, and parts arrive
// base64-encoded (about 1.37x larger), so imapflow's 64 KB default spent ~64 round
// trips on a 3 MB photo. 1 MB keeps most previews to one or two.
```
A number picked on purpose, with the measurement behind it.

**Excuse** (became an issue)
```ts
/** Sum of attachment part sizes (transfer-encoded; close enough for storage stats). */
```
"Close enough" means base64 parts count about a third too big. The fix is to scale by transfer encoding.

**Excuse** (became an issue)
```ts
// BUG: the Sent/Trash patterns aren't anchored at a word start …
test.todo("BUG: 'Unsent' is Drafts; 'Consent' / 'Cabin' have no role", …
```

**Stale**
```ts
// The dashboard reads 30 days; that slice is the ≈350–450 message mailbox it sees.
expect(month).toBeLessThanOrEqual(480);
```
`git log -L` showed the bound has been 480 since the first commit. The range never matched.

## Ledger row shape

```json
{
  "file": "lib/mail/x.ts",
  "line": 12,
  "text": "<the comment, verbatim>",
  "category": "Tautology | Excuse | Stale | Decision Record",
  "reason": "<one sentence; Stale rows carry the grep evidence>",
  "adr_topic": "<Decision Record only: kebab-case decision slug>",
  "issue_title": "<Excuse only: imperative, under 80 chars>",
  "fix": "<Excuse only: one or two sentences>"
}
```
