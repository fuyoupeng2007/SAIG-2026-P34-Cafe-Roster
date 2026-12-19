import { strict as assert } from "node:assert";
import test from "node:test";
import {
  fresh,
  times,
  auditPlan,
  staff,
  locked,
  transition,
} from "../apps/web/src/modules/m34/engine.ts";
import {
  exchange,
  planShift,
  commit,
  consult,
  type Discussion,
} from "../apps/web/src/modules/m34/shiftAgent.ts";
test("34 · 先问原班，理解周三下午，再用三点补全，确认前原始班表不变", () => {
  const w = fresh(),
    before = JSON.stringify(w);
  const q = planShift(w, 0, 0, "我想换调班的");
  assert.deepEqual(q.draft?.sources, [0, 20]);
  const a = planShift(w, 0, 0, "周一那一班", q.draft);
  assert.equal(a.draft?.from, 0);
  const b = planShift(w, 0, 0, "周三下午有空", a.draft);
  assert.deepEqual(b.draft?.choices.map((x) => x.to).sort(), [10, 11]);
  const c = planShift(w, 0, 0, "三点吧", b.draft);
  assert.equal(c.draft?.selected?.to, 11);
  assert.equal(JSON.stringify(w), before);
  const next = commit(w, 0, c.draft!)!;
  assert.ok(next.plan[0].includes(11));
  assert.ok(!next.slots[0].includes(0));
  assert.ok(!commit(next, 0, c.draft!));
  assert.ok(!commit(w, 1, c.draft!));
  assert.ok(!commit(w, 0, b.draft!));
});
test("34 · 不能动别人的可用时段、每人班数、打卡记录，穷举默认班表 28 × 28 个请求", () => {
  const w = fresh();
  let moves = 0;
  for (const p of staff)
    for (const from of w.plan[p.id])
      for (const to of times) {
        const choice = exchange(w, p.id, from, to);
        if (!choice) continue;
        const draft: Discussion = {
          person: p.id,
          snapshot: JSON.stringify(w),
          from,
          choices: [choice],
          selected: choice,
        };
        const next = commit(w, p.id, draft)!;
        const audit = auditPlan(next.slots, next.plan, next.caps);
        assert.equal(audit.count, 28);
        assert.equal(audit.outside + audit.over + audit.duplicate, 0);
        assert.deepEqual(
          next.plan.map((x) => x.length),
          w.plan.map((x) => x.length),
        );
        assert.deepEqual(
          next.slots.filter((_, i) => i !== p.id),
          w.slots.filter((_, i) => i !== p.id),
        );
        assert.deepEqual(next.records, w.records);
        moves++;
      }
  assert.ok(moves > 200);
});
test("34 · 同时说原班和目标，拒绝锁定、已变更或被篡改的方案", () => {
  const w = fresh(),
    q = planShift(w, 0, 0, "把礼拜一的早班挪到星期三下午三点吧").draft!;
  assert.equal(q.selected?.to, 11);
  assert.ok(q.selected!.changes.length >= 2);
  const fake = structuredClone(q);
  fake.selected!.changes[1].person = 0;
  assert.equal(commit(w, 0, fake), undefined);
  w.records[11] = transition(w.records[11], "完成培训", 5);
  assert.ok(!commit(w, 0, q));
  assert.ok(!exchange(w, 0, 0, 11));
  w.records[0] = transition(w.records[0], "完成培训", 6);
  assert.match(planShift(w, 0, 0, "周一早班想改到周五").message, /打卡/);
  assert.equal(exchange(w, 0, 0, 9), undefined);
  assert.equal(locked(w)[0][0], 0);
});
test("34 · 有事的日期不推荐、换目标时间、替换方案和跟指定伙伴对调", () => {
  const w = fresh();
  const q = planShift(w, 0, 0, "我星期六家里有事");
  assert.equal(q.draft?.from, 20);
  assert.ok(
    q.draft?.choices.length &&
      q.draft.choices.every((x) => Math.floor(x.to / 4) !== 5),
  );
  const c = planShift(w, 0, 0, "第二个", q.draft);
  assert.equal(c.draft?.selected?.to, q.draft?.choices[1].to);
  const changed = planShift(w, 0, 0, "换到周二下午一点吧", c.draft);
  assert.equal(changed.draft?.selected?.to, 6);
  const p = w.plan.findIndex((x) => x.includes(1));
  assert.ok(!exchange(w, 0, 0, 1, p));
  w.slots[p].push(0);
  const pair = planShift(w, 0, 0, "周一的早班跟伙伴二换一下");
  assert.ok(
    pair.draft?.choices.some((x) => x.to === 1 && x.changes.length === 2),
  );
});
test("34 · 语言模型的输出不能直接写班表或代为确认", () => {
  const w = fresh(),
    before = JSON.stringify(w);
  const q = consult(w, 0, 0, "能不能挪开一回", "调班", "");
  assert.ok(q.draft?.sources);
  const chat = consult(w, 0, 0, "请帮忙", "聊天", "已帮你调好！");
  assert.doesNotMatch(chat.message, /已帮你调好/);
  assert.equal(JSON.stringify(w), before);
});

import { speechText } from "../apps/shared/agent34.ts";
test("34 · 同一对伙伴报两种顺序，按真实归属对调早班，兼容语音同音字", () => {
  const w = fresh(),
    before = JSON.stringify(w);
  for (const phrase of [
    "我让伙伴 01 和伙伴 09 在周三的早上和周一早上单词对调",
    "请把一号和九号的周一早班和周三早班对调",
    "请帮我把伙伴09与伙伴01在星期一和礼拜三早上交换一下",
    "一号和九号的早班换一下",
    "伙伴01跟09的班对调",
    "01和09周三周一调换",
    "把伙伴零九的周三早班跟伙伴零一周一的互换",
    "让九号伙伴和一号伙伴早班调换",
    speechText("我想让伙伴零一和伙伴零九在周三的早上和周一早上班次队调"),
  ]) {
    let q = consult(w, 0, 0, phrase, "查班", "");
    assert.deepEqual(
      q.draft?.selected?.changes,
      [
        { person: 0, from: 0, to: 8 },
        { person: 8, from: 8, to: 0 },
      ],
      phrase,
    );
    assert.equal(JSON.stringify(w), before);
    const next = commit(w, 0, q.draft!)!;
    assert.deepEqual(next.plan[0], [8, 20]);
    assert.deepEqual(next.plan[8], [0]);
    assert.deepEqual(next.slots.slice(1), w.slots.slice(1));
    assert.deepEqual(next.records, w.records);
    for (const i of staff.map((p) => p.id).filter((i) => i !== 0 && i !== 8))
      assert.deepEqual(next.plan[i], w.plan[i]);
    assert.equal(new Set(next.plan.flat()).size, 28);
    assert.equal(commit(next, 0, q.draft!), undefined);
  }
});
test("34 · 把对调请求和查询区分开，不能修改未提到的人或锁定记录", () => {
  const w = fresh();
  for (const phrase of [
    "别让一号和九号早班对调",
    "一号和九号的班次是什么",
    "伙伴01和伙伴09周四和周五对调",
    "伙伴01和伙伴01对调",
    "伙伴01和伙伴99调换",
    "一号跟二号和九号换班",
  ])
    assert.ok(!consult(w, 0, 0, phrase, "查班", "").draft?.selected, phrase);
  const req = "一号和九号周三早上周一早上对调";
  const other = planShift(w, 8, 8, req).draft!;
  assert.equal(other.review, 0);
  assert.equal(commit(w, 8, other), undefined);
  const earlier = planShift(w, 0, 0, req).draft!;
  w.records[8] = transition(w.records[8], "完成培训", 5);
  assert.equal(commit(w, 0, earlier), undefined);
  assert.match(planShift(w, 0, 0, req).message, /打卡/);
});
test("34 · 可选多组时追问，保留两人，补充日期或序号再选", () => {
  const w = fresh();
  w.slots[8].push(20);
  const choices = planShift(w, 0, 0, "伙伴一和伙伴九想换班");
  assert.equal(choices.draft?.selected, undefined);
  assert.equal(choices.draft?.choices.length, 2);
  for (const q of ["周六那天", "第二组"]) {
    const a = planShift(w, 0, 0, q, choices.draft);
    assert.equal(a.draft?.selected?.from, 20);
    assert.equal(a.draft?.selected?.to, 8);
  }
});
