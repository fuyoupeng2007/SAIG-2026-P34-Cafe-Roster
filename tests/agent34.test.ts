import assert from "node:assert/strict";
import test from "node:test";
import { decide, speechText, type Context } from "../apps/shared/agent34.ts";
import { people, periods, maxima, actions } from "../apps/shared/voice34.ts";
import { pronounce } from "../apps/api/src/modules/voiceEngine34.ts";
const context: Context = {
  agent: "guide",
  follow: "",
  edit: false,
  pending: false,
  assigned: true,
  trained: false,
  closed: false,
  running: false,
  elapsed: 0,
  choice: -1,
  person: "伙伴 03",
  shifts: "周一 13点到15点",
  current: "周一 13点到15点",
  busy: "",
  count: 1,
};
const ask = (text: string, opts: Partial<Context> = {}) =>
  decide(text, { ...context, ...opts });
const cmd = (action: string) => ({ type: "command", action });
test("34 · 所有原操作完整保留，编号可直接说或在追问后说", () => {
  for (const word of [...actions, ...periods, ...maxima, ...people])
    assert.deepEqual(ask(word), cmd(word));
  for (const [i, word] of people.entries()) {
    for (const text of [
      "请帮我切换到伙伴" + (i + 1),
      "换到" + (i + 1) + "号伙伴",
      "第" + (i + 1) + "位伙伴",
    ])
      assert.deepEqual(ask(text), cmd(word));
    assert.deepEqual(ask(String(i + 1), { follow: "partner" }), cmd(word));
  }
  assert.notDeepEqual(ask("三"), cmd(people[2]));
  assert.equal(ask("我想换个伙伴").type, "answer");
  assert.equal(ask("换到二十一号伙伴").type, "answer");
  assert.deepEqual(ask(speechText("切换到火班儿")), cmd(people[1]));
});
test("34 · 引导追问、快捷直达和对话上下文", () => {
  const guide = ask("下一步怎么做");
  assert.ok(guide.type === "answer" && guide.follow === "timer");
  assert.deepEqual(ask("带我去", { follow: guide.follow }), cmd("上岗计时"));
  assert.deepEqual(ask("下一步", { agent: "quick" }), cmd("上岗计时"));
  assert.deepEqual(
    ask("下一步", { agent: "quick", trained: true }),
    cmd("上岗计时"),
  );
  assert.deepEqual(
    ask("下一步", { agent: "quick", closed: true }),
    cmd("结算记录"),
  );
  for (const status of [
    { edit: true },
    { pending: true },
    { trained: true, running: true },
    { trained: true, busy: "伙伴 01" },
  ])
    assert.equal(ask("下一步", { agent: "quick", ...status }).type, "answer");
  const when = ask("我什么时候上班");
  assert.ok(when.type === "answer" && when.message.includes(context.shifts));
  assert.deepEqual(ask("我想休息一下"), cmd("暂停计时"));
});
test("34 · 语音切换助手和音色独立，免提开关可控", () => {
  assert.deepEqual(ask("切换助手"), { type: "agent", agent: "quick" });
  assert.deepEqual(ask("换一个助手", { agent: "quick" }), {
    type: "agent",
    agent: "guide",
  });
  assert.deepEqual(ask("切换到引导助手"), { type: "agent", agent: "guide" });
  assert.deepEqual(ask("切换到小简"), { type: "agent", agent: "quick" });
  assert.deepEqual(ask(speechText("换成男生")), { type: "tone", tone: "calm" });
  assert.deepEqual(ask("换成女声"), { type: "tone", tone: "soft" });
  assert.deepEqual(ask("换成明亮女声"), { type: "tone", tone: "light" });
  assert.deepEqual(ask("开启免提"), { type: "continuous", enabled: true });
  assert.deepEqual(ask("关闭免提"), { type: "continuous", enabled: false });
});
test("34 · 不从否定、复合指令或追问推断确认，不误换伙伴", () => {
  for (const phrase of [
    "不要确认结算",
    "确认结算了吗",
    "暂停并确认结算",
    "带我去",
    "好的",
    "取消",
    "是",
    "确认",
    "结束结算并确认结算",
  ])
    assert.notDeepEqual(
      ask(speechText(phrase), { pending: true, follow: "timer" }),
      cmd("确认结算"),
    );
  assert.deepEqual(ask("确认结算", { pending: true }), cmd("确认结算"));
  assert.notDeepEqual(ask("不要切换到伙伴三"), cmd(people[2]));
  assert.notDeepEqual(ask("伙伴二和伙伴三"), cmd(people[2]));
});
test("34 · 读出编号、时间和金额，避免连读数字和符号", () => {
  assert.equal(
    pronounce("伙伴 02 · 周一 09:00–11:00，模拟金额 7.50 元。"),
    "二号，周一早上九点到十一点，模拟金额七点五元。",
  );
  assert.equal(pronounce("7200 秒，0.00 元。"), "七千二百秒，零元。");
});
test("34 · 唤名和工位查找不改计时，读屏同音限定在语音输入", () => {
  assert.deepEqual(ask("帮我切到正在工作的伙伴"), cmd("回到计时工位"));
  assert.deepEqual(ask("小禾，暂停计时。"), cmd("暂停计时"));
  assert.deepEqual(ask("把声音换成男声"), { type: "tone", tone: "calm" });
  assert.deepEqual(ask("切到第三个伙伴"), cmd(people[2]));
  assert.equal(speechText("开启毒品"), "开启读屏");
  assert.equal(speechText("不要开启毒品"), "不要开启毒品");
});