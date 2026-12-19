import { z } from "zod";

const ruleSchema = z.strictObject({
  grades: z.array(z.int().min(1).max(12)).min(1).max(12),
  mode: z.enum(["online_only", "in_person", "hybrid_where_feasible", "inherit"]),
  page: z.int().positive(),
  note: z.string().trim().min(1),
  ref: z.string().optional(),
});

const proposalSchema = z.strictObject({
  id: z.string(),
  date: z.iso.date(),
  rules: z.array(ruleSchema).min(1).max(12),
});

function normalizeNote(note) {
  return note.toLowerCase().replace(/\s+/g, " ").trim().replace(/\.$/, "");
}

// PDF.js text-layer spellings are intentional. Anchors connect an exact
// excerpt to its directive, including the feasibility clause for hybrid rules.
const anchors = {
  "1054": { hybrid_where_feasible: ["up to Class IX and Xl", "wherever online mode is feasible"] },
  "1056": {
    online_only: ["ensure classes in online mode for the students of these classes"],
    inherit: ["rest of the classes will continue", "/1054"],
  },
  "1071": { hybrid_where_feasible: ["up to Class V", "wherever online mode is feasible"] },
};

function supportedNote(rule, expected, id, grade, text) {
  if (normalizeNote(rule.note) === normalizeNote(expected.note)) return true;
  const excerpt = rule.note.replace(/\s+/g, " ").trim();
  if (!text.replace(/\s+/g, " ").includes(excerpt)) return false;
  const required = rule.mode === "in_person" && id === "1071"
    ? ([10, 12].includes(grade)
      ? ["Classes X and XII", "continue to be conducted in physical mode"]
      : ["normal (in physical mode)", "classes VI to IX & XI"])
    : anchors[id]?.[rule.mode];
  return required?.every((phrase) => excerpt.includes(phrase)) ?? false;
}

// Compare per grade so reordered rules or equivalent split scopes are accepted.
export function verifyProposal(proposal, reviewed, pages) {
  const parsed = proposalSchema.safeParse(proposal);
  if (!parsed.success) return "Extraction returned an invalid document or rule.";
  const { id, date, rules } = parsed.data;
  if (id !== reviewed.id || date !== reviewed.date) {
    return "The extracted circular ID or date differs from the reviewed source.";
  }
  const remaining = new Map();
  for (const rule of reviewed.rules) {
    for (const grade of rule.grades) remaining.set(grade, rule);
  }
  for (const rule of rules) {
    const text = pages.find(({ page }) => page === rule.page)?.text;
    if (!text?.trim()) return "The cited page has no evidence.";
    for (const grade of rule.grades) {
      const expected = remaining.get(grade);
      if (!expected || rule.mode !== expected.mode || rule.ref !== expected.ref ||
          rule.page !== expected.page || !supportedNote(rule, expected, id, grade, text)) {
        return `Grade ${grade} differs from the reviewed scope, rule, or evidence.`;
      }
      remaining.delete(grade);
    }
  }
  return remaining.size ? "The extraction omitted grades covered by the directive." : null;
}
