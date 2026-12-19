import {
  staff,
  times,
  spokenSlot,
  auditPlan,
  duration,
  cents,
  type Week,
} from "./engine.ts";

export type Change = { person: number; from: number; to: number };
export type Proposal = { from: number; to: number; changes: Change[] };
export type Discussion = {
  person: number;
  snapshot: string;
  from?: number;
  targets?: number[];
  partner?: number;
  pair?: [number, number];
  review?: number;
  choices: Proposal[];
  selected?: Proposal;
  sources?: number[];
  excluded?: number[];
};
export type Answer = {
  message: string;
  draft?: Discussion;
  employee?: number;
  rank?: boolean;
  speech?: string;
};
export type ChatLine = { user: string; reply: string };
const owner = (w: Week, t: number) =>
  w.plan.findIndex((row) => row.includes(t));
const pinned = (w: Week, t: number) => {
  const r = w.records[t];
  return (
    !r ||
    r.inAt != null ||
    r.trained != null ||
    r.started != null ||
    r.closed ||
    r.ms > 0
  );
};
const describe = (t: number) => spokenSlot(t).replace(" 0", " ");
const list = (row: number[]) => row.map(describe).join("、") || "暂无";
const name = (i: number) => staff[i].name;

// Follow the shortest chain of people who can take the vacated shift.
// Each employee keeps their number of shifts. Only the requester can offer a new time.
export function exchange(
  w: Week,
  id: number,
  from: number,
  to: number,
  partner?: number,
): Proposal | undefined {
  if (
    !times.includes(from) ||
    !times.includes(to) ||
    owner(w, from) !== id ||
    owner(w, to) === id ||
    pinned(w, from) ||
    pinned(w, to)
  )
    return;
  if (partner !== undefined && owner(w, to) !== partner) return;
  const first = { person: id, from, to };
  if (owner(w, to) < 0) return { from, to, changes: [first] };
  const queue = [{ at: to, changes: [first] }],
    seen = new Set<number>([to]);
  let vacancy: Proposal | undefined;
  for (const path of queue) {
    const p = owner(w, path.at);
    if (p < 0 || path.changes.some((c) => c.person === p)) continue;
    for (const next of w.slots[p]) {
      const changes = [...path.changes, { person: p, from: path.at, to: next }];
      if (next === from) return { from, to, changes };
      if (
        partner === undefined &&
        !vacancy &&
        !pinned(w, next) &&
        owner(w, next) < 0
      )
        vacancy = { from, to, changes };
      if (
        partner !== undefined ||
        seen.has(next) ||
        pinned(w, next) ||
        owner(w, next) < 0 ||
        changes.some((c) => c.person === owner(w, next))
      )
        continue;
      seen.add(next);
      queue.push({ at: next, changes });
    }
    if (vacancy) return vacancy;
  }
}
export function commit(
  w: Week,
  id: number,
  draft: Discussion,
): Week | undefined {
  const choice = draft.selected;
  if (
    !choice ||
    draft.review !== undefined ||
    draft.person !== id ||
    draft.snapshot !== JSON.stringify(w)
  )
    return;
  const check = exchange(w, id, choice.from, choice.to, draft.partner);
  if (!check || JSON.stringify(check) !== JSON.stringify(choice)) return;
  const plan = w.plan.map((row) => [...row]),
    slots = w.slots.map((row) => [...row]);
  for (const { person, from, to } of check.changes) {
    plan[person] = plan[person].map((t) => (t === from ? to : t));
  }
  slots[id] = [
    choice.to,
    ...slots[id].filter((t) => t !== choice.from && t !== choice.to),
  ];
  const a = auditPlan(slots, plan, w.caps);
  if (a.outside || a.over || a.duplicate || a.count !== w.plan.flat().length)
    return;
  return { ...w, plan, slots };
}

function number(s: string) {
  const d = "零一二三四五六七八九";
  s = s.replace("两", "二").replace(/^零(?=.)/, "");
  if (/^\d+$/.test(s)) return +s;
  const [a, b] = s.split("十");
  return b === undefined
    ? d.indexOf(a)
    : (a ? d.indexOf(a) : 1) * 10 + (b ? d.indexOf(b) : 0);
}

const badge = "[零〇幺一二两三四五六七八九十\\d]+";
const swapWords =
  /对调|调换|互调|互换|交换|换班|调班|倒班|串班|调个班|换个班|换一下|调一下|换一换|调一调|换下|换.*班|轮换|顶班|代班/;
function named(text: string) {
  // Keep every badge. A bare second number inherits "伙伴" from the first.
  const normalized = text
    .replace(/〇/g, "零")
    .replace(/幺/g, "一")
    .replace(new RegExp("(" + badge + ")号(?:伙伴|员工)", "g"), "伙伴$1")
    .replace(
      new RegExp(
        "((?:伙伴|员工)" +
          badge +
          "号?)(和|跟|与|还有|以及|同)(" +
          badge +
          ")(?![点时])",
        "g",
      ),
      "$1$2伙伴$3",
    );
  const ids = Array.from(
    normalized.matchAll(
      new RegExp(
        "(?:伙伴|员工|同事)第?(" + badge + ")号?|(" + badge + ")号",
        "g",
      ),
    ),
    (m) => number(m[1] ?? m[2]) - 1,
  );
  if (!ids.length && swapWords.test(text)) {
    const pair = normalized.match(
      new RegExp(
        "(?:^|把|让|给|帮|请)(" +
          badge +
          ")(?:和|跟|与|同)(" +
          badge +
          ")(?![点时])",
      ),
    );
    if (pair) return [number(pair[1]) - 1, number(pair[2]) - 1];
  }
  return ids;
}
function who(text: string) {
  return named(text)[0];
}
const spokenTime = (t: number) =>
  "周" +
  "一二三四五六日"[Math.floor(t / 4)] +
  ["早上九点", "上午十一点", "下午一点", "下午三点"][t % 4];
function moveText(q: Proposal) {
  return q.changes
    .map((x) => name(x.person) + " 改到" + spokenTime(x.to))
    .join("，");
}
function pairPreview(base: Discussion, q: Proposal): Answer {
  const actor = q.changes[0].person;
  const review = actor === base.person ? undefined : actor;
  const message = moveText(q) + "。";
  return {
    draft: {
      ...base,
      from: q.from,
      partner: q.changes[1].person,
      selected: q,
      review,
    },
    message:
      message +
      (review !== undefined
        ? "请先切换到" + name(actor) + " 核对新时段，班表还没改。"
        : "只对调这两班。合适的话，说“确认调班”。"),
    speech: review === undefined ? message + "这样换，可以吗？" : undefined,
  };
}
function planPair(
  w: Week,
  id: number,
  pair: [number, number],
  spans: Span[],
): Answer {
  const [a, b] = pair;
  if (a === b) return { message: "这两个编号是同一位伙伴。你想和几号换班？" };
  if (!staff[a] || !staff[b])
    return { message: "班表里只有一到二十号伙伴，请核对编号。" };
  const base: Discussion = {
    person: id,
    pair,
    snapshot: JSON.stringify(w),
    choices: [],
  };
  const summary =
    name(a) +
    " 的班是" +
    list(w.plan[a]) +
    "，" +
    name(b) +
    " 的班是" +
    list(w.plan[b]) +
    "。";
  if (!w.plan[a].length || !w.plan[b].length)
    return {
      message:
        name(!w.plan[a].length ? a : b) + " 这周没有排班，暂时不能对调。",
    };
  if (spans.length > 2 || spans.some((x) => !x.values.length))
    return { draft: base, message: summary + "要对调的是哪两班？" };
  // The two times may be spoken in either order. Resolve them against the actual owners.
  const fits = (x: number, y: number) =>
    spans.every((s, i) => s.values.includes(i === 0 ? x : y));
  const matches = w.plan[a]
    .flatMap((x) => w.plan[b].map((y) => [x, y] as const))
    .filter(([x, y]) => fits(x, y) || fits(y, x));
  if (!matches.length)
    return {
      draft: base,
      message: "这两个时间和班表对不上。" + summary + "你想换哪两班？",
    };
  const free = matches.filter(([x, y]) => !pinned(w, x) && !pinned(w, y));
  if (!free.length)
    return {
      message: "这两班里有一班已经打卡或计时，不能再对调。",
      draft: base,
    };
  const picks: Proposal[] = [];
  for (const [x, y] of free) {
    const first = exchange(w, a, x, y, b),
      second = exchange(w, b, y, x, a);
    // If one person has not declared the destination, only that person can approve a change to their own availability.
    const choice = id === b ? (second ?? first) : (first ?? second);
    if (choice) picks.push(choice);
  }
  if (!picks.length) {
    const [x, y] = free[0];
    return {
      draft: base,
      message:
        name(a) +
        " 没申报" +
        describe(y) +
        "，" +
        name(b) +
        " 也没申报" +
        describe(x) +
        "。请先核对可用时间，暂时不能直接互换。",
    };
  }
  base.choices = picks;
  if (picks.length === 1) return pairPreview(base, picks[0]);
  return {
    draft: base,
    message:
      summary +
      "可以对调的有" +
      picks.length +
      "组。想选哪一组？也可以说具体的时间。",
  };
}

function norm(text: string) {
  return text
    .normalize("NFKC")
    .replace(/[\s，。！？,.?!、]/g, "")
    .replace(
      /(?:星期|礼拜|周)([1-7一二三四五六日天])/g,
      (_, d) =>
        "周" + (d === "天" ? "日" : Number(d) ? "一二三四五六日"[+d - 1] : d),
    )
    .replace(
      /(?:今天|明天|后天)/g,
      (m) =>
        "周" +
        "日一二三四五六"[
          (new Date().getDay() + ["今天", "明天", "后天"].indexOf(m)) % 7
        ],
    )
    .replace(/(\d\d?):00/g, "$1点")
    .replace(/周末两天/g, "周末");
}
type Span = { pos: number; values: number[]; label: string };
function mentions(text: string): Span[] {
  text = text
    .replace(/(早|晚)一点/g, "$1些")
    .replace(
      /([一二三四五六七八九十零\d]+)点(?:至|到|[-–])([一二三四五六七八九十零\d]+)点/g,
      (all, a, b) => (number(b) - number(a) === 2 ? a + "点" : all),
    );
  const spans: Span[] = [];
  for (const match of text.matchAll(
    /(周[一二三四五六日末]|工作日|平时)?(?:的)?(早上|上午|早晨|早班|中午|下午|晚班|晚上|夜里)?(?:的)?([一二三四五六七八九十两零\d]+[点时]半?)?/g,
  )) {
    let [, day, part, at] = match;
    if (!day && !part && !at) continue;
    const days =
      day === "周末"
        ? [5, 6]
        : day === "工作日" || day === "平时"
          ? [0, 1, 2, 3, 4]
          : day
            ? ["一二三四五六日".indexOf(day[1])]
            : [0, 1, 2, 3, 4, 5, 6];
    let hour = at ? number(at.replace(/[点时]半?/, "")) : -1;
    if (at && hour <= 5 && !["早上", "上午", "早晨"].includes(part)) hour += 12;
    const hours = at
      ? at.endsWith("半") ||
        (/早上|上午|早晨/.test(part) && hour >= 12) ||
        /晚上|夜里/.test(part)
        ? []
        : [hour]
      : part === "早班"
        ? [9]
        : part === "晚班"
          ? [15]
          : part === "下午"
            ? [13, 15]
            : part === "中午"
              ? [11, 13]
              : part === "晚上" || part === "夜里"
                ? []
                : part
                  ? [9, 11]
                  : [9, 11, 13, 15];
    spans.push({
      pos: match.index!,
      values: times.filter(
        (t) =>
          days.includes(Math.floor(t / 4)) && hours.includes(9 + 2 * (t % 4)),
      ),
      label: match[0],
    });
  }
  return spans;
}
export function vacancyTargets(text: string) {
  const clean = norm(text);
  return {
    people: named(clean),
    spans: mentions(clean).map((span) => span.values),
  };
}
const preferTarget =
  /(?:调到|换到|换成|改成|改到|挪到|调成|挪去|安排到|安排在|调去|放在|换去|想上|想改|想调到|放到|移到|能上|可以上|希望是|想要|我选|选在|就要|就选|想在|想换个)(?:下个|这|本)?$/;
const cannot =
  /有事|没空|去不了|上不了|来不了|不行|不方便|不想|不能|请假|没法|去医院|不在|脱不开身|不太方便|赶不上|要陪|要去|出差|冲突|错开|调走|换掉|调掉/;
function preview(draft: Discussion, selected: Proposal): Answer {
  const extra =
    selected.changes.length === 1
      ? "原时段会空出来。"
      : selected.changes.at(-1)?.to !== selected.from
        ? "原班次会空出，接班人改到已申报的空班。"
        : selected.changes.length === 2
          ? "和" + name(selected.changes[1].person) + "互换。"
          : "这次需要 " + selected.changes.length + " 位伙伴轮换。";
  return {
    draft: { ...draft, selected },
    message:
      "把" +
      describe(selected.from) +
      "换到" +
      describe(selected.to) +
      "。" +
      extra +
      "还没改，合适就说“确认调班”。",
  };
}
function choose(draft: Discussion, lead = ""): Answer {
  const options = draft.choices.slice(0, 3);
  return {
    draft,
    message:
      lead +
      "可以换到" +
      options.map((x) => describe(x.to)).join("、") +
      "。你想选哪一个？",
  };
}
export function planShift(
  w: Week,
  id: number,
  current: number,
  raw: string,
  prev?: Discussion,
): Answer {
  const text = norm(raw);
  const people = named(text);
  if (prev && (prev.snapshot !== JSON.stringify(w) || prev.person !== id))
    return { message: "班表有变，请重新告诉我你想调哪一班。" };
  if (people.length > 2 && new Set(people).size > 2)
    return { message: "这里有三位以上伙伴。请先选出要直接互换的两位。" };
  if (people.length > 1)
    return planPair(
      w,
      id,
      [people[0], people.find((n) => n !== people[0]) ?? people[1]],
      mentions(text),
    );
  if (prev?.pair) {
    const p = prev.pair;
    if (
      prev.selected &&
      /为什么|怎么换|影响|谁来|谁接|具体|怎么看|哪些人|跟谁|和谁/.test(text)
    )
      return {
        draft: prev,
        message: moveText(prev.selected) + "。其他人的班次不变。",
      };
    const pick = text.match(
      /^(?:我想|我|就)?(?:选|选择|要|用)?(?:方案|第)?([一二三四五六七两\d]+)(?:个|组|号|个方案)?(?:吧)?$/,
    );
    if (pick && prev.choices.length) {
      const choice = prev.choices[number(pick[1]) - 1];
      if (choice) return pairPreview(prev, choice);
      return { draft: prev, message: "没有这一组，请再看看上面的时间。" };
    }
    if (/换一个|换一批|还有别的|其他方案/.test(text)) {
      const more = prev.choices.filter((q) => q !== prev.selected);
      if (!more.length)
        return {
          draft: prev,
          message: "这两位暂时只有这一种换法。还想查谁的班？",
        };
      return pairPreview({ ...prev, choices: more }, more[0]);
    }
    const both: [number, number] =
      people.length && !p.includes(people[0])
        ? [p.includes(id) ? id : p[0], people[0]]
        : p;
    return planPair(w, id, both, mentions(text));
  }
  if (
    people.length === 1 &&
    people[0] !== id &&
    /对调|互调|交换|互换|调换/.test(text)
  )
    return planPair(w, id, [id, people[0]], mentions(text));
  const mine = w.plan[id],
    movable = mine.filter((t) => !pinned(w, t));
  if (!mine.length)
    return {
      message: "你这周还没排到班。可以先说“修改时段”，补充有空的时间。",
    };
  if (!movable.length)
    return { message: "你的班次都已打卡或结算，不能调动。现有记录会保留。" };
  const base: Discussion = prev ?? {
    person: id,
    snapshot: JSON.stringify(w),
    choices: [],
  };
  if (base.snapshot !== JSON.stringify(w) || base.person !== id)
    return { message: "班表有变，请重新告诉我你想调哪一班。" };
  if (
    prev?.selected &&
    /为什么|怎么换|影响|谁来|谁接|具体|怎么看|哪些人|跟谁|和谁/.test(text)
  ) {
    return {
      draft: prev,
      message:
        prev.selected.changes
          .map(
            (x) =>
              name(x.person) +
              "从" +
              describe(x.from) +
              "换到" +
              describe(x.to),
          )
          .join("。") + "。每个人的班数不变。",
    };
  }
  const ordinal = text.match(
    /^(?:我就|我想|那就|我|那|就)?(?:选择|选|要|换成|用|换到)?(?:方案|第)?([一二三四五六七两\d])(?:号方案|个方案|个|项|种|班|个吧|个就好|吧|号)?$/,
  );
  if (prev?.choices.length && ordinal) {
    const q = prev.choices[number(ordinal[1]) - 1];
    if (!q)
      return {
        draft: prev,
        message: "暂时没有这个编号，可以直接说你想要的时间。",
      };
    return preview(prev, q);
  }
  if (
    prev?.choices.length &&
    /换一批|其他方案|还有别的|再推荐|换一个|别的选择|再换个/.test(text)
  ) {
    const skip = prev.selected ? 1 : 3;
    const more = prev.choices
      .filter((q) => q !== prev.selected)
      .slice(prev.selected ? 0 : skip);
    if (more.length)
      return more.length === 1
        ? preview({ ...prev, choices: more }, more[0])
        : choose({ ...prev, choices: more, selected: undefined });
    return {
      message: "这些条件下暂时没有别的方案了。你还可以接受哪天？",
      draft: { ...prev, targets: undefined, choices: [], selected: undefined },
    };
  }
  let from = prev?.from,
    targets = prev?.targets,
    partner = (people[0] === id ? undefined : people[0]) ?? prev?.partner;
  let excluded = prev?.excluded ?? [];
  const spans = mentions(text);
  if (/不限|都行|都可以|随便|帮我选|你来选|推荐一个|其他人也行/.test(text)) {
    if (/不限|都行|都可以|随便/.test(text)) targets = undefined;
    if (/其他人也行/.test(text)) partner = undefined;
  }
  if (partner !== undefined && (!staff[partner] || partner === id))
    return { message: "请告诉我另一位伙伴的编号，一到二十。", draft: base };
  if (spans.some((q) => !q.values.length) || /\d+:\d\d/.test(text))
    return {
      message:
        "每天能从九点、十一点、十三点或十五点开始，每班两小时。换一个时间可以吗？",
      draft: { ...base, selected: undefined },
    };
  const preferLate =
    /晚点|晚一些|晚一点|晚两|别太早|睡会|睡个懒觉|起不来|睡懒觉|往后|推迟|稍晚|晚些|别让我那么早/.test(
      text,
    );
  const preferEarly = /早点|早一点|早一些|提前|往前|早些/.test(text);
  let old: Span | undefined, desired: Span | undefined;
  if (spans.length >= 2) {
    [old, desired] = spans;
    if (
      preferTarget.test(text.slice(0, old.pos)) ||
      (/(?:有空|能来|可以上)/.test(text.slice(old.pos, desired.pos)) &&
        cannot.test(text.slice(desired.pos)))
    )
      [old, desired] = [desired, old];
    if (spans.length > 2)
      return {
        message: "我们一次调整一班。先告诉我原来的班次，再说想换到哪天。",
        draft: { ...base, selected: undefined },
      };
  } else if (spans.length === 1) {
    const q = spans[0],
      prefix = text.slice(0, q.pos),
      matches = mine.some((t) => q.values.includes(t));
    if (
      preferTarget.test(prefix) ||
      /有空|方便上班|想去上班/.test(text.slice(q.pos)) ||
      (from !== undefined &&
        !cannot.test(text) &&
        !/原来|改调|改的是/.test(prefix))
    )
      desired = q;
    else if (
      cannot.test(text) ||
      matches ||
      /那一?班|这班|的班/.test(text.slice(q.pos)) ||
      prev?.sources
    )
      old = q;
    else desired = q;
  }
  if (desired) {
    const available = desired.values;
    const days = [...new Set((targets || []).map((t) => Math.floor(t / 4)))];
    targets =
      days.length === 1 && !/周|工作日|平时/.test(desired.label)
        ? available.filter((t) => Math.floor(t / 4) === days[0])
        : available;
    excluded = [];
  }
  if (old && cannot.test(text) && !desired) excluded = old.values;
  if (ordinal && prev?.sources) from = prev.sources[number(ordinal[1]) - 1];
  if (/这班|这一班|当前班|现在这/.test(text)) from = current;
  if (old) {
    const matches = mine.filter((t) => old!.values.includes(t));
    if (matches.length === 1) from = matches[0];
    else
      return {
        draft: {
          ...base,
          targets,
          partner,
          from: undefined,
          sources: matches.length ? matches : movable,
          selected: undefined,
          choices: [],
        },
        message:
          (matches.length
            ? "这个时间有好几班。"
            : "你在" + old.label + "没有班。") +
          "想调走哪班？" +
          list(matches.length ? matches : movable) +
          "。",
      };
  }
  if (from === undefined && movable.length === 1) from = movable[0];
  const draft: Discussion = {
    person: id,
    snapshot: base.snapshot,
    from,
    targets,
    partner,
    excluded,
    choices: [],
  };
  if (from === undefined)
    return {
      draft: { ...draft, sources: movable },
      message:
        "你想调走哪一班？" + list(movable) + "。也可以一起告诉我想换到哪天。",
      speech:
        movable.length === 2
          ? "你想换哪一班？" +
            spokenTime(movable[0]) +
            "，还是" +
            spokenTime(movable[1]) +
            "？"
          : undefined,
    };
  if (!movable.includes(from))
    return {
      message:
        "这班已经打卡或开始计时，不能调。可选的是" + list(movable) + "。",
      draft: { ...draft, from: undefined, sources: movable },
    };
  const candidates =
    targets ?? (partner !== undefined ? w.plan[partner] : w.slots[id]);
  const valid = candidates.filter(
    (t) =>
      !excluded.includes(t) &&
      (!preferLate || t % 4 > from! % 4) &&
      (!preferEarly || t % 4 < from! % 4),
  );
  const choices = valid
    .map((t) => exchange(w, id, from!, t, partner))
    .filter((q): q is Proposal => !!q)
    .sort(
      (a, b) =>
        a.changes.length - b.changes.length ||
        Number(w.slots[id].includes(b.to)) -
          Number(w.slots[id].includes(a.to)) ||
        a.to - b.to,
    );
  draft.choices = choices;
  if (!choices.length) {
    const reason =
      partner !== undefined
        ? name(partner) + " 和你没有能直接互换的班。"
        : targets?.every((t) => pinned(w, t))
          ? "目标班已打卡，不能调动。"
          : targets?.every((t) => mine.includes(t))
            ? "这个时间已经是你的班。"
            : "按目前的可用时段，找不到符合条件的接班人。";
    return {
      message: reason + "还有哪天方便？",
      draft: { ...draft, partner: undefined, targets: undefined },
    };
  }
  if (choices.length === 1) return preview(draft, choices[0]);
  if (
    /帮我选|你来选|推荐一个|最合适|最少|随便|帮我挑|帮我推荐|你觉得|你选|推荐一下/.test(
      text,
    )
  )
    return { ...choose(draft), rank: true };
  return choose(draft, "调走" + describe(from) + "，");
}

export function recommend(draft: Discussion, index: number | null): Answer {
  if (index === null || !draft.choices[index])
    return choose(draft, "还不确定哪班适合你。");
  const q = draft.choices[index],
    result = preview(draft, q);
  result.message = "我的建议是，" + result.message;
  return result;
}
export function notes(w: Week, id: number) {
  const mine = w.plan[id];
  const now = Date.now();
  const earned =
    mine.reduce((s, t) => s + cents(duration(w.records[t], now)), 0) / 100;
  return (
    name(id) +
    "，本周班次：" +
    list(mine) +
    "。可用时段：" +
    list(w.slots[id]) +
    "。已有工时的模拟金额" +
    earned.toFixed(2) +
    "元。每小时30元，按实际工时结算。点击上班打卡就能计时，培训单独打卡。"
  );
}
export function consult(
  w: Week,
  id: number,
  current: number,
  raw: string,
  tool: string,
  answer: string,
  draft?: Discussion,
  history: ChatLine[] = [],
): Answer {
  const text = norm(raw);
  const previous = history.at(-1)?.user;
  const spans = mentions(text);
  const requested =
    who(text) ??
    (/他|她|这位|那位/.test(text) && previous
      ? who(norm(previous))
      : undefined);
  const i = requested ?? id;
  if (!staff[i])
    return { message: "这里只有一到二十号伙伴。你想查哪一位？", draft };
  const mine = w.plan[i];
  if (
    /^(?:我)?(?:暂时|先)?(?:不要|不用|别|不想|取消|不|停止)(?:再)?(?:换班|调班|调|换|改班|改)(?:了|吧)?$/.test(
      text,
    )
  )
    return { message: "好的，原班表保持不变。" };
  const badges = named(text);
  if (
    badges.length >= 2 &&
    /不要|不想|不用|别给|取消|先别|别让|先不|暂不/.test(text) &&
    swapWords.test(text)
  )
    return { message: "好的，班表没动。" };
  if (
    (badges.length >= 2 &&
      (swapWords.test(text) ||
        (draft && !/查|谁|排班|有班|上班/.test(text)) ||
        (tool === "调班" && !/查|谁|排班|有班|上班|班次是什么/.test(text)) ||
        /调|换|挪|调动/.test(text))) ||
    (badges.length === 1 && /对调|互换|互调|交换|调换/.test(text))
  )
    return planShift(w, id, current, text, draft);
  if (
    badges.length === 2 &&
    /查|谁|排班|班次|有班|上班/.test(text) &&
    badges.every((n) => staff[n])
  )
    return {
      draft,
      message:
        badges.map((n) => name(n) + " 的班次是" + list(w.plan[n])).join("。") +
        "。",
    };
  const asks =
    /谁值班|谁上班|有我的班吗|我有班吗|谁的班|谁在上班|谁在值班|哪天有班|我有几班/.test(
      text,
    );
  if (asks) tool = "查班";
  if (
    !asks &&
    (/调班|换班|挪班|倒班|调休|换个班|换一班|换一下班|换下班|调个班|换调班|调到|挪到|换到周|换成周|对调|互换/.test(
      text,
    ) ||
      (draft &&
        (spans.length ||
          /影响|谁接|谁替|换一批|换一个|我选|第[一二三四五六七\d]|推荐|方案|接班|选哪个|你选|比较好|帮我挑|觉得哪个|建议|合适|跟谁|和谁|谁来|上一个|都行|晚上|晚点|提前|其他|换一个|随便|再换|那班/.test(
            text,
          ))))
  )
    tool = "调班";
  if (
    draft &&
    /^(?:[一二三四五六七1-7]|[选要]?[一二三四五六七1-7]号?)$/.test(text)
  )
    tool = "调班";
  if (
    draft?.choices.length &&
    !draft.pair &&
    !spans.length &&
    /你选|你来选|你觉得|帮我选|帮我挑|哪个比较好|你推荐|你建议|哪个合适|哪个最好|哪一个好|最合适|推荐一个/.test(
      text,
    )
  ) {
    return { ...choose({ ...draft, selected: undefined }), rank: true };
  }
  if (tool === "调班") return planShift(w, id, current, text, draft);
  if (tool === "找人" && requested !== undefined && !draft)
    return {
      message: "已经切换到" + name(i) + "。本周班次：" + list(mine) + "。",
      employee: i,
    };
  if (tool === "查工时") {
    const now = Date.now(),
      all = mine.map((t) => duration(w.records[t], now)),
      seconds = Math.floor(all.reduce((a, b) => a + b, 0) / 1000);
    const paid = mine.reduce(
      (a, t) => a + (w.records[t].closed ? cents(w.records[t].ms) : 0),
      0,
    );
    return {
      draft,
      message:
        name(i) +
        " 这周已计时 " +
        Math.floor(seconds / 60) +
        " 分 " +
        (seconds % 60) +
        " 秒，已结算 " +
        (paid / 100).toFixed(2) +
        " 元。" +
        (mine.length
          ? "按计划每班两小时估算，本周 " + mine.length * 60 + " 元。"
          : ""),
    };
  }
  if (tool === "查可用时间")
    return {
      draft,
      message: name(i) + " 申报了这些时段：" + list(w.slots[i]) + "。",
    };
  if (tool === "查空班") {
    const available = (spans[0]?.values ?? times).filter(
      (t) => owner(w, t) < 0,
    );
    return {
      draft,
      message: available.length
        ? "还没有人值班的时间有：" + list(available) + "。"
        : "这些班次都有人了，我可以帮你找人换班。",
    };
  }
  if (tool === "查班") {
    const filter = spans[0]?.values;
    if (filter && /谁|哪位/.test(text)) {
      return {
        draft,
        message:
          filter
            .slice(0, 8)
            .map(
              (t) =>
                describe(t) +
                "，" +
                (owner(w, t) < 0 ? "空班" : name(owner(w, t))),
            )
            .join("。") + "。",
      };
    }
    const shifts = mine.filter((t) => !filter || filter.includes(t));
    return {
      draft,
      message:
        name(i) +
        (shifts.length
          ? " 的班次是" + list(shifts) + "。"
          : filter
            ? " 在这个时间没有排班。"
            : " 这周还没有排到班。"),
    };
  }
  if (tool === "培训")
    return {
      draft,
      message:
        current < 0
          ? "你还没有班次，先挑几个方便的时段吧。"
          : w.records[current].trained
            ? "这班已经打过卡了。你可以说“上岗计时”查看进度。"
            : "直接点上班打卡就能开始计时。学习交接课程，请打开培训打卡，答题后点完成培训。",
    };
  if (
    answer &&
    !/(已|已经|帮你|替你).{0,8}(调到|调好|调了|修改|更改|发出|安排|联系|支付|切换|保存|结算|打卡|成功|换到|换好)/.test(
      answer,
    )
  )
    return { draft, message: answer };
  return {
    draft,
    message: "我还没弄清你的意思。想调整哪天的班，还是想查一下工时？",
  };
}
