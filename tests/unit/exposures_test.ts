// The order of everyday exposures: the published rule, ties, and what never ranks.
import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { orderWeight, rankExposures } from "../../src/core/exposures.ts";
import { KbIndex } from "../../src/core/kb-index.ts";
import { exposureErrors } from "../../src/kb/read.ts";
import { Exposure } from "../../src/kb/schema.ts";
import { exposure, fixtureIndex } from "../helpers.ts";

const order = (...xs: ReturnType<typeof exposure>[]) => rankExposures(xs).map((x) => [x.entry.id, x.rank]);

Deno.test("each input moves the order in the documented direction", () => {
  const w = (...p: Parameters<typeof exposure>[1]) => orderWeight(exposure("x", p));
  assert(w(4, 3, "A") > w(3, 3, "A"), "severity");
  assert(w(3, 4, "A") > w(3, 3, "A"), "exposure");
  assert(w(3, 3, "A") > w(3, 3, "B") && w(3, 3, "B") > w(3, 3, "C") && w(3, 3, "C") > w(3, 3, "D"), "grade");
  // One severity step weighs as much as meeting it twice as often: the ratio docs/METHODOLOGY.md publishes.
  for (const s of [2, 3, 4] as const) assertEquals(w((s + 1) as 3 | 4 | 5, 2, "A"), w(s, 4, "A"));
});

Deno.test("ties share a rank and the next rank skips; order is stable whatever the input order", () => {
  const xs = [exposure("c", [2, 1, "A"]), exposure("b", [3, 4, "A"]), exposure("a", [4, 2, "A"])];
  const want = [["a", 1], ["b", 1], ["c", 3]];
  assertEquals(order(...xs), want);
  assertEquals(order(...xs.toReversed()), want);
});

Deno.test("the claim marked `ranks` sets the grade, not the first or the best one", () => {
  const only = exposure("only", [3, 3, "D"]);
  const [effect] = only.claims;
  const strongOrigin = { ...effect, topic: "origin" as const, grade: "A" as const, ranks: undefined };
  const mixed = { ...only, claims: [strongOrigin, effect, { ...strongOrigin, topic: "dose" as const }] };
  assertEquals(orderWeight(mixed), orderWeight(only));
  assert(orderWeight(mixed) < orderWeight(exposure("strong", [3, 3, "A"])));
});

Deno.test("severity 1 is listed last and never ranked, however common it is", () => {
  assertEquals(order(exposure("everywhere", [1, 5, "A"]), exposure("rare", [2, 1, "D"])), [
    ["rare", 1],
    ["everywhere", null],
  ]);
});

Deno.test("a bundle built without exposures still indexes", () => {
  const empty = { sources: [], implications: [], classes: [], ingredients: [], version: "kb-x" };
  const counts = { curated: 0, generated: 0, superseded: 0 };
  assertEquals(new KbIndex({ ...empty, counts }).exposures, []);
});

Deno.test("validator: facts are grade A, one effect ranks, links resolve, additive status has one owner", async () => {
  const { ingredients } = await fixtureIndex();
  const owned = {
    ...ingredients.get("malic-acid")!,
    regulatory: [{ jurisdiction: "EU" as const, status: "authorised" as const, source: "reg-1333-2008" }],
  };
  const known = new Map(ingredients).set(owned.id, owned);
  const check = (x: ReturnType<typeof exposure>) => exposureErrors(Exposure.parse(x), known).join("\n");
  const base = exposure("x", [3, 3, "C"]);
  const [effect] = base.claims;
  const rule = {
    jurisdiction: "EU",
    status: "banned" as const,
    detail: { en: "d", pl: "d" },
    source: "reg-1333-2008",
  };
  assertEquals(check(base), "");
  assertStringIncludes(check({ ...base, claims: [{ ...effect, kind: "fact" }] }), "a fact graded C");
  assertStringIncludes(
    check({ ...base, claims: [{ ...effect, ranks: undefined }] }),
    "exactly one effect claim",
  );
  assertStringIncludes(check({ ...base, claims: [effect, effect] }), "exactly one effect claim");
  assertStringIncludes(
    check({ ...base, claims: [{ ...effect, topic: "dose" }] }),
    "exactly one effect claim",
  );
  assertStringIncludes(check({ ...base, ingredients: ["no-such-thing"] }), "unknown ingredient");
  assertStringIncludes(check({ ...base, ingredients: [owned.id], rules: [rule] }), "owns that status");
  const scoped = { ...rule, scope: { en: "in medicines", pl: "w lekach" } };
  assertEquals(check({ ...base, ingredients: [owned.id], rules: [scoped] }), "");
});

Deno.test("schema: Polish is required, and a claim or rule without a source is rejected, and so is advice", () => {
  const base = exposure("x", [3, 3, "A"]);
  const bad = (x: unknown) => assert(!Exposure.safeParse(x).success);
  assert(Exposure.safeParse(base).success);
  bad({ ...base, name: { en: "only English" } });
  bad({ ...base, claims: [{ ...base.claims[0], sources: [] }] });
  bad({ ...base, actions: [{ text: { en: "a", pl: "a" }, source: "reg-1169-2011" }] });
  bad({ ...base, rules: [{ jurisdiction: "PL", status: "banned", detail: { en: "a", pl: "a" } }] });
  bad({ ...base, score: 40 });
  const since = (d: string) => ({
    ...base,
    rules: [{
      jurisdiction: "PL",
      status: "banned",
      detail: { en: "a", pl: "a" },
      since: d,
      source: "reg-1169-2011",
    }],
  });
  for (const d of ["2026", "2028-02", "2028-02-29"]) assert(Exposure.safeParse(since(d)).success, d);
  for (const d of ["2026-02-31", "2026-02-29", "2026-13"]) bad(since(d));
});
