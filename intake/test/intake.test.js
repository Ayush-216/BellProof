import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { extract } from "../index.js";
import { verifyProposal } from "../validate.js";

const examples = JSON.parse(await readFile(new URL("../../handoff/examples/documents.json", import.meta.url)));
const pdf = (id) => readFile(new URL(`../../data/${id}.pdf`, import.meta.url));
const proposalFor = ({ id, date, rules }) => structuredClone({ id, date, rules });

for (const expected of examples) {
  test(`reviewed ${expected.id} matches shared contract even when renamed`, async () => {
    const bytes = await pdf(expected.id);
    const result = await extract({ bytes, filename: "renamed.pdf" });
    assert.deepEqual(result, { document: expected, issues: [] });
    result.document.rules[0].grades.length = 0;
    assert.deepEqual((await extract({ bytes })).document, expected);
  });

  test(`callback for ${expected.id} receives the numbered school directive`, async () => {
    const bytes = await pdf(expected.id);
    let seen;
    const result = await extract({ bytes, inferRules: async ({ pages }) => {
      seen = pages;
      return proposalFor(expected);
    } });
    assert.equal(seen.length, 1);
    assert.equal(seen[0].page, 1);
    assert.match(seen[0].text, /DIRECTORATE OF EDUCATION/);
    assert.deepEqual(result, { document: { ...expected, method: "bedrock" }, issues: [] });
  });
}

test("unrecognized bytes are rejected before inference", async () => {
  const original = await pdf("1056");
  for (const bytes of [undefined, "", Buffer.alloc(0), Buffer.from("fake"),
    Buffer.from("%PDF-1.7"), Buffer.concat([original, Buffer.from("changed")]),
    Buffer.alloc(15 * 1024 * 1024 + 1)]) {
    let called = false;
    const result = await extract({ bytes, filename: "1056.pdf", inferRules() { called = true; } });
    assert.equal(called, false);
    assert.equal(result.document, null);
    assert.ok(result.issues[0]);
  }
});

test("source discrepancy returns a review issue", () => {
  const doc = examples[1];
  for (const mutate of [
    p => { p.id = "1054"; }, p => { p.date = "2025-12-31"; },
    p => { p.rules[0].page = 2; }, p => { p.rules[0].grades.push(13); },
    p => { p.rules[0].grades.pop(); }, p => { p.rules[0].grades.push(1); },
    p => { delete p.rules[1].ref; }, p => { p.rules[1].ref = "1071"; },
    p => { p.rules[0].mode = "in_person"; }, p => { p.rules[0].note = "Invented"; },
  ]) {
    const proposal = proposalFor(doc);
    mutate(proposal);
    assert.ok(verifyProposal(proposal, doc, [{ page: 1, text: "School directive" }]));
  }
});

test("exact page excerpt must preserve hybrid feasibility", async () => {
  const expected = examples[0];
  const bytes = await pdf(expected.id);
  for (const includeCondition of [true, false]) {
    const result = await extract({ bytes, inferRules({ pages }) {
      const text = pages[0].text.replace(/\s+/g, " ");
      const excerpt = text.match(/up to Class IX and Xl in a "Hybrid".*?is feasible\)/)[0];
      const proposal = proposalFor(expected);
      proposal.rules[0].note = includeCondition ? excerpt : excerpt.split(" (wherever")[0];
      return proposal;
    } });
    if (includeCondition) assert.equal(result.document?.method, "bedrock");
    else assert.equal(result.document, null);
  }
});

test("callback failure, timeout and malformed proposals do not fall back", async () => {
  const bytes = await pdf("1056");
  for (const [inferRules, message] of [
    [async () => { throw new Error("Connection failed"); }, /failed/],
    [async () => { throw new Error("Timed out"); }, /timed out/],
    [async () => null, /invalid/],
    [null, /Invalid extraction callback/],
  ]) {
    const result = await extract({ bytes, inferRules });
    assert.equal(result.document, null);
    assert.match(result.issues[0], message);
  }
});
