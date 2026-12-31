// The rules of a setup, for people who don't write any: which documents, and what becomes of them.
import { type Rule, SORTS, wrongWhen } from "../../shared/rules.ts";
import { SHAPES as NAMES } from "../../shared/shape.ts";
import type { Theme } from "../../shared/theme.ts";
import { CLOSED, FINISHES, partsOf, SETS, THINGS } from "../../shared/things.ts";
import { looks } from "./look.ts";

const HOW: Record<string, string> = { all: "Everything", ends: "Files that end in", in: "Files in the folder", named: "Files named with", own: "My own condition" };
const SHAPES: Record<string, string> = { "pinned 5": "Pinned sheet", "torn 5": "Torn page", "round 12": "Rounded", oval: "Oval", stamp: "Stamp", ticket: "Ticket" };
const asName = (as: string): string => { const { kind, finish } = partsOf(as); return as === "plain" ? "an ordinary page" : THINGS[kind] ? `${THINGS[kind].name.toLowerCase()}${finish ? `, ${finish}` : ""}` : (NAMES[as.split(" ")[0]!]?.name ?? "an outline of its own").toLowerCase(); };
/** The rule as somebody would say it. */
export function sentence(r: Rule): string {
  const m = /^(ends|in|named)\s+([^,]*)$/i.exec(r.when), who = r.when === "all" ? "Everything" : Object.hasOwn(SORTS, r.when) ? SORTS[r.when as keyof typeof SORTS] : m ? `${HOW[m[1]!.toLowerCase()]} ${m[2]}` : r.when;
  return `${who}: ${[r.as && asName(r.as), r.near && "opens up close", r.behind && (r.behind === "none" ? "nothing behind" : `on ${SETS[r.behind]?.name.toLowerCase()}`), r.closed && `closes to ${(CLOSED[r.closed] ?? THINGS[r.closed])?.name.toLowerCase()}`].filter(Boolean).join(", ") || "nothing yet"}`;
}
export function RuleList({ now }: { now: Theme }) {
  const rules = now.rules ?? [], set = (list: Rule[]) => looks.change({ rules: list.length ? list : undefined }), at = (i: number, r: Partial<Rule>) => set(rules.map((q, n) => (n === i ? (Object.fromEntries(Object.entries({ ...q, ...r }).filter(([, v]) => v !== undefined)) as unknown as Rule) : q)));
  return (
    <section className="rules">
      <h3>What becomes of which files</h3>
      <p className="fine">Rules count from the top, and each part comes from the first one that says something about it. What you set by hand on the wall stays as it is.</p>
      <ol>{rules.map((r, i) => {
        const m = /^(ends|in|named)\s+([^,]*)$/i.exec(r.when), kind = r.when === "all" || Object.hasOwn(SORTS, r.when) ? r.when : m ? m[1]!.toLowerCase() : "own", as = r.as && r.as !== "plain" ? partsOf(r.as) : null, thing = !!as && Object.hasOwn(THINGS, as.kind);
        return (
          <li key={i}><details><summary>{sentence(r)}</summary>
            <label>Files<select value={kind} onChange={(e) => { const v = e.target.value; at(i, { when: v === "ends" ? "ends pdf" : v === "in" ? "in Folder" : v === "named" ? "named draft" : v === "own" ? "pdf, not in Archive" : v }); }}><option value="all">{HOW.all}</option>{Object.entries(SORTS).map(([k, n]) => <option key={k} value={k}>{n}</option>)}{["ends", "in", "named", "own"].map((k) => <option key={k} value={k}>{HOW[k]}</option>)}</select></label>
            {(m || kind === "own") && <label>{m ? "Which" : "Condition"}<input key={kind} defaultValue={m ? m[2] : r.when} maxLength={200} spellCheck={false} onBlur={(e) => { const v = e.target.value.trim(), when = m ? `${kind} ${v.replace(/,/g, " ")}` : v; if (v && !wrongWhen(when)) at(i, { when }); else e.target.value = m ? m[2]! : r.when; }} /></label>}
            <label>Look like<select value={r.as === undefined ? "" : thing ? as.kind : r.as} onChange={(e) => at(i, { as: e.target.value || undefined, ...(Object.hasOwn(THINGS, e.target.value) ? {} : { near: undefined }) })}><option value="">Not said here</option><option value="plain">An ordinary page</option>{Object.entries(THINGS).map(([k, t]) => <option key={k} value={k}>{t.name}</option>)}{Object.entries(SHAPES).map(([k, n]) => <option key={k} value={k}>{n}</option>)}{r.as && r.as !== "plain" && !thing && !Object.hasOwn(SHAPES, r.as) && <option value={r.as}>{asName(r.as)}</option>}</select></label>
            {thing && as.kind !== "box" && <label>Surface<select value={as.finish} onChange={(e) => at(i, { as: e.target.value ? `${as.kind} ${e.target.value}` : as.kind })}><option value="">As usual</option>{FINISHES.map((f) => <option key={f} value={f}>{f[0]!.toUpperCase() + f.slice(1)}</option>)}</select></label>}
            {thing && <label>Up close<select value={r.near ?? ""} onChange={(e) => at(i, { near: e.target.value ? "page" : undefined })}><option value="">Stays as it is</option><option value="page">Turns into its page</option></select></label>}
            <label>Behind them<select value={r.behind ?? ""} onChange={(e) => at(i, { behind: e.target.value || undefined })}><option value="">Not said here</option><option value="none">Nothing</option>{Object.entries(SETS).map(([k, s]) => <option key={k} value={k}>{s.name}</option>)}</select></label>
            <label>Closed, a group is<select value={r.closed ?? ""} onChange={(e) => at(i, { closed: e.target.value || undefined })}><option value="">Not said here</option>{Object.entries(CLOSED).map(([k, c]) => <option key={k} value={k}>{c.name}</option>)}</select></label>
            <div className="row">{i > 0 && <button type="button" onClick={() => set([...rules.slice(0, i - 1), r, rules[i - 1]!, ...rules.slice(i + 1)])}>Move up</button>}<button type="button" onClick={() => set(rules.filter((_, n) => n !== i))}>Remove</button></div>
          </details></li>
        );
      })}</ol>
      {rules.length < 24 && <div className="row"><button type="button" onClick={() => set([...rules, { when: "pictures", as: "frame" }])}>Add a rule</button></div>}
    </section>
  );
}
