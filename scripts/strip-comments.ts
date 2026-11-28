#!/usr/bin/env bun
import { execFileSync } from "node:child_process";
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, relative } from "node:path";
import type * as TS from "typescript";

function loadCompiler(): typeof TS {
	const load = createRequire(join(process.cwd(), "package.json"));
	for (const name of ["typescript", "@typescript/typescript6"]) {
		try {
			const mod = load(name);
			if (typeof mod.createSourceFile === "function") return mod;
		} catch {}
	}
	console.error(
		"strip-comments: no TypeScript compiler API found from this folder.\n" +
			"TypeScript 7 and later do not ship it in the typescript package.\n" +
			"Install the one that does, next to it: bun add -d @typescript/typescript6",
	);
	process.exit(2);
}

const ts = loadCompiler();

const EXT = /\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;

const ANY_DIRECTIVE =
	/^\s*(?:eslint-disable(?:-next-line|-line)?(?:\s|$)|eslint-enable(?:\s|$)|@ts-(?:expect-error|ignore|nocheck|check)\b|[#@]__PURE__|webpack[A-Z]|turbopack[A-Z]|\/\s*<reference\s)/;
const BLOCK_DIRECTIVE = /^\s*(?:eslint\s+[\w@/-]+\s*:|globals?\s+\w|exported\s+\w)/;

export function isDirective(text: string): boolean {
	const block = text.startsWith("/*");
	const value = block ? text.slice(2, -2) : text.slice(2);
	return ANY_DIRECTIVE.test(value) || (block && BLOCK_DIRECTIVE.test(value));
}

type Unit = { start: number; end: number; comments: number };

function scriptKind(file: string): TS.ScriptKind {
	if (/\.tsx$/.test(file)) return ts.ScriptKind.TSX;
	if (/\.(?:jsx|js|mjs|cjs)$/.test(file)) return ts.ScriptKind.JSX;
	return ts.ScriptKind.TS;
}

function parse(file: string, text: string): TS.SourceFile {
	return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, scriptKind(file));
}

function isJsDoc(node: TS.Node): boolean {
	return node.kind >= ts.SyntaxKind.FirstJSDocNode && node.kind <= ts.SyntaxKind.LastJSDocNode;
}

function isEmptyJsxExpression(node: TS.Node): node is TS.JsxExpression {
	return ts.isJsxExpression(node) && !node.expression && !node.dotDotDotToken;
}

function collect(sf: TS.SourceFile): { units: Unit[]; skipped: string[] } {
	const text = sf.text;
	const seen = new Map<number, TS.CommentRange>();
	const jsx: TS.JsxExpression[] = [];
	const add = (ranges: TS.CommentRange[] | undefined) => {
		for (const r of ranges ?? []) seen.set(r.pos, r);
	};
	const visit = (node: TS.Node) => {
		if (isJsDoc(node)) return;
		if (isEmptyJsxExpression(node)) jsx.push(node);
		add(ts.getLeadingCommentRanges(text, node.getFullStart()));
		add(ts.getTrailingCommentRanges(text, node.getEnd()));
		for (const child of node.getChildren(sf)) visit(child);
	};
	add(ts.getLeadingCommentRanges(text, 0));
	visit(sf);

	const comments = [...seen.values()]
		.filter((r) => !isDirective(text.slice(r.pos, r.end)))
		.sort((a, b) => a.pos - b.pos);

	const units: Unit[] = [];
	const skipped: string[] = [];
	const inJsx = new Set<number>();
	for (const expr of jsx) {
		const start = expr.getStart(sf);
		const inner = comments.filter((c) => c.pos > start && c.end < expr.end);
		const directives = [...seen.values()].some(
			(r) => r.pos > start && r.end < expr.end && isDirective(text.slice(r.pos, r.end)),
		);
		if (!inner.length || directives) continue;
		for (const c of inner) inJsx.add(c.pos);
		units.push({ start, end: expr.end, comments: inner.length });
	}
	for (const c of comments) {
		if (!inJsx.has(c.pos)) units.push({ start: c.pos, end: c.end, comments: 1 });
	}
	units.sort((a, b) => a.start - b.start);
	return { units, skipped };
}

function lineStart(text: string, pos: number): number {
	return text.lastIndexOf("\n", pos - 1) + 1;
}

function lineEnd(text: string, pos: number): number {
	const n = text.indexOf("\n", pos);
	return n === -1 ? text.length : n;
}

type Edit = { start: number; end: number; fullLine: boolean };

function plan(text: string, units: Unit[], skipped: string[], file: string): Edit[] {
	const edits: Edit[] = [];
	for (const u of units) {
		const ls = lineStart(text, u.start);
		const le = lineEnd(text, u.end);
		const before = text.slice(ls, u.start);
		const after = text.slice(u.end, le);
		if (!before.trim() && !after.trim()) {
			edits.push({ start: ls, end: le < text.length ? le + 1 : le, fullLine: true });
			continue;
		}
		if (text.slice(u.start, u.end).includes("\n")) {
			const line = text.slice(0, u.start).split("\n").length;
			skipped.push(`${file}:${line} multi-line comment shares a line with code; remove it by hand`);
			continue;
		}
		if (!after.trim()) {
			let s = u.start;
			while (s > ls && /[ \t]/.test(text[s - 1])) s--;
			edits.push({ start: s, end: u.end, fullLine: false });
		} else {
			let e = u.end;
			while (e < le && /[ \t]/.test(text[e])) e++;
			edits.push({ start: u.start, end: e, fullLine: false });
		}
	}
	return edits;
}

function apply(text: string, edits: Edit[]): string {
	const ordered = [...edits].sort((a, b) => a.start - b.start);
	let out = "";
	let cursor = 0;
	const seams: number[] = [];
	for (const e of ordered) {
		if (e.start < cursor) continue;
		out += text.slice(cursor, e.start);
		if (e.fullLine) seams.push(out.length);
		cursor = e.end;
	}
	out += text.slice(cursor);
	return tidy(out, seams);
}

const blank = (line: string | undefined) => line !== undefined && !line.trim();
const opens = (line: string | undefined) => line !== undefined && /[{([]\s*$|=>\s*$/.test(line);
const closes = (line: string | undefined) => line !== undefined && /^\s*[})\]]/.test(line);

function tidy(text: string, seams: number[]): string {
	const eol = text.includes("\r\n") ? "\r\n" : "\n";
	const lines = text.split("\n");
	const offsets: number[] = [];
	let at = 0;
	for (const line of lines) {
		offsets.push(at);
		at += line.length + 1;
	}
	const seamLines = new Set(seams.map((s) => offsets.indexOf(s)).filter((i) => i >= 0));
	const drop = new Set<number>();
	const prevKept = (i: number) => {
		for (let j = i - 1; j >= 0; j--) if (!drop.has(j)) return j;
		return -1;
	};
	for (const k of [...seamLines].sort((a, b) => a - b)) {
		const p = prevKept(k);
		const prev = p >= 0 ? lines[p] : undefined;
		const cur = lines[k];
		if (blank(cur) && (p < 0 || blank(prev) || opens(prev))) drop.add(k);
		else if (p >= 0 && blank(prev) && closes(cur)) drop.add(p);
	}
	const kept = lines.filter((_, i) => !drop.has(i));
	while (kept.length > 1 && blank(kept[0])) kept.shift();
	return kept.join("\n").replace(/\r?\n/g, eol);
}

function tokens(sf: TS.SourceFile): string[] {
	const out: string[] = [];
	const visit = (node: TS.Node) => {
		if (isJsDoc(node) || isEmptyJsxExpression(node)) return;
		if (ts.isJsxText(node)) {
			const t = node.text.replace(/\s+/g, " ").trim();
			if (t) out.push(t);
			return;
		}
		const children = node.getChildren(sf);
		if (!children.length) {
			const t = node.getText(sf);
			if (t) out.push(t);
			return;
		}
		for (const child of children) visit(child);
	};
	visit(sf);
	return out;
}

function parseErrors(sf: TS.SourceFile): number {
	return ((sf as unknown as { parseDiagnostics?: unknown[] }).parseDiagnostics ?? []).length;
}

type Report = {
	file: string;
	comments: number;
	linesBefore: number;
	linesAfter: number;
	verified: boolean;
	problem?: string;
};

function strip(file: string, dry: boolean, skipped: string[]): Report {
	const text = readFileSync(file, "utf8");
	const sf = parse(file, text);
	const { units, skipped: s } = collect(sf);
	skipped.push(...s);
	const edits = plan(text, units, skipped, file);
	const next = edits.length ? apply(text, edits) : text;
	const after = parse(file, next);
	const a = tokens(sf);
	const b = tokens(after);
	let problem: string | undefined;
	if (parseErrors(after) > parseErrors(sf)) problem = "new parse errors";
	else if (a.length !== b.length || a.some((t, i) => t !== b[i])) {
		const i = a.findIndex((t, j) => t !== b[j]);
		problem = `token stream changed at token ${i}: ${JSON.stringify(a[i])} -> ${JSON.stringify(b[i])}`;
	}
	if (!dry && !problem && next !== text) writeFileSync(file, next);
	const count = (t: string) => t.split("\n").length - (t.endsWith("\n") ? 1 : 0);
	return {
		file,
		comments: units.reduce((n, u) => n + u.comments, 0),
		linesBefore: count(text),
		linesAfter: count(next),
		verified: !problem,
		problem,
	};
}

function expand(paths: string[], ignore: string[]): string[] {
	const files = new Set<string>();
	for (const p of paths) {
		const isDir = statSync(p).isDirectory();
		const listed = isDir
			? execFileSync("git", ["ls-files", "--", p], { encoding: "utf8" }).split("\n").filter(Boolean)
			: [p];
		for (const f of listed) {
			const rel = relative(process.cwd(), f).replaceAll("\\", "/");
			if (EXT.test(rel) && !ignore.some((i) => rel.startsWith(i))) files.add(rel);
		}
	}
	return [...files].sort();
}

function main() {
	const args = process.argv.slice(2);
	const usage = "usage: bun strip-comments.ts [--dry|--dry-run] [--json] [--ignore <prefix>]... <file|dir>...";
	let dry = false;
	let json = false;
	const ignore: string[] = [];
	const paths: string[] = [];
	for (let i = 0; i < args.length; i++) {
		const arg = args[i];
		if (arg === "--dry" || arg === "--dry-run") dry = true;
		else if (arg === "--json") json = true;
		else if (arg === "--ignore") {
			const prefix = args[++i];
			if (prefix === undefined) {
				console.error(`--ignore needs a prefix\n${usage}`);
				process.exit(2);
			}
			ignore.push(prefix);
		} else if (arg.startsWith("-")) {
			console.error(`unknown flag: ${arg}\n${usage}`);
			process.exit(2);
		} else paths.push(arg);
	}
	if (!paths.length) {
		console.error(usage);
		process.exit(2);
	}
	const skipped: string[] = [];
	const reports = expand(paths, ignore).map((f) => strip(f, dry, skipped));
	const touched = reports.filter((r) => r.comments);
	const failed = reports.filter((r) => !r.verified);
	const shed = touched.reduce((n, r) => n + r.linesBefore - r.linesAfter, 0);
	const comments = touched.reduce((n, r) => n + r.comments, 0);
	if (json) {
		console.log(JSON.stringify({ comments, shed, files: touched, skipped }, null, 2));
	} else {
		for (const r of failed) console.log(`FAIL ${r.file}: ${r.problem}`);
		for (const s of skipped) console.log(`SKIP ${s}`);
		console.log(
			`${dry ? "would strip" : "stripped"} ${comments} comments from ${touched.length} files, ` +
				`${shed} lines shed, ${failed.length} failed verification`,
		);
	}
	if (failed.length || skipped.length) process.exit(1);
}

main();
