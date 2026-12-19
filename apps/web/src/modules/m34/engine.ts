export const dayNames = Array.from("一二三四五六日");
export const times = Array.from({ length: 28 }, (_, i) => i);
export const staff = Array.from({ length: 20 }, (_, id) => ({
  id,
  name: "伙伴 " + String(id + 1).padStart(2, "0"),
  slots: [0, 20, 5, 11, 14, 23].map((d) => (id + d) % 28),
}));
export const slotName = (t: number) =>
  t < 0
    ? "待安排"
    : "周" +
      dayNames[Math.floor(t / 4)] +
      " " +
      String(9 + 2 * (t % 4)).padStart(2, "0") +
      ":00–" +
      (11 + 2 * (t % 4)) +
      ":00";
export const spokenSlot = (t: number) =>
  slotName(t).replaceAll(":00", "点").replace("–", "到");
export const cleanSlots = (row: number[]) => [
  ...new Set(row.filter((t) => times.includes(t))),
];
export const limits = [1, 2, 3, 4, 5, 6, 7];

// 最小费用最大流。固定已打卡班次，先尽量排满，再优先照顾尚未排班的人。
// 边费用按层分开，所有低优先级费用之和小于上一层的单位差额。
export function allocate(
  available: number[][],
  caps: number[],
  fixed: number[][] = available.map(() => []),
) {
  const valid = available.map(cleanSlots),
    n = valid.length,
    source = n + times.length,
    sink = source + 1;
  const reserved = new Set<number>();
  fixed.forEach((row, i) => {
    for (const t of row) {
      if (!valid[i].includes(t) || reserved.has(t) || row.length > caps[i])
        throw Error("已打卡班次需保留，不能重复或超出上限。");
      reserved.add(t);
    }
  });
  type Edge = { to: number; cost: number; capacity: number; reverse: number };
  const graph: Edge[][] = Array.from({ length: sink + 1 }, () => []);
  function edge(from: number, to: number, cost: number) {
    graph[from].push({ to, cost, capacity: 1, reverse: graph[to].length });
    graph[to].push({
      to: from,
      cost: -cost,
      capacity: 0,
      reverse: graph[from].length - 1,
    });
  }

  valid.forEach((row, i) => {
    if (!limits.includes(caps[i])) throw Error("每周上限应为 1 至 7 班。");
    for (let j = fixed[i].length; j < Math.min(caps[i], row.length); j++)
      edge(source, i, (j === 0 ? 0 : 100000000 + j * 100000) + row.length);
    row.forEach((t, j) => {
      if (!reserved.has(t)) edge(i, n + t, j === 0 ? 0 : 2000 + j);
    });
  });
  for (const j of times) if (!reserved.has(j)) edge(n + j, sink, 0);
  for (;;) {
    const cost = graph.map(() => Infinity),
      prev = graph.map(() => -1),
      via = graph.map(() => -1);
    cost[source] = 0;
    // 包括反向边，允许把已排人员调往本人同意的备用班。
    for (let k = 1; k < graph.length; k++) {
      let changed = false;
      graph.forEach((edges, u) =>
        edges.forEach((e, j) => {
          if (e.capacity && cost[u] + e.cost < cost[e.to]) {
            cost[e.to] = cost[u] + e.cost;
            prev[e.to] = u;
            via[e.to] = j;
            changed = true;
          }
        }),
      );
      if (!changed) break;
    }
    if (prev[sink] < 0) break;
    for (let v = sink; v !== source; v = prev[v]) {
      const e = graph[prev[v]][via[v]];
      e.capacity--;
      graph[v][e.reverse].capacity++;
    }
  }

  return valid.map((row, i) => {
    const matched = graph[i]
      .filter((e) => e.to >= n && e.to < source && !e.capacity)
      .map((e) => e.to - n);
    return row.filter((t) => fixed[i].includes(t) || matched.includes(t));
  });
}
export function auditPlan(slots: number[][], plan: number[][], caps: number[]) {
  const assigned = plan.flat();
  return {
    count: assigned.length,
    people: plan.filter((row) => row.length).length,
    first: plan.filter((row, i) => row.includes(slots[i][0])).length,
    outside: plan.reduce(
      (sum, row, i) => sum + row.filter((t) => !slots[i].includes(t)).length,
      0,
    ),
    over: plan.filter((row, i) => row.length > caps[i]).length,
    duplicate: assigned.length - new Set(assigned).size,
    empty: times.filter((t) => !assigned.includes(t)),
    waiting: plan.flatMap((row, i) => (row.length ? [] : [i])),
  };
}
export function explain(w: Week, i: number) {
  const options = w.slots[i],
    row = w.plan[i];
  if (!options.length) return "未填可用时段，本周暂不安排。";
  if (!row.length) return "可选班次均已占用，请补充可用时段。";
  if (row.includes(options[0]))
    return "已满足首选，其余班次仅从可用时段中安排。";
  const owner = w.plan.findIndex((r) => r.includes(options[0]));
  return (
    (owner >= 0 ? "首选已排给" + staff[owner].name + "。" : "") +
    "已匹配本人申报的备选时段。"
  );
}
export type Week = {
  slots: number[][];
  plan: number[][];
  caps: number[];
  // 稀疏模式暂时降低排班上限，补班仍尊重手动申报的上限。
  fillCaps?: number[];
  records: Record34[];
};
export function fresh(demo = false): Week {
  const slots = staff.map((p) =>
    demo
      ? p.id < 2
        ? [0]
        : p.slots.filter((t) => t !== 0 && t !== 1)
      : [...p.slots],
  );
  const caps = staff.map(() => 2);
  return {
    slots,
    caps,
    plan: allocate(slots, caps),
    records: times.map(() => ({ ms: 0 })),
  };
}
// Spread everyone's first choice over seven days. Keep eight vacancies as move targets.
export function sparseWeek(): Week {
  const first = [
    0, 1, 3, 4, 6, 7, 9, 10, 8, 12, 14, 15, 16, 17, 19, 21, 22, 23, 24, 27,
  ];
  const free = times.filter((t) => !first.includes(t));
  const slots = staff.map((p, i) =>
    cleanSlots([
      first[i],
      ...p.slots,
      free[i % free.length],
      free[(i + 3) % free.length],
    ]),
  );
  const caps = staff.map(() => 1);
  return {
    fillCaps: staff.map(() => 2),
    slots,
    caps,
    plan: allocate(slots, caps),
    records: times.map(() => ({ ms: 0 })),
  };
}
export const hasWork = (r: Record34) =>
  r.inAt != null || r.started != null || r.ms > 0 || !!r.closed;
export const fixed = (r: Record34) => r.trained != null || hasWork(r);
export const locked = (w: Week) =>
  w.plan.map((row) => row.filter((t) => fixed(w.records[t])));
export function replan(w: Week, slots = w.slots, caps = w.caps): Week {
  const plan = allocate(slots, caps, locked(w));
  return { ...w, slots, caps, plan };
}
// 旧版按人存记录，升级时只把记录迁到原班次，不猜测额外可用时间。
export function upgrade(v: {
  slots: number[][];
  plan: number[];
  records: Record34[];
}): Week {
  const w = fresh();
  w.slots = v.slots.map(cleanSlots);
  const pinned = v.plan.map((t, i) => {
    if (t < 0 || !v.records[i].trained) return [];
    w.records[t] = { ...v.records[i] };
    return [t];
  });
  w.plan = allocate(w.slots, w.caps, pinned);
  return w;
}
export type Record34 = {
  trained?: number;
  inAt?: number;
  rest?: number;
  pausedAt?: number;
  outAt?: number;
  settledAt?: number;
  manual?: boolean;
  started?: number;
  ms: number;
  closed?: boolean;
};
export const duration = (r: Record34, now: number) =>
  Math.min(
    r.inAt == null ? 7200000 : Infinity,
    r.ms + (r.started == null ? 0 : Math.max(0, now - r.started)),
  );
export const clock = (ms: number) =>
  [3600, 60, 1]
    .map((unit, i) =>
      String(Math.floor(ms / 1000 / unit) % (i ? 60 : Infinity)).padStart(
        2,
        "0",
      ),
    )
    .join(":");
export const amount = (ms: number) => (cents(ms) / 100).toFixed(2);
export function transition(r: Record34, cmd: string, now: number): Record34 {
  if (r.closed) return r;
  if (cmd === "完成培训" && !r.trained) return { ...r, trained: now };
  if (!r.trained) return r;
  if (cmd === "开始上岗" && r.started == null && r.ms < 7200000)
    return { ...r, started: now };
  if ((cmd === "暂停计时" && r.started != null) || cmd === "结束结算") {
    const ms = duration(r, now);
    if (!ms && cmd === "结束结算") return r;
    return { trained: r.trained, ms, closed: cmd === "结束结算" };
  }
  return r;
}

export const cents = (ms: number) => Math.round((ms * 3000) / 3600000);
export const total = (w: Week) =>
  (
    w.records.reduce((sum, r) => sum + (r.closed ? cents(r.ms) : 0), 0) / 100
  ).toFixed(2);

// 已满两小时的班次释放工位，但不自动确认结算。
export function releaseCapped(w: Week, now: number): Week {
  let changed = false;
  const records = w.records.map((r) => {
    if (r.inAt != null || r.started == null || duration(r, now) < 7200000)
      return r;
    changed = true;
    return transition(r, "暂停计时", now);
  });
  return changed ? { ...w, records } : w;
}
export function auditSheet(w: Week) {
  const rows = [
    [
      "虚拟伙伴",
      "本人可用时段（首项优先）",
      "班数上限",
      "实际班次",
      "越界或超限",
      "培训打卡",
      "上班 → 下班（本机时间）",
      "已结算工时（秒）",
      "已结算金额（元）",
    ],
  ];
  for (const { name, id } of staff) {
    const slots = w.slots[id],
      shifts = w.plan[id],
      paid = shifts.filter((t) => w.records[t].closed);
    rows.push([
      name,
      slots.map(slotName).join("；") || "未申报",
      String(w.caps[id]),
      shifts.map(slotName).join("；") || "未排班",
      shifts.length > w.caps[id] || shifts.some((t) => !slots.includes(t))
        ? "有"
        : "无",
      shifts
        .filter((t) => w.records[t].trained != null)
        .map(slotName)
        .join("；") || "无",
      shifts
        .filter((t) => w.records[t].inAt != null)
        .map((t) => {
          const r = w.records[t];
          return (
            slotName(t) +
            " " +
            stamp(r.inAt!) +
            " → " +
            (r.outAt != null ? stamp(r.outAt) : "未结算") +
            (r.manual ? "（调时）" : "")
          );
        })
        .join("；") || "无",
      (paid.reduce((sum, t) => sum + w.records[t].ms, 0) / 1000).toFixed(3),
      (paid.reduce((sum, t) => sum + cents(w.records[t].ms), 0) / 100).toFixed(
        2,
      ),
    ]);
  }
  rows.push([
    "合计（模拟）",
    "",
    "",
    w.plan.flat().length + " 班",
    "",
    "",
    "",
    "",
    total(w),
  ]);
  return "\ufeff" + rows.map((row) => row.join(",")).join("\r\n");
}
export function stamp(at: number) {
  const d = new Date(at);
  return [d.getHours(), d.getMinutes(), d.getSeconds()]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
}
