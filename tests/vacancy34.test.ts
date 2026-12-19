import { test } from "node:test";
import assert from "node:assert/strict";
import { sparseWeek, auditPlan } from "../apps/web/src/modules/m34/engine.ts";
import { previewFill } from "../apps/web/src/modules/m34/vacancy.ts";
test("34 · 补满八班，旧班不移动，计时和结算记录不变", () => {
  const w = sparseWeek();
  w.records[0] = { ms: 0, started: 123 };
  w.records[1] = { ms: 3600000, closed: true };
  const prev = structuredClone(w);
  const { after, added, remaining } = previewFill(w);
  assert.deepEqual(w, prev);
  assert.deepEqual(after.records, prev.records);
  assert.equal(added.length, 8);
  assert.deepEqual(remaining, []);
  const a = auditPlan(after.slots, after.plan, after.caps);
  assert.deepEqual([a.count, a.over, a.outside, a.duplicate], [28, 0, 0, 0]);
  for (const [i, row] of after.plan.entries())
    assert.equal(row[0], w.plan[i][0]);
  assert.equal(previewFill(after).added.length, 0);
});
test("34 · 旧版稀疏表可补，已声明的每周上限不自动扩大", () => {
  const w = sparseWeek();
  delete w.fillCaps;
  assert.equal(previewFill(w).added.length, 8);
  w.fillCaps = w.caps.slice();
  assert.equal(previewFill(w).added.length, 0);
  w.fillCaps[0] = 2;
  assert.deepEqual(
    previewFill(w).added.map((a) => a.person),
    [0],
  );
});
test("34 · 认领新时段只更新本人，重复、已登记记录、超过七班都拒绝", () => {
  const w = sparseWeek();
  const { after, extended } = previewFill(w, 0, 26);
  assert.ok(extended);
  assert.deepEqual(after.plan[0], [0, 26]);
  assert.ok(after.slots[0].includes(26));
  assert.equal(after.caps[0], 2);
  assert.deepEqual(after.slots.slice(1), w.slots.slice(1));
  assert.throws(() => previewFill(after, 0, 26));
  w.records[26] = { ms: 1 };
  assert.throws(() => previewFill(w, 0, 26));
  assert.deepEqual(previewFill(w).remaining, [26]);
  let next = w;
  for (const t of [2, 5, 11, 13, 18, 20]) next = previewFill(next, 0, t).after;
  assert.throws(() => previewFill(next, 0, 25));
});
test("34 · 只分配指定空班，无法匹配时保留空位", () => {
  const w = sparseWeek();
  w.slots = w.slots.map((row) => row.filter((t) => t !== 2));
  assert.deepEqual(
    previewFill(w, undefined, undefined, [2, 5]).added.map((a) => a.time),
    [5],
  );
  assert.deepEqual(previewFill(w).remaining, [2]);
});
