import { test } from "node:test";
import assert from "node:assert/strict";
import {
  staff,
  fresh,
  allocate,
  auditPlan,
  replan,
  locked,
  upgrade,
  total,
  explain,
  duration,
  transition,
  amount,
  clock,
  type Record34,
} from "../apps/web/src/modules/m34/engine.ts";
import { normalize, periods, people } from "../apps/shared/voice34.ts";
test("34 · 20 人多选并实际多班 28 班均合规", () => {
  const w = fresh();
  assert.equal(staff.length, 20);
  assert.deepEqual(auditPlan(w.slots, w.plan, w.caps), {
    count: 28,
    people: 20,
    first: 20,
    over: 0,
    outside: 0,
    duplicate: 0,
    empty: [],
    waiting: [],
  });
  assert.ok(w.slots.every((row) => row.length === 6));
  assert.deepEqual(w.plan[0], [0, 20]);
  assert.deepEqual(allocate([[1, 2, 3, 4]], [3]), [[1, 2, 3]]);
  assert.deepEqual(allocate([[], [-1, 28, 0, 1.3, 0]], [2, 2]), [[], [0]]);
  assert.deepEqual(
    allocate(
      [
        [2, 1],
        [1, 2],
        [0, 1],
      ],
      [1, 1, 1],
    ),
    [[2], [1], [0]],
  );
  assert.deepEqual(allocate([[0, 1], [0], [1]], [1, 1, 1]), [[], [0], [1]]);
  assert.deepEqual(allocate([[], [3, 3], [3, 10, 3], [10, 12]], [1, 1, 1, 1]), [
    [],
    [3],
    [10],
    [12],
  ]);
});
test("34 · 穷举 512 组申报 × 8 种班数上限，核对最大覆盖、参与人数和首选", () => {
  for (let m = 0; m < 512; m++)
    for (let c = 0; c < 8; c++) {
      const slots = [0, 1, 2].map((i) =>
        [0, 1, 2].filter((j) => m & (1 << (i * 3 + j))),
      );
      const caps = [0, 1, 2].map((i) => 1 + ((c >> i) & 1));
      const plan = allocate(slots, caps),
        audit = auditPlan(slots, plan, caps);
      assert.equal(audit.duplicate + audit.outside + audit.over, 0);
      const score = (rows: number[][]) =>
        rows.flat().length * 100 +
        rows.filter((r) => r.length).length * 10 +
        rows.filter((r, i) => r.includes(slots[i][0])).length;
      let best = 0;
      function search(t: number, rows: number[][]) {
        if (t === 3) {
          best = Math.max(best, score(rows));
          return;
        }
        search(t + 1, rows);
        for (let i = 0; i < 3; i++)
          if (slots[i].includes(t) && rows[i].length < caps[i]) {
            rows[i].push(t);
            search(t + 1, rows);
            rows[i].pop();
          }
      }
      search(0, [[], [], []]);
      assert.equal(score(plan), best);
    }
});
test("34 · 争班、解决冲突、打卡后只固定本人该班", () => {
  const w = fresh(true);
  assert.deepEqual(w.plan.slice(0, 2), [[0], []]);
  assert.match(explain(w, 1), /已占用/);
  w.slots[0].push(1);
  const x = replan(w);
  assert.deepEqual(x.plan.slice(0, 2), [[1], [0]]);
  x.records[1] = { ms: 3600000, trained: 30, closed: true };
  assert.deepEqual(locked(x)[0], [1]);
  const slots = x.slots.map((r, i) => (i === 1 ? [] : r));
  const y = replan(x, slots);
  assert.ok(y.plan[0].includes(1));
  assert.deepEqual(y.plan[1], []);
  assert.match(explain(y, 1), /未填/);
  assert.throws(() =>
    replan(
      y,
      y.slots.map((r, i) => (i === 0 ? [] : r)),
    ),
  );
  assert.equal(total(y), "30.00");
});
test("34 · 旧版迁移保留计时和封账，逐班舍入合计", () => {
  const old = {
    slots: staff.map((_, i) => [i]),
    plan: staff.map((p) => p.id),
    records: staff.map((): Record34 => ({ ms: 0 })),
  };
  old.records[1] = { trained: 2, ms: 600, closed: true };
  old.records[2] = { trained: 2, ms: 600, closed: true };
  old.records[0] = { trained: 1, started: 7, ms: 222 };
  const w = upgrade(old);
  assert.equal(total(w), "0.02");
  assert.equal(duration(w.records[0], 17), 232);
  assert.deepEqual(w.records.slice(0, 3), old.records.slice(0, 3));
});
test("34 · 口语归一，指令须完整，确认不靠模糊匹配", () => {
  assert.equal(normalize("请帮我切换到伙伴02。"), people[1]);
  assert.equal(normalize("星期天下午三点"), periods[27]);
  assert.equal(normalize("开始计时"), "开始上岗");
  assert.notEqual(normalize("不要确认结算"), "确认结算");
  assert.notEqual(normalize("暂停计时并确认结算"), "确认结算");
});
test("34 · 打卡、暂停、恢复、刷新、封账不可重入", () => {
  let x: Record34 = { ms: 0 };
  assert.equal(transition(x, "开始上岗", 1), x);
  x = transition(x, "完成培训", 2);
  x = transition(x, "开始上岗", 1000);
  assert.equal(transition(x, "开始上岗", 5000), x);
  x = transition(x, "暂停计时", 601000);
  assert.equal(duration(x, 901000), 600000);
  x = transition(JSON.parse(JSON.stringify(x)), "开始上岗", 901000);
  x = transition(x, "结束结算", 1201000);
  assert.equal(x.ms, 900000);
  assert.equal(amount(x.ms), "7.50");
  assert.ok(x.closed);
  for (const cmd of ["结束结算", "开始上岗", "暂停计时", "完成培训"])
    assert.equal(transition(x, cmd, 9000000), x);
});
test("34 · 毫秒舍入、系统时间回退与封顶", () => {
  assert.equal(amount(599), "0.00");
  assert.equal(amount(600), "0.01");
  assert.equal(duration({ ms: 123, started: 500 }, 450), 123);
  const ms = duration({ ms: 900, started: 500 }, 8999999);
  assert.equal(clock(ms), "02:00:00");
  assert.equal(amount(ms), "60.00");
});
import {
  auditSheet,
  releaseCapped,
} from "../apps/web/src/modules/m34/engine.ts";
test("34 · 满两小时释放工位，保留待结算班次，导出逐人金额", () => {
  const w = fresh();
  w.records[0] = { ms: 600000, started: 5000, trained: 2 };
  assert.equal(releaseCapped(w, 6604999), w);
  const next = releaseCapped(w, 6605000);
  assert.equal(next.records[0].started, undefined);
  assert.equal(next.records[0].ms, 7200000);
  assert.equal(total(next), "0.00");
  assert.equal(releaseCapped(next, 6606000), next);
  next.records[0] = transition(next.records[0], "结束结算", 7100000);
  assert.equal(total(next), "60.00");
  const lines = auditSheet(next).split("\r\n");
  assert.equal(lines.length, 22);
  assert.match(lines[1], /7200.000,60.00$/);
  assert.match(lines[21], /60.00$/);
  assert.equal(
    transition({ trained: 2, ms: 0, started: 3 }, "暂停计时", 3).started,
    undefined,
  );
});
