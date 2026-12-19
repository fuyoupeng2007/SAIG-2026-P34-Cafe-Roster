import { useEffect, useRef, useState } from "react";
import { slotName, spokenSlot, staff, type Week } from "./engine";
import { vacancyTargets } from "./shiftAgent";
import { fillLimits, previewFill, type Fill } from "./vacancy";

const name = (i: number) => staff[i].name;
type Draft = {
  person?: number;
  options?: number[];
  proposal?: Fill;
  summary: string;
};
export function useVacancies(
  week: Week,
  id: number,
  s: number,
  empty: number[],
  read: () => Week,
  save: (w: Week) => void,
  open: () => void,
  select: (t: number) => void,
) {
  const [draft, show] = useState<Draft>();
  const [undo, setUndo] = useState<{
    change: Fill;
    slot: number;
    id: number;
  }>();
  const panel = useRef<HTMLDivElement>(null);
  const canUndo = undo?.id === id && undo.change.after === week;
  useEffect(() => {
    show(undefined);
  }, [week, id, s]);
  useEffect(() => {
    if (draft && panel.current) {
      panel.current.focus({ preventScroll: true });
      panel.current.scrollIntoView({ block: "nearest" });
    }
  }, [draft]);
  function handle(
    text: string,
    result: (message: string, error?: boolean) => void,
  ) {
    const raw = text.normalize("NFKC").replace(/[。！!，,、？?\s]/g, "");
    const claim = /^#claim(\d+)(?:-(\d+))?$/.exec(raw);
    const confirm =
      /^(?:请|帮我|请帮我)?(?:确认|确定)(?:认领|补班|填满空班|补满空班|接班)$/.test(
        raw,
      );
    const cancel =
      /^(?:取消补班|取消认领|取消接班)$/.test(raw) ||
      (draft &&
        /^(?:取消|算了|保持原样|先等等)$|^(?:暂时|先)?(?:别|不要|不想|不用|不)/.test(
          raw,
        ));
    const revert = /^(?:帮我)?撤销(?:补班|认领|填班)$/.test(raw);
    if (cancel) {
      show(undefined);
      result("已取消补班，原班表不变。");
      return true;
    }
    if (
      confirm &&
      draft?.proposal &&
      (draft.person === undefined) === /认领|接班/.test(raw)
    ) {
      result(
        draft.person === undefined
          ? "当前是批量补班，请核对后说确认补班。"
          : "当前是单个空班，请核对后说确认认领。",
        true,
      );
      return true;
    }
    if (confirm || revert) {
      const change =
        revert && canUndo ? undo.change : !revert ? draft?.proposal : undefined;
      if (!change || !change.added.length) {
        result(
          revert ? "没有可撤销的补班。" : "请先选择空班，核对方案后再确认。",
          true,
        );
        return true;
      }
      if (
        JSON.stringify(read()) !==
        JSON.stringify(revert ? change.after : change.before)
      ) {
        show(undefined);
        setUndo(undefined);
        result("记录已更新，请重新核对班表。", true);
        return true;
      }
      open();
      show(undefined);
      if (revert && undo) {
        save(change.before);
        select(undo.slot);
        setUndo(undefined);
        result("已撤销刚才的补班，恢复原班表。");
      } else {
        save(change.after);
        setUndo({ change, slot: s, id });
        const a = change.added[0];
        if (
          draft?.person === id &&
          week.records[s]?.started == null &&
          week.records[s]?.pausedAt == null
        )
          select(a.time);
        const left = change.remaining.length;
        result(
          (draft?.person !== undefined
            ? name(a.person) + " 已认领" + spokenSlot(a.time)
            : "已补上 " + change.added.length + " 个空班") +
            "，原班保留。" +
            (left ? "还剩 " + left + " 个空班。" : "28 班已排满。"),
        );
      }
      return true;
    }
    if (
      /^(?:什么是空班|空班是什么(?:意思)?|空班什么意思|空班是啥(?:意思)?)$/.test(
        raw,
      )
    ) {
      result(
        "空班是还没人值班的时段。点空班可以认领，原班保留。也可以说，一键补满空班。",
      );
      return true;
    }
    const bulk =
      /(?:补满|填满|排满|补齐|填上|补上|排上|填好|一键布满).*(?:空班|空位)|(?:空班|空位).*(?:填满|补满|排满|补齐|全部填|都填|都补|都排)|一键补班/.test(
        raw,
      );
    const follow =
      draft?.options &&
      /^(?:就|我选|选|我要|那就|要|改成)*(?:周|星期|礼拜|今天|明天|后天|上午|下午|早上|中午|[\d一二三四五六七八九十]+点)/.test(
        raw,
      );
    if (
      !claim &&
      !follow &&
      !bulk &&
      !/认领|接个?空班|填个?空班|补个?空班|接一班|空班.*(?:我来|给我|我接|我上)|^补班$/.test(
        raw,
      )
    )
      return false;
    if (/不要|不用|不想|别|不接|不认领/.test(raw)) {
      result("好的，原班表不变。");
      return true;
    }
    open();
    show(undefined);
    if (!empty.length) {
      result("28 班已排满，没有空班了。");
      return true;
    }
    const { people, spans } = vacancyTargets(raw);
    if (people.length > 1 || people.some((i) => !staff[i])) {
      result("请一次选择一位伙伴，编号从 01 到 20。", true);
      return true;
    }
    const group =
      bulk &&
      !people.length &&
      !/我来|我接|我上|给我|我认领/.test(raw) &&
      (!spans.length || /都|全部|所有|一键/.test(raw));
    const person = group
      ? undefined
      : claim?.[2] !== undefined
        ? Number(claim[2])
        : (people[0] ?? (follow ? draft?.person : undefined) ?? id);
    const options = claim
      ? [+claim[1]]
      : empty.filter(
          (t) =>
            (!follow || draft?.options?.includes(t)) &&
            (!spans.length || spans.flat().includes(t)),
        );
    if (!options.length) {
      result("这个时间没有空班。可点班表中的空班，或说一键补满空班。", true);
      return true;
    }
    if (person !== undefined && options.length > 1) {
      const summary =
        "请为" +
        name(person) +
        "选择一个空班，可说星期和时间。" +
        options.map(spokenSlot).join("、") +
        "。";
      show({ person, options, summary });
      result(summary);
      return true;
    }
    try {
      if (
        person !== undefined &&
        person !== id &&
        (!week.slots[person]?.includes(options[0]) ||
          week.plan[person].length >= fillLimits(week)[person])
      )
        throw Error(
          "这位伙伴未申报该时段或已达上限。请切换到本人核对可用时间。",
        );
      const p = previewFill(week, person, options[0], options);
      if (!p.added.length) {
        result(
          "按申报时段和每周上限暂时无法补班。可点空班自己认领，或修改可用时段。",
          true,
        );
        return true;
      }
      const summary =
        (person === undefined
          ? "可补 " +
            p.added.length +
            " 班，补后剩 " +
            p.remaining.length +
            " 个空班"
          : name(person) + " 将认领" + spokenSlot(options[0])) +
        "，原班保留。" +
        (p.extended ? "该时段将加入本人可用时间。" : "") +
        (p.raised.length
          ? person === undefined
            ? p.raised.length + " 人的每周上限将提高。"
            : "每周上限将调至 " + p.after.caps[person] + " 班。"
          : "") +
        "请核对后说" +
        (group ? "确认补班" : "确认认领") +
        "。";
      show({ person, proposal: p, summary });
      result(summary);
      return true;
    } catch (e) {
      result((e as Error).message, true);
      return true;
    }
  }
  const p = draft?.proposal;
  function render(run: (text: string) => void, moving: boolean) {
    const selectedTime = p?.added[0].time;
    const limits = draft?.person !== undefined && p ? fillLimits(week) : null;
    return (
      <div className="vacancies34">
        <div className="row wrap">
          <strong>
            {empty.length ? "空班 " + empty.length + " 个" : "28 班已排满"}
          </strong>
          {empty.length > 0 && (
            <span>
              {moving
                ? "选目标班，确认后原班会移走。"
                : "空班还没人值班。点空班认领，保留原班。"}
            </span>
          )}
          {!!empty.length &&
            !moving &&
            (!draft || draft.person !== undefined) && (
              <button className="go" onClick={() => run("一键补满空班")}>
                一键补满空班
              </button>
            )}
          {canUndo && !draft && (
            <button onClick={() => run("撤销补班")}>撤销补班</button>
          )}
        </div>
        {draft && (
          <div
            className="review34"
            tabIndex={-1}
            role="region"
            aria-label={draft.summary}
            ref={panel}
          >
            {draft.options && (
              <>
                <strong>为{name(draft.person!)}选一个空班</strong>
                <div className="row wrap">
                  {draft.options.map((t) => (
                    <button
                      key={t}
                      onClick={() => run("#claim" + t + "-" + draft.person)}
                    >
                      {slotName(t)}
                    </button>
                  ))}
                </div>
              </>
            )}
            {p && (
              <>
                <strong>
                  {draft.person === undefined
                    ? "可补 " +
                      p.added.length +
                      " 班 · 按申报时段分配，原班保留"
                    : "认领空班 · 保留原班"}
                </strong>
                <ul>
                  {p.added.map(({ time, person }) => (
                    <li key={time}>
                      {slotName(time)}　<b>{name(person)}</b>
                      {p.raised.includes(person) && (
                        <small>
                          　周上限 {week.caps[person]} → {p.after.caps[person]}{" "}
                          班
                        </small>
                      )}
                    </li>
                  ))}
                </ul>
                {limits && selectedTime !== undefined && (
                  <label className="assign34">
                    接班伙伴
                    <select
                      value={draft.person}
                      onChange={(event) =>
                        run("#claim" + selectedTime + "-" + event.target.value)
                      }
                    >
                      {staff
                        .filter(
                          ({ id: i }) =>
                            i === id ||
                            (week.slots[i].includes(selectedTime) &&
                              week.plan[i].length < limits[i]),
                        )
                        .map(({ id: i, name }) => (
                          <option key={i} value={i}>
                            {name}
                            {i === id ? "（本人）" : " · 已申报"}
                          </option>
                        ))}
                    </select>
                  </label>
                )}
                {p.extended && <p>确认后，这个时段也会加入你的可用时间。</p>}
                {draft.person === undefined && p.remaining.length > 0 && (
                  <p>
                    还有 {p.remaining.length}{" "}
                    个空班。可逐个认领，或修改可用时间和上限后再补。
                  </p>
                )}
              </>
            )}
            <div className="row wrap">
              {p && (
                <button
                  className="go"
                  onClick={() =>
                    run(draft.person === undefined ? "确认补班" : "确认认领")
                  }
                >
                  {draft.person === undefined ? "确认补班" : "确认认领"}
                </button>
              )}
              <button onClick={() => run("取消补班")}>取消补班</button>
            </div>
          </div>
        )}
      </div>
    );
  }
  return { handle, render, draft, close: () => show(undefined) };
}
