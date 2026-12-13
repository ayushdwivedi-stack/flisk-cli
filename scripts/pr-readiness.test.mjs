// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import assert from "node:assert/strict";
import test from "node:test";
import { evaluate, evidenceOf, render, SUMMARY_CHECK, testsReasonOf, dodItems, fromGraphql, linkedRefs } from "./pr-readiness.mjs";

const run = (name, conclusion = "SUCCESS", status = "COMPLETED") => ({ name, conclusion, status });
const ready = () => ({
	mergeable: "MERGEABLE",
	isDraft: false,
	body: "## Evidence\n\n`node --test` 3 passed\n",
	files: ["scripts/a.test.mjs"],
	commits: [{ oid: "abcdef012", message: "x\n\nSigned-off-by: A <a@example.com>", author: "A", parents: 1 }],
	checks: [run(SUMMARY_CHECK), run("🧪 Test")],
	unresolvedThreads: 0,
	changesRequested: false,
	approvals: 1,
	number: 9,
	repo: "o/r",
	issues: [{ number: 1, closes: true, items: [] }],
	external: [],
	duplicates: [],
	truncated: [],
});
const failing = (change) => evaluate({ ...ready(), ...change }).items.filter((i) => i.state !== "pass").map((i) => `${i.rule}:${i.state}`);

test("a complete pull request is ready", () => assert.equal(evaluate(ready()).ready, true));

test("each rule fails on its own", () => {
	const cases = [
		[{ isDraft: true }, "Not a draft:fail"],
		[{ unresolvedThreads: 1 }, "Review threads:fail"],
		[{ changesRequested: true }, "Change requests:fail"],
		[{ approvals: 0 }, "Approval:fail"],
		[{ files: ["README.md"] }, "Tests added or why not:fail"],
		[{ body: "no evidence" }, "Evidence:fail"],
		[{ commits: [{ oid: "1234567", message: "x", author: "A", parents: 1 }] }, "DCO sign-off:fail"],
		[{ issues: [] }, "Linked issue:fail"],
		[{ duplicates: [9] }, "No duplicate PR:fail"],
		[{ truncated: ["files"] }, "Complete data:fail"],
	];
	for (const [change, expected] of cases) assert.deepEqual(failing(change), [expected]);
});

test("checks: red, cancelled, running and missing are not ready", () => {
	for (const checks of [[run(SUMMARY_CHECK), run("🧪 Test", "FAILURE")], [run(SUMMARY_CHECK, "CANCELLED")], [run(SUMMARY_CHECK, "SKIPPED")]])
		assert.deepEqual(failing({ checks }), ["CI checks on this commit:fail"]);
	for (const checks of [[], [run(SUMMARY_CHECK), run("🧪 Test", null, "IN_PROGRESS")]])
		assert.deepEqual(failing({ checks }), ["CI checks on this commit:pending"]);
});

test("conflicts and unknown mergeability are not ready", () => {
	assert.deepEqual(failing({ mergeable: "CONFLICTING" }), ["No merge conflicts:fail"]);
	assert.deepEqual(failing({ mergeable: "UNKNOWN" }), ["No merge conflicts:pending"]);
});

const seven = ["a", "b", "c", "d", "e", "f", "g"];
const dod = (lines, closes = false) => {
	const pr = ready();
	return evaluate({ ...pr, body: `${pr.body}\n## Definition of done\n${lines.join("\n")}\n`, issues: [{ number: 464, closes, items: seven }] });
};
const later = (from) => seven.slice(from - 1).map((_, i) => `- #464.${i + from} later: after merge`);

test("pull request 513: related to an issue with 7 items and no lines is not ready", () => {
	const issueBody = `## Definition of done (DoD)\n${seven.map((t) => `- [ ] ${t}`).join("\n")}\n`;
	const page = { pageInfo: { hasNextPage: false }, nodes: [] };
	const p = { isDraft: false, body: "Related to #464.\nRelated to #460.\n", mergeable: "MERGEABLE", files: page, reviewThreads: page, commits: page, head: { nodes: [] }, latestOpinionatedReviews: page, closingIssuesReferences: page };
	const pr = fromGraphql({ data: { repository: { pullRequest: p } } }, 513, "o/r", (n) => ({ body: n === 464 ? issueBody : "text" }));
	const result = evaluate(pr);
	const item = result.items.find((i) => i.rule === "Definition of done");
	assert.equal(item.state, "fail");
	assert.match(item.detail, /#464: 0 of 7 done, 7 without a valid line/);
	assert.match(render(result, "x"), /- #464 item 7: `g`/);
});

test("an honest partial pull request passes and says how little is done", () => {
	const result = dod(["- #464.1 done: `scripts/a.test.mjs`", ...later(2)]);
	assert.equal(result.ready, true);
	assert.match(render(result, "x"), /Ready to merge \(partial: #464: 1 of 7 done\)[\s\S]*Left for later/);
});

test("answers that do not count", () => {
	assert.equal(dod(later(1)).ready, false, "delivers nothing");
	assert.equal(dod(["- #464.1 done: `scripts/a.test.mjs`", ...later(2)], true).ready, false, "closes with items left");
	for (const proof of ["", "ok", "README.md", "https://github.com/o/r", "https://github.com/o/r/issues/464", "https://github.com/o/r/pull/9"])
		assert.equal(dod([`- #464.1 done: ${proof}`, ...later(2)]).dod.missing.length, 1, proof);
	assert.equal(dod(seven.map((_, i) => `- #464.${i + 1} done: scripts/a.test.mjs`)).dod.missing.length, 7, "one answer pasted on every item");
	assert.equal(dod(["```", ...later(1), "```"]).dod.missing.length, 7, "lines in a code block");
	const skeleton = render(dod([]), "x").split("```")[1].trim().split("\n");
	assert.equal(dod(skeleton).dod.missing.length, 7, "the unedited skeleton");
});

test("every item answered with proof closes the issue", () => {
	const lines = seven.map((_, i) => `- #464.${i + 1} done: https://github.com/o/r/actions/runs/${i + 1}`);
	assert.equal(dod(lines, true).ready, true);
});

test("checklists are found however they are written", () => {
	const body = "## Acceptance criteria\n- [ ] ac\n## ✅ Definition of done (DoD)\n- [x] a\n1. [ ] b\n```sh\n# comment\n```\n> - [] c\n### Later\n- [ ] d\n## Test plan\n- [ ] no\n";
	assert.deepEqual(dodItems(body), ["a", "b", "c", "d"]);
	assert.deepEqual(dodItems("**DoD**\n- a\n- b\n"), ["a", "b"]);
	assert.deepEqual(dodItems("## Acceptance criteria\n- [ ] ac\n"), ["ac"]);
	assert.deepEqual(dodItems("no section"), []);
});

test("every way of linking an issue is read", () => {
	const body = "Fixes #1, #2 and o/r#3\nPart of: https://github.com/o/r/issues/4\n- Related to #5\n<!-- Fixes #6 -->\n```\nRefs #7\n```\n";
	assert.deepEqual(linkedRefs(body, "o/r").map((r) => `${r.number}:${r.closes}`), ["1:true", "2:true", "3:true", "4:false", "5:false"]);
});

test("a missing issue, a foreign issue and the word trivial in prose are not ready", () => {
	assert.deepEqual(failing({ issues: [{ number: 999, closes: false, items: [], missing: true }] }), ["Linked issue:fail", "Definition of done:fail"]);
	assert.deepEqual(failing({ external: ["x/y#1"] }), ["Definition of done:fail"]);
	const body = "This is not trivial.\n## Evidence\nrun";
	assert.deepEqual(failing({ issues: [], body }), ["Linked issue:fail"]);
	assert.deepEqual(failing({ issues: [], body: `Trivial: typo\n${body}` }), []);
});

test("a comment opener written as code hides nothing", () => {
	assert.deepEqual(dodItems("Uses `<!--` markers.\n```\n<!-- x\n```\n## DoD\n- [ ] a\n"), ["a"]);
	assert.deepEqual(linkedRefs("```js``` and `<!--`\n```inline```\nFixes #1\n", "o/r").map((r) => r.number), [1]);
	assert.deepEqual(dodItems("## DoD\n- [ ] a\n### Acceptance tests\n- [ ] b\n"), ["a", "b"]);
});

test("proof and reasons: what counts", () => {
	for (const proof of ["scripts/a.test.mjs:12", "https://github.com/o/r/blob/abc/scripts/a.test.mjs#L3", "https://github.com/o/r/issues/464#issuecomment-5", "https://github.com/o/r/commit/abc1234"])
		assert.equal(dod([`1. #464.1 done: ${proof}`, ...later(2)]).ready, true, proof);
	for (const proof of ["https://github.com/o/r/issues/464#top", "https://github.com/o/r/commit/a", "https://github.com/o/r/actions/runs/abc"])
		assert.equal(dod([`- #464.1 done: ${proof}`, ...later(2)]).dod.missing.length, 1, proof);
	for (const reason of ["-", "tbd", "<reason>"]) assert.equal(dod([`- #464.1 later: ${reason}`]).dod.missing.length, 7, reason);
});

test("issue text cannot mention or inject markup in the comment", () => {
	const report = render(evaluate({ ...ready(), issues: [{ number: 2, closes: false, items: ["@org/team `x` | <!-- pr-readiness -->"] }] }), "x");
	assert.match(report, /: `@org\/team x \| <!-- pr-readiness -->`\n/);
});

test("a skipped test job and a cancelled non-required check do not block", () => {
	assert.deepEqual(failing({ checks: [run(SUMMARY_CHECK), run("🧪 Test", "SKIPPED"), run("SonarCloud Code Analysis", "CANCELLED")] }), []);
});

test("bot and merge commits need no sign-off", () => {
	const commit = { oid: "1", message: "x", author: "a[bot]", parents: 1 };
	assert.deepEqual(failing({ commits: [commit, { ...commit, author: "A", parents: 2 }] }), []);
});

test("template comments and empty answers do not count", () => {
	assert.equal(evidenceOf("## Evidence\n\n<!-- Paste output -->\n\n<!-- ai-review-buttons -->\nlinks"), "");
	assert.equal(testsReasonOf("Tests added or why not: <!-- say why -->\nmore text"), "");
	assert.equal(testsReasonOf("Tests added or why not: n/a"), "");
	assert.equal(testsReasonOf("Tests added or why not: Not needed: docs only"), "Not needed: docs only");
});

test("the report names the head commit", () => assert.match(render(evaluate(ready()), "abc123"), /Evaluated head commit abc123/));
