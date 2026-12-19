import { duration, stamp, cents, type Week, type Record34 } from "./engine.ts";
export type Punch = {
  action: "in" | "pause" | "resume" | "adjust" | "seek" | "end" | "check";
  start?: string;
  end?: string;
  add?: number;
  tomorrow?: boolean;
};
const day = (n: number) => new Date(n).toDateString();
export const localEnd = (r: Record34, now: number) =>
  (r.inAt ?? now) + duration(r, now) + (r.rest ?? 0);
export function formatEnd(r: Record34, now: number) {
  if (r.inAt == null) return "—";
  const end = r.outAt ?? localEnd(r, now);
  return (day(end) === day(r.inAt) ? "" : "次日 ") + stamp(end);
}
export function daily(w: Week, id: number, today: number) {
  return w.plan[id].reduce((sum, t) => {
    const r = w.records[t];
    return (
      sum +
      (r.closed && r.settledAt != null && day(r.settledAt) === day(today)
        ? cents(r.ms)
        : 0)
    );
  }, 0);
}
function at(anchor: number, value: string, next = false) {
  if (!/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(value))
    throw Error("请用 24 小时制填写有效时间。");
  const [h, m, s = 0] = value.split(":").map(Number),
    d = new Date(anchor);
  if (next) d.setDate(d.getDate() + 1);
  return d.setHours(h, m, s, 0);
}
export function punch(r: Record34, op: Punch, now: number): Record34 {
  if (r.closed) throw Error("这班已经结算，不能重复打卡或修改。");
  if (op.action === "in") {
    if (r.inAt != null || r.started != null || r.ms > 0)
      throw Error("这班已经打过卡了。");
    const start = op.start ? at(now, op.start) : now;
    return {
      ...r,
      inAt: start,
      started: now,
      ms: Math.max(0, now - start),
      manual: !!op.start,
      rest: 0,
    };
  }
  // A legacy paused timer has no stored original arrival. Keep its measured duration.
  if (r.inAt == null && r.started == null && !r.ms)
    throw Error("请先点上班打卡，或说“现在打卡”。");
  const start = r.inAt ?? (r.started ?? now) - r.ms;
  const base = { ...r, inAt: start };
  if (op.action === "pause") {
    if (r.started == null) throw Error("当前没有正在运行的计时。");
    return { ...base, ms: duration(r, now), started: undefined, pausedAt: now };
  }
  if (op.action === "resume") {
    if (r.started != null) throw Error("这班正在计时。");
    return {
      ...base,
      started: now,
      rest:
        (r.rest ?? 0) +
        (r.pausedAt == null ? 0 : Math.max(0, now - r.pausedAt)),
      pausedAt: undefined,
    };
  }
  const from = op.start ? at(start, op.start) : start;
  const current = localEnd(base, now);
  const until = op.end
    ? at(start, op.end, op.tomorrow)
    : current + (op.add ?? 0) * 60000;
  if (
    op.action === "adjust" &&
    op.start &&
    !op.end &&
    from > current &&
    r.started != null &&
    !r.manual
  )
    return {
      ...base,
      inAt: from,
      ms: duration(r, now),
      started: now,
      manual: true,
    };
  const ms = until - from - (r.rest ?? 0);
  if (!Number.isFinite(ms) || ms < 0 || (!ms && op.action === "end"))
    throw Error("下班时间要晚于上班时间，并扣除暂停。跨夜请勾选次日。");
  if (op.action === "seek" && !op.end && !op.add)
    throw Error("请先填入想快进到的时间。");
  const manual = r.manual || !!op.start || !!op.end || !!op.add;
  if (op.action === "adjust" && !op.end)
    return {
      ...base,
      inAt: from,
      ms,
      manual,
      started: r.started != null ? now : undefined,
    };
  const closed = op.action === "end";
  return {
    ...base,
    inAt: from,
    ms,
    manual,
    started: undefined,
    pausedAt: undefined,
    closed,
    outAt: closed ? until : undefined,
    settledAt: closed ? now : undefined,
  };
}
const numerals = "零一二三四五六七八九";
function integer(raw: string): number {
  const s = raw
    .replace(/两/g, "二")
    .replace(/〇/g, "零")
    .replace(/[零一二三四五六七八九]/g, (n) => String(numerals.indexOf(n)));
  const [a, b] = s.split("十");
  return b === undefined ? Number(a) : Number(a || 1) * 10 + Number(b || 0);
}
export function parsePunch(raw: string): Punch | undefined {
  const s = raw
    .normalize("NFKC")
    .replace(/[\s，,。！!]/g, "")
    .replace(/^(?:小禾|小简|助手)/, "")
    .replace(/^(?:请你帮我|麻烦你|麻烦|帮我|请帮我|请|我想|我要|给我|我)/, "")
    .replace(/(?:吧|了|一下)$/, "");
  if (
    /不要|不想|取消|别|不用|怎么|如何|几点|吗|[?？]|周[一二三四五六日]|调班|换班/.test(
      s,
    )
  )
    return;
  if (
    /^(?:从)?(?:现在|此刻|马上|立刻)?(?:开始)?(?:上班打卡|打卡上班|打卡|上班|上岗打卡|打上班卡|开始上岗|开始计时)$/.test(
      s,
    )
  )
    return { action: "in" };
  if (
    /^(?:现在|直接)?(?:结束打卡|下班|下班领工资|下班结算|下班打卡|打卡下班|结束|结束并结算|结束上班|结束工作|结束计时|结束上岗|领取工资)$/.test(
      s,
    )
  )
    return { action: "end" };
  if (/^(?:快进|加)(?:半个?小时|三十分钟|30分钟)$/.test(s))
    return { action: "seek", add: 30 };
  if (/^(?:快进|加)(?:一|1)个?小时$/.test(s))
    return { action: "seek", add: 60 };
  const time =
    /(凌晨|上午|早上|中午|下午|晚上)?([零〇一二三四五六七八九十两\d]{1,3})(?:点|时|:)(半|一刻|三刻|[零〇一二三四五六七八九十两\d]{1,3}分?)?/g;
  const hit = Array.from(s.matchAll(time));
  if (!hit.length || hit.length > 2) return;
  const cue = s
    .replace(time, "@")
    .replace(
      /(?:今天|次日|明天|明早|从|把|设置为|设置成|改成|改到|改为|调整到|调整为|时间|钟|给我|的|按|到|在|为|是|并|然后|再)/g,
      "",
    );
  const values = hit.map(([, part, h, m]) => {
    let hour = integer(h);
    if (/下午|晚上|中午/.test(part) && hour < 12) hour += 12;
    if (part === "凌晨" && hour === 12) hour = 0;
    const min =
      m === "半"
        ? 30
        : m === "一刻"
          ? 15
          : m === "三刻"
            ? 45
            : m
              ? integer(m.replace("分", ""))
              : 0;
    return [hour, min].map((n) => String(n).padStart(2, "0")).join(":");
  });
  const tomorrow = /次日|明天|明早/.test(s);
  if (/^@(上班|打卡|上班打卡)?@(下班|下班结算|结束|结算|下班打卡)$/.test(cue))
    return { action: "end", start: values[0], end: values[1], tomorrow };
  if (
    /^(快进|快进一下|模拟|快转|调|跳|快进下班)@$/.test(cue) ||
    (/^(?:修改|调整)?下班@$/.test(cue) && /改|调|设置|下班时间/.test(s))
  )
    return { action: "seek", end: values[0], tomorrow };
  if (
    /^(?:@(?:下班|下班打卡|下班结算|结束|结束结算)|(?:下班|下班结算|结束|结束结算)@)$/.test(
      cue,
    )
  )
    return { action: "end", end: values[0], tomorrow };
  if (
    /^(?:上班|打卡|上班打卡|修改上班|调整上班|修改打卡|打卡上班)@$/.test(cue) &&
    /改|调|设置/.test(s)
  )
    return { action: "adjust", start: values[0] };
  if (
    /^(?:@(?:开始)?(?:上班|打卡|上班打卡|打卡上班|计时|上岗)|(?:上班|打卡|上班打卡|打卡上班)@)$/.test(
      cue,
    )
  )
    return { action: "in", start: values[0] };
}
export function overlaps(w: Week, id: number, t: number, r: Record34) {
  return (
    r.closed &&
    r.inAt != null &&
    r.outAt != null &&
    w.plan[id].some((k) => {
      const old = w.records[k];
      return (
        k !== t &&
        old.closed &&
        old.inAt != null &&
        old.outAt != null &&
        r.inAt! < old.outAt &&
        r.outAt! > old.inAt
      );
    })
  );
}
