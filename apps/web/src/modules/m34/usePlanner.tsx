import { useEffect, useRef, useState } from "react";
import { ArrowRight, Check } from "lucide-react";
import { slotName, spokenSlot, staff, type Week } from "./engine";
import {
  consult,
  exchange,
  notes,
  recommend,
  commit,
  type Discussion,
  type ChatLine,
} from "./shiftAgent";
import { service } from "./useSpeech";

type Outcome = (message: string, error?: boolean, audio?: string) => void;
const compact = (s: string) => s.replace(/[。！!，,、？?\s]/g, "");
const accept =
  /^(?:请|帮我|请帮我)?(?:确认调班|确认换班|确认对调|确定对调|就这么换|就这样换吧|可以就这么换|就按这个方案调吧|确定调班|确认这次调班|确认按这个方案调班)$/;
const cancel =
  /^(?:算了|取消|取消调班|取消换班|取消对调|不可以|先等等|先别换|不要换|不换了|别换了|不调了|不用了|先不换|不要调班|不要确认调班|保持原样|放弃方案)$/;
const reset = /^(?:重新聊|清空对话|重新开始对话)$/;
export function usePlanner(
  week: Week,
  id: number,
  s: number,
  agent: string,
  read: () => Week,
  save: (w: Week) => void,
  navigate: (person: number, t?: number) => void,
) {
  const [draft, setDraft] = useState<Discussion>(),
    [busy, setBusy] = useState(false),
    [history, setHistory] = useState<ChatLine[]>([]);
  const turn = useRef<AbortController | null>(null);
  const undo = useRef<{
    before: Week;
    after: string;
    from: number;
    person: number;
  } | null>(null);
  const transfer = useRef<Discussion | null>(null);
  function interrupt() {
    turn.current?.abort();
    turn.current = null;
    setBusy(false);
  }
  function clear() {
    interrupt();
    setHistory([]);
    setDraft(undefined);
  }
  useEffect(() => {
    clear();
    const carry = transfer.current;
    transfer.current = null;
    if (
      carry &&
      id === carry.review &&
      carry.snapshot === JSON.stringify(read())
    )
      setDraft({ ...carry, person: id, review: undefined });
    undo.current = null;
  }, [id]);
  useEffect(() => {
    interrupt();
    setDraft((d) => (d?.snapshot === JSON.stringify(week) ? d : undefined));
  }, [week, s]);
  useEffect(() => {
    const hide = () => {
      if (document.hidden) interrupt();
    };
    const key = (e: KeyboardEvent) => {
      if (["Escape", "F8", "F9"].includes(e.key)) interrupt();
    };
    window.addEventListener("keydown", key);
    document.addEventListener("visibilitychange", hide);
    return () => {
      turn.current?.abort();
      window.removeEventListener("keydown", key);
      document.removeEventListener("visibilitychange", hide);
    };
  }, []);
  function move(to: number, result: Outcome) {
    clear();
    const proposal = exchange(week, id, s, to);
    if (!proposal)
      return result(
        "这个班次已锁定，或找不到合适的接班人。请换一个空位。",
        true,
      );
    setDraft({
      person: id,
      snapshot: JSON.stringify(week),
      from: s,
      choices: [proposal],
      selected: proposal,
    });
    result(
      proposal.changes
        .map(
          (c) =>
            staff[c.person].name +
            " 从" +
            spokenSlot(c.from) +
            "改到" +
            spokenSlot(c.to),
        )
        .join("。") + "。核对后请确认调班。",
    );
  }
  function direct(text: string, result: Outcome) {
    const c = compact(text);
    if (reset.test(c)) {
      clear();
      result("对话已清空，班表保持不变。");
      return true;
    }
    if (
      cancel.test(c) ||
      (draft &&
        /^(?:我|那|先|暂时|现在|还是|先暂时)*(?:不要|不想|不必|别|不|不用|不能)(?:确认|确定)?(?:这个方案|调班|换班|对调|换|调|改|调整)?(?:了|吧)?$/.test(
          c,
        ))
    ) {
      setDraft(undefined);
      setHistory([]);
      result("好的，没有改动班表。", false, "好的，班表没动。");
      return true;
    }
    if (/^(?:撤销调班|撤回调班|撤销刚才的调班)$/.test(c)) {
      const backup = undo.current;
      if (
        !backup ||
        backup.person !== id ||
        JSON.stringify(read()) !== backup.after
      ) {
        result("没有可撤销的调班，或记录已有变化。", true);
        return true;
      }
      save(backup.before);
      navigate(id, backup.from);
      undo.current = null;
      clear();
      result(
        "已撤销刚才的调班，恢复到" + spokenSlot(backup.from) + "。",
        false,
        "已经换回来了，还是原来的时间。",
      );
      return true;
    }
    if (
      draft?.review !== undefined &&
      /^(?:切换核对|切换后核对|切换过去核对|切换到伙伴\d+核对)$/.test(c)
    ) {
      if (draft.snapshot !== JSON.stringify(read())) {
        clear();
        result("班表有变，我们重新核对一下。", true);
        return true;
      }
      transfer.current = draft;
      navigate(draft.review, draft.selected?.from);
      result(
        "已切换至" +
          staff[draft.review].name +
          "。核对这两班，合适就说“确认调班”。",
      );
      return true;
    }
    const followup =
      draft?.pair &&
      draft.selected &&
      draft.review === undefined &&
      history.at(-1)?.reply.includes("只对调这两班") &&
      /^(可以|可以的|就这样吧|行就这样|好就这么换|这样可以|可以换|就这样换)$/.test(
        c,
      );
    if (!accept.test(c) && !followup) return false;
    if (draft?.review !== undefined) {
      result(
        "需要" + staff[draft.review].name + " 核对可用时间，请先说“切换核对”。",
        true,
      );
      return true;
    }
    if (!draft?.selected) {
      result("还没有选定调班方案。先告诉我想换哪一班吧。", true);
      return true;
    }
    const before = read(),
      next = commit(before, id, draft);
    if (!next) {
      clear();
      result("班表或打卡记录变了，刚才的方案已失效。我们重新查一下吧。", true);
      return true;
    }
    const q = draft.selected;
    undo.current = {
      before,
      after: JSON.stringify(next),
      person: id,
      from: q.from,
    };
    save(next);
    navigate(id, q.to);
    clear();
    if (draft.pair) {
      const [a, b] = q.changes;
      const slot = (n: number) => spokenSlot(n).slice(0, 2);
      const summary = q.changes
        .map((c) => staff[c.person].name + " 改到" + spokenSlot(c.to))
        .join("，");
      const speech =
        a.to % 4 === b.to % 4
          ? "换好啦。" +
            staff[a.person].name +
            slot(a.to) +
            "来，" +
            staff[b.person].name +
            slot(b.to) +
            "来，都是" +
            ["早上九点", "上午十一点", "下午一点", "下午三点"][a.to % 4] +
            "。"
          : "换好啦。" + summary + "。";
      result(
        "调班成功。" + summary + "。其他人不变，可说“撤销调班”。",
        false,
        speech,
      );
      return true;
    }
    result(
      "调班成功。" +
        staff[id].name +
        " 从" +
        spokenSlot(q.from) +
        "换到" +
        spokenSlot(q.to) +
        "。需要恢复时可以说“撤销调班”。",
    );
    return true;
  }
  async function ask(text: string, result: Outcome) {
    if (!text.trim()) return result("告诉我你想怎么安排吧。");
    const ctl = new AbortController();
    turn.current = ctl;
    setBusy(true);
    try {
      const r = await service(
        "agent",
        JSON.stringify({
          text,
          history: history.slice(-4),
          name: agent === "quick" ? "小简" : "小禾",
          context: notes(week, id),
          discussing: !!draft,
        }),
        ctl.signal,
      );
      const model = await r.json();
      if (ctl.signal.aborted || turn.current !== ctl) return;
      if (JSON.stringify(read()) !== JSON.stringify(week)) {
        clear();
        return result("班表刚刚有更新，请重新说一次。", true);
      }
      let response = consult(
        week,
        id,
        s,
        text,
        model.tool,
        model.answer,
        draft,
        history,
      );
      if (response.rank && response.draft?.choices.length) {
        const options = response.draft.choices
          .slice(0, 12)
          .map((q) => spokenSlot(q.to) + "，调整" + q.changes.length + "人");
        const rank = await service(
          "agent",
          JSON.stringify({
            text,
            history: history.slice(-3),
            context: notes(week, id),
            options,
          }),
          ctl.signal,
        );
        const { suggestion } = await rank.json();
        if (ctl.signal.aborted || turn.current !== ctl) return;
        if (JSON.stringify(read()) !== JSON.stringify(week)) {
          clear();
          return result("班表有更新，请重新说一次。", true);
        }
        response = recommend(response.draft, suggestion);
      }
      setDraft(response.draft);
      if (response.employee !== undefined) navigate(response.employee);
      setHistory([
        ...history.slice(-5),
        { user: text, reply: response.message },
      ]);
      result(response.message, false, response.speech);
    } catch {
      if (!ctl.signal.aborted)
        result("本机语言模型暂时未能回答。没有修改班表，请稍后再试。", true);
    } finally {
      if (turn.current === ctl) {
        turn.current = null;
        setBusy(false);
      }
    }
  }
  return {
    draft,
    busy,
    history,
    ask,
    direct,
    clear,
    interrupt,
    move,
    canUndo:
      !!undo.current &&
      undo.current.person === id &&
      undo.current.after === JSON.stringify(week),
  };
}

const ord = "一二三四五六七";
export function ShiftPanel({
  draft,
  run,
}: {
  draft: Discussion;
  run: (t: string) => void;
}) {
  const q = draft.selected;
  return (
    <div className="plan34" aria-label="调班方案">
      <div className="planHead34">
        <strong>
          {q
            ? "请核对调班方案"
            : draft.pair
              ? "两位伙伴的班次"
              : draft.from == null
                ? "想调走哪一班？"
                : "原班次 · " + slotName(draft.from)}
        </strong>
        <span>尚未修改班表</span>
      </div>
      {q ? (
        <>
          <div className="moves34">
            {q.changes.map((c) => (
              <div key={c.person}>
                <b>{staff[c.person].name}</b>
                <span>{slotName(c.from)}</span>
                <ArrowRight size={16} aria-label="换到" />
                <span>{slotName(c.to)}</span>
              </div>
            ))}
          </div>
          <p>
            {draft.pair
              ? "确认后，" +
                staff[q.changes[0].person].name +
                " 的可用时段将移除原班次，新时段成为首选。" +
                staff[q.changes[1].person].name +
                " 已申报接手的时段。其余班次不变。"
              : "确认后，你的可用时段将移除原班次，新班次成为首选。其他伙伴只在已申报时段内轮换，每个人的班数不变。"}
          </p>
          <div className="row wrap">
            {draft.review !== undefined ? (
              <button className="go" onClick={() => run("切换核对")}>
                切换到{staff[draft.review].name} 核对
              </button>
            ) : (
              <button className="go" onClick={() => run("确认调班")}>
                <Check size={18} />
                确认调班
              </button>
            )}
            {draft.choices.length > 1 && (
              <button onClick={() => run("换一个")}>看其他方案</button>
            )}
            <button onClick={() => run("取消调班")}>取消调班</button>
          </div>
        </>
      ) : (
        <div className="row wrap">
          {draft.sources?.map((t, i) => (
            <button key={t} onClick={() => run("第" + ord[i] + "个")}>
              {i + 1} · {slotName(t)}
            </button>
          ))}
          {draft.pair
            ? draft.choices.map((item, i) => (
                <button key={i} onClick={() => run("选第" + (i + 1) + "组")}>
                  {i + 1} · {slotName(item.from)} ↔ {slotName(item.to)}
                </button>
              ))
            : draft.choices.slice(0, 3).map((item, i) => (
                <button
                  key={item.to}
                  onClick={() => run("选第" + ord[i] + "个")}
                >
                  {i + 1} · {slotName(item.to)}{" "}
                  <small>
                    {item.changes.length === 1
                      ? "空班"
                      : item.changes.length + " 人调整"}
                  </small>
                </button>
              ))}
          {!draft.pair && draft.choices.length > 3 && (
            <button onClick={() => run("换一批")}>更多方案</button>
          )}
          <button onClick={() => run("取消调班")}>取消调班</button>
        </div>
      )}
    </div>
  );
}
