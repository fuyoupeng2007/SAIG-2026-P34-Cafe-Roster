import {
  allocate,
  auditPlan,
  fixed,
  sparseWeek,
  times,
  type Week,
} from "./engine.ts";

export type Addition = { person: number; time: number };
export type Fill = {
  before: Week;
  after: Week;
  added: Addition[];
  remaining: number[];
  raised: number[];
  extended: boolean;
};

// Older sparse presets did not store the limits for extra shifts.
export function fillLimits(w: Week) {
  const defaults = w.fillCaps ? null : sparseWeek();
  return w.caps.map((cap, i) =>
    Math.max(
      cap,
      w.fillCaps?.[i] ??
        (defaults?.slots[i].join() === w.slots[i].join() ? 2 : cap),
    ),
  );
}

export function previewFill(
  w: Week,
  person?: number,
  time?: number,
  only = times,
): Fill {
  const caps = [...w.caps],
    slots = w.slots.map((row) => [...row]),
    plan = w.plan.map((row) => [...row]);
  const limits = fillLimits(w);
  const added: Addition[] = [];
  const empty = times.filter(
    (t) =>
      only.includes(t) &&
      !w.plan.some((row) => row.includes(t)) &&
      !fixed(w.records[t]),
  );
  let extended = false;
  if (person !== undefined) {
    if (time === undefined || !empty.includes(time))
      throw Error("这个时段已有人或已有记录，请重新选择空班。");
    if (!plan[person] || plan[person].length >= 7)
      throw Error("每人每周最多七班，请选择其他伙伴。");
    if (!slots[person].includes(time)) {
      slots[person].push(time);
      extended = true;
    }
    added.push({ person, time });
  } else {
    // Reserve every occupied slot, including those that have yet to start.
    const available = slots.map((row, i) =>
      row.filter((t) => plan[i].includes(t) || empty.includes(t)),
    );
    allocate(available, limits, w.plan).forEach((row, i) => {
      for (const t of row)
        if (!plan[i].includes(t)) added.push({ person: i, time: t });
    });
  }
  added.sort((a, b) => a.time - b.time);
  for (const { person: i, time: t } of added) {
    plan[i].push(t);
    caps[i] = Math.max(caps[i], plan[i].length);
    limits[i] = Math.max(limits[i], caps[i]);
  }
  const check = auditPlan(slots, plan, caps);
  if (check.outside || check.duplicate || check.over)
    throw Error("班表有冲突，请检查时段和班数上限。");
  return {
    before: w,
    after: { ...w, slots, plan, caps, fillCaps: limits },
    added,
    remaining: check.empty,
    raised: caps.flatMap((c, i) => (c > w.caps[i] ? [i] : [])),
    extended,
  };
}
