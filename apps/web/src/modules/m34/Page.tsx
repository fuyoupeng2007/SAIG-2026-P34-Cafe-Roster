import { useEffect, useRef, useState, type FocusEvent } from "react";
import {
  Coffee,
  Mic,
  Volume2,
  Check,
  CalendarDays,
  BookOpen,
  Clock3,
  ReceiptText,
  AudioLines,
  Square,
  ArrowRight,
  ChevronRight,
  Type,
  Headphones,
} from "lucide-react";
import { useVacancies } from "./Vacancies";
import { fillLimits } from "./vacancy";
import { usePlanner, ShiftPanel } from "./usePlanner";
import { useSpeech } from "./useSpeech";
import {
  decide,
  agents,
  tones,
  preview,
  type Agent,
  type Tone,
  type FollowUp,
} from "../../../../shared/agent34";
import {
  navigation as tabs,
  people,
  periods,
  maxima,
  helpGroups,
} from "../../../../shared/voice34";
import {
  staff,
  times,
  dayNames,
  slotName,
  spokenSlot,
  limits,
  cleanSlots,
  locked,
  fresh,
  upgrade,
  replan,
  auditPlan,
  auditSheet,
  releaseCapped,
  explain,
  clock,
  amount,
  duration,
  transition,
  total,
  type Week,
  type Record34,
} from "./engine";
import { PunchPanel, blankTimes } from "./PunchPanel";
import {
  overlaps,
  parsePunch,
  punch,
  formatEnd,
  daily,
  type Punch,
} from "./punch34";
import { sparseWeek, stamp, hasWork, fixed } from "./engine";
import "./work.css";
function timeWords(txt: string) {
  return txt.replace(
    /(\d+):(\d+):\d+/,
    (_, h, m) => Number(h) + "点" + (Number(m) ? Number(m) + "分" : "整"),
  );
}
const original = JSON.stringify(fresh());

const demo = new URLSearchParams(location.search).get("demo") === "1";
const key = demo ? "cafe-practice-v3" : "cafe-week-v3",
  store = demo ? sessionStorage : localStorage;
const legacy = demo ? "cafe-practice-v2" : "cafe-week-v1";
function read(): Week {
  const data = store.getItem(key);
  if (data) return !demo && data === original ? sparseWeek() : JSON.parse(data);
  const old = store.getItem(legacy);
  return old ? upgrade(JSON.parse(old)) : demo ? fresh(true) : sparseWeek();
}
const name = (i: number) => staff[i].name;
const list = (row: number[]) => row.map(spokenSlot).join("、") || "暂无";
const state = (r: Record34) =>
  r.closed
    ? "已结算"
    : r.started != null
      ? "计时中"
      : hasWork(r)
        ? r.pausedAt != null
          ? "已暂停"
          : "待结算"
        : r.trained
          ? "已培训"
          : "待上班";
const options = ["继续模拟出杯", "暂停并联系现场同事"];
const sections = [CalendarDays, BookOpen, Clock3, ReceiptText];
const courses = [
  "核对班次和工位状态，收到交接确认后再开始。",
  "核对杯型和取杯编号，不记录顾客姓名。",
  "画面中断时，暂停操作并联系现场同事。交班前登记异常。",
];
const batches: Record<string, number[]> = {
  清空时段: [],
  全选时段: times,
  仅早班: times.filter((t) => t % 4 === 0),
  仅晚班: times.filter((t) => t % 4 === 3),
  选择工作日: times.slice(0, 20),
  选择周末: times.slice(20),
};
type Method = "语音" | "试音" | "文字" | "按钮";
type Reply = { title: string; message: string; audio: string; error: boolean };
const blank = { title: "", message: "", audio: "", error: false };
export function Page34() {
  const [week, set] = useState(read),
    [page, go] = useState(0),
    [id, choose] = useState(
      () => staff[Number(sessionStorage.getItem(key + "-person"))]?.id ?? 0,
    ),
    [target, focusSlot] = useState(() =>
      Number(sessionStorage.getItem(key + "-slot") ?? -1),
    ),
    [now, tick] = useState(Date.now),
    [big, font] = useState(() => store.getItem(key + "-font") === "1"),
    [auto, follow] = useState(false),
    [agent, setAgent] = useState<Agent>(() =>
      store.getItem(key + "-agent") === "quick" ? "quick" : "guide",
    ),
    [tone, setTone] = useState<Tone>(() => {
      const saved = store.getItem(key + "-tone");
      return saved === "light" || saved === "calm" ? saved : "soft";
    }),
    [input, type] = useState(""),
    [moving, setMoving] = useState(false),
    [timing, setTimes] = useState(blankTimes),
    [pending, confirm] = useState(false),
    [choice, answer] = useState(-1),
    [edit, change] = useState(false),
    [draft, pick] = useState<number[]>([]),
    [cap, limit] = useState(2),
    [details, expand] = useState(false),
    [reset, askReset] = useState(false),
    [help, showHelp] = useState(false),
    [reply, report] = useState<Reply>(blank);
  const followUp = useRef<{ intent: FollowUp; until: number }>({
    intent: "",
    until: 0,
  });
  const { plan, slots, caps, records } = week,
    mine = plan[id],
    person = name(id),
    s = mine.includes(target) ? target : (mine[0] ?? -1);
  const r: Record34 = records[s] ?? { ms: 0 },
    elapsed = duration(r, now),
    running = r.started != null,
    anyRunning = records.findIndex((x) => x.started != null);
  const owner = (t: number) => plan.findIndex((row) => row.includes(t));
  const pinned = locked(week)[id],
    stats = auditPlan(slots, plan, caps),
    closed = times.filter((t) => records[t].closed);
  const conflict =
    demo &&
    slots[0].join() === "0" &&
    slots[1].join() === "0" &&
    !records[0].trained;
  const stage = useRef<HTMLHeadingElement>(null),
    keyboard = useRef(false),
    timer = useRef<number | undefined>(undefined);
  useEffect(() => {
    setTimes(blankTimes);
    setMoving(false);
  }, [id, s]);
  const commands = edit
    ? [
        "清空时段",
        "周一九点",
        "周二下午三点",
        "每周三班",
        "保存排班",
        "取消修改",
      ]
    : pending
      ? ["确认结算", "取消结算", "朗读状态"]
      : s < 0 && page !== 3
        ? [conflict ? "解决冲突" : "修改时段", "下一位", "朗读状态"]
        : page === 1 && r.closed
          ? ["结算记录", "下一班", "朗读状态"]
          : page === 1
            ? r.trained
              ? ["开始上岗", "上岗计时", "下一班"]
              : choice < 0
                ? ["选择第一项", "选择第二项", "朗读本页"]
                : ["完成培训", "选择第二项", "朗读状态"]
            : page === 2
              ? r.closed
                ? ["结算记录", "朗读状态"]
                : hasWork(r)
                  ? [running ? "暂停计时" : "继续计时", "下班结算", "朗读工时"]
                  : ["上班打卡", "培训打卡"]
              : page === 3
                ? ["朗读本页", "下一班", "排班表"]
                : [
                    conflict ? "解决冲突" : "自动排班",
                    "修改时段",
                    "下一位",
                    "培训打卡",
                    "朗读本页",
                  ];
  const describe = (i: number, t: number) => {
    if (t < 0) return name(i) + "，暂未排班。可说修改时段。";
    const x = records[t],
      ms = duration(x, Date.now());
    return (
      name(i) +
      "，共" +
      plan[i].length +
      "班，当前" +
      spokenSlot(t) +
      "，" +
      (x.inAt != null
        ? "上班" +
          stamp(x.inAt) +
          "，" +
          (x.closed ? "下班" : "当前") +
          formatEnd(x, Date.now()) +
          "，"
        : "") +
      state(x) +
      "，累计" +
      Math.floor(ms / 1000) +
      "秒，模拟金额" +
      amount(ms) +
      "元。"
    );
  };
  function readPage() {
    if (edit)
      return (
        person +
        "，正在修改时段。每周最多" +
        cap +
        "班。已选" +
        draft.length +
        "个时段，" +
        list(draft) +
        "。可说保存排班，或取消修改。"
      );
    if (page === 0 && vacancies.draft)
      return (
        vacancies.draft.summary +
        (vacancies.draft.proposal?.added
          .map(({ person, time }) => spokenSlot(time) + name(person))
          .join("，") ?? "") +
        "。可说取消补班。"
      );
    const content = [
      "已安排" +
        stats.people +
        "人，" +
        stats.count +
        "班。首选满足" +
        stats.first +
        "人。待安排" +
        (stats.waiting.map(name).join("、") || "零人") +
        (stats.empty.length
          ? "。还有" +
            stats.empty.length +
            "个空班，点空班可认领，也可说一键补满空班。"
          : "。全部班次已排满。") +
        "我的可用时段，" +
        list(slots[id]) +
        "。我的班次，" +
        list(mine) +
        "。" +
        explain(week, id),
      courses.join("") +
        (r.trained
          ? "本班培训已完成。"
          : "画面中断怎么做？第一项，" +
            options[0] +
            "。第二项，" +
            options[1] +
            "。"),
      pending
        ? "确认结束本班吗？确认后不可修改。"
        : "每小时三十元，暂停不计时。上班打卡后可以快进，说下班结算就能结束。",
      "本周已结算" +
        closed.length +
        "班，合计" +
        total(week) +
        "元。" +
        closed
          .map(
            (t) =>
              name(owner(t)) +
              spokenSlot(t) +
              "，" +
              (records[t].ms / 1000).toFixed(3) +
              "秒，" +
              amount(records[t].ms) +
              "元。",
          )
          .join(""),
    ][page];
    return (
      tabs[page] +
      "。" +
      describe(id, s) +
      content +
      "可说，" +
      commands.join("，") +
      "。"
    );
  }
  const planner = usePlanner(week, id, s, agent, read, save, (i, t) => {
    switchTo(i, t);
    go(0);
    expand(false);
  });
  const vacancies = useVacancies(
    week,
    id,
    s,
    stats.empty,
    read,
    save,
    () => {
      go(0);
      expand(false);
      setMoving(false);
      planner.clear();
    },
    (t) => switchTo(id, t),
  );
  const voice = useSpeech(
    command,
    readPage,
    [page, id, s, edit, pending, choice, r.closed, r.started, r.trained].join(
      "-",
    ),
    tone,
    planner.busy,
  );
  useEffect(() => {
    store.setItem(key + "-agent", agent);
    store.setItem(key + "-tone", tone);
  }, [agent, tone]);
  useEffect(() => {
    document.title = "同桌咖啡 · 远程上岗工作台";
    const sync = (e: StorageEvent) => {
      if (e.key === key) {
        followUp.current.intent = "";
        voice.stop();
        set(read());
        change(false);
        confirm(false);
        answer(-1);
        report({ ...blank, message: "本周记录已在其他页面更新，请核对。" });
      }
    };
    const keydown = (e: KeyboardEvent) => {
      keyboard.current = e.key === "Tab" || e.key.startsWith("Arrow");
      if (e.key === "Escape") {
        followUp.current.intent = "";
        showHelp(false);
        clearTimeout(timer.current);
      }
    };
    const pointer = () => {
      keyboard.current = false;
      clearTimeout(timer.current);
    };
    window.addEventListener("storage", sync);
    window.addEventListener("keydown", keydown);
    window.addEventListener("pointerdown", pointer);
    const interval = setInterval(() => tick(Date.now()), 500);
    return () => {
      clearInterval(interval);
      clearTimeout(timer.current);
      window.removeEventListener("storage", sync);
      window.removeEventListener("keydown", keydown);
      window.removeEventListener("pointerdown", pointer);
    };
  }, []);
  useEffect(() => {
    if (
      anyRunning < 0 ||
      records[anyRunning].inAt != null ||
      duration(records[anyRunning], now) < 7200000
    )
      return;
    const last = read(),
      next = releaseCapped(last, now);
    if (next === last) return;
    save(next);
    const message =
      slotName(anyRunning) + " 已满两小时，工位已释放。请核对并确认结算。";
    report({ ...blank, message, audio: auto ? message : "" });
  }, [anyRunning, now, records, auto]);
  useEffect(() => {
    sessionStorage.setItem(key + "-person", String(id));
    sessionStorage.setItem(key + "-slot", String(s));
  }, [id, s]);
  useEffect(() => {
    store.setItem(key + "-font", big ? "1" : "0");
  }, [big]);
  useEffect(() => {
    if (reply.audio) void voice.read(reply.audio);
    if (
      reply.title.startsWith("听到") ||
      reply.title.startsWith("合成试音") ||
      reply.error
    ) {
      document
        .querySelector(".cafe .feedback34")
        ?.scrollIntoView({ block: "nearest" });
    }
  }, [reply]);
  useEffect(() => {
    const el = stage.current;
    if (el && (edit || page !== 0 || details)) {
      el.focus({ preventScroll: true });
      if (
        el.getBoundingClientRect().top < 0 ||
        el.getBoundingClientRect().top > innerHeight
      )
        el.scrollIntoView({ block: "start" });
    }
  }, [edit, page, details]);
  useEffect(() => {
    if (voice.phase.startsWith("正在听"))
      document
        .querySelector(".cafe .voice34")
        ?.scrollIntoView({ block: "nearest" });
  }, [voice.phase]);
  useEffect(() => {
    if (pending)
      document.querySelector<HTMLElement>(".cafe .cancel34")?.focus();
  }, [pending]);
  function focus(e: FocusEvent) {
    clearTimeout(timer.current);
    if (!keyboard.current || !auto || voice.phase) return;
    const el = e.target as HTMLElement;
    if (!el.matches("button,a,select,input,summary")) return;
    const text =
      el.getAttribute("aria-label") ||
      (el instanceof HTMLSelectElement
        ? el.selectedOptions[0]?.text
        : el.innerText);
    const pressed = el.getAttribute("aria-pressed");
    timer.current = window.setTimeout(() => {
      if (document.activeElement === el && text)
        void voice.read(
          text +
            (pressed === "true"
              ? "，已选"
              : pressed === "false"
                ? "，未选"
                : ""),
        );
    }, 180);
  }
  function exportSheet() {
    const file = URL.createObjectURL(
      new Blob([auditSheet(week)], { type: "text/csv;charset=utf-8" }),
    );
    const link = document.createElement("a");
    link.href = file;
    link.download = "同桌咖啡-模拟周核对表.csv";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(file), 15000);
    report({
      ...blank,
      message: "已导出 20 位虚拟伙伴的时段、班次和已结算金额。",
    });
  }
  function save(w: Week) {
    store.setItem(key, JSON.stringify(w));
    set(w);
  }
  function switchTo(i: number, t = plan[i][0] ?? -1) {
    choose(i);
    focusSlot(t);
    answer(-1);
    confirm(false);
    askReset(false);
  }
  function command(text: string, source: Method = "按钮") {
    clearTimeout(timer.current);
    keyboard.current = false;
    voice.stop();
    voice.clear();
    planner.interrupt();
    if (source === "文字") type("");
    const title =
      source === "语音"
        ? "听到「" + text + "」"
        : source === "试音"
          ? "合成试音「" + text + "」"
          : source === "文字"
            ? "指令「" + text.slice(0, 36) + "」"
            : "";
    const result = (message: string, error = false, audio?: string) =>
      report({
        title,
        message,
        error,
        audio:
          audio ??
          (auto || source === "语音" || source === "试音" ? message : ""),
      });
    const fail = (msg: string) => result(msg, true);
    const respond = (message: string, error = false, speech?: string) =>
      result(
        message,
        error,
        auto || source === "语音" || source === "试音" ? speech : undefined,
      );
    if (!edit && !pending && vacancies.handle(text, result)) return;
    if (vacancies.draft && !/读屏|朗读|大字|标准字|试音/.test(text))
      vacancies.close();
    if (!edit && !pending && planner.direct(text, respond)) return;
    if (
      planner.draft &&
      !edit &&
      !pending &&
      /^(?:选|我选|选择|就选|第|换一个|换一批|方案|我想选|再推荐|就要|就第|[一二三四五六七\d]号?方案)/.test(
        text.trim(),
      )
    ) {
      void planner.ask(text, respond);
      return;
    }
    const intent = decide(text, {
      agent,
      follow:
        Date.now() < followUp.current.until ? followUp.current.intent : "",
      edit,
      pending,
      assigned: s >= 0,
      trained: !!r.trained,
      closed: !!r.closed,
      running,
      elapsed,
      choice,
      person,
      shifts: list(mine),
      current: spokenSlot(s),
      count: mine.length,
      busy: anyRunning < 0 ? "" : name(owner(anyRunning)),
    });
    followUp.current.intent = "";
    if (intent.type === "agent") {
      setAgent(intent.agent);
      const message =
        intent.agent === "guide"
          ? "我是小禾。你可以问我，下一步怎么做？"
          : "我是小简。说“下一步”，我帮你打开对应页面。";
      return result(message, false, message);
    }
    if (intent.type === "tone") {
      setTone(intent.tone);
      return result("已换成" + tones[intent.tone] + "。", false, preview);
    }
    if (intent.type === "preview")
      return result("试听" + tones[tone] + " · " + preview, false, preview);
    if (intent.type === "continuous") {
      voice.setContinuous(intent.enabled);
      return result(
        intent.enabled
          ? "免提已开启。我说完后，你可以接着说。"
          : "免提已关闭。",
        false,
        "",
      );
    }
    if (intent.type === "answer") {
      if (intent.follow)
        followUp.current = { intent: intent.follow, until: Date.now() + 60000 };
      return result(intent.message);
    }
    const c =
      source === "按钮" &&
      (text.startsWith("#slot") || text.startsWith("#move"))
        ? text
        : intent.action;
    const goto = (j: number) => {
      if (page !== j) {
        answer(-1);
        confirm(false);
        go(j);
      }
    };
    const schedule = (options = slots, max = caps, prefix = "") => {
      const stored = read();
      if (JSON.stringify(stored) !== JSON.stringify(week)) {
        set(stored);
        change(false);
        confirm(false);
        return fail("记录已更新，请重新核对时段。");
      }
      const w = replan(stored, options, max);
      if (edit) {
        w.fillCaps = fillLimits(stored);
        w.fillCaps[id] = max[id];
      }
      const a = auditPlan(w.slots, w.plan, w.caps);
      const moved = w.plan.filter(
        (row, i) => row.join() !== plan[i].join(),
      ).length;
      save(w);
      change(false);
      answer(-1);
      goto(0);
      result(
        prefix +
          "已安排 " +
          a.people +
          " 人、" +
          a.count +
          " 班，空班 " +
          a.empty.length +
          " 个。" +
          (moved ? moved + " 人班次有调整。" : "班次没有变化。"),
      );
    };

    function processPunch(op: Punch) {
      if (s < 0) return fail("先选一个有排班的伙伴，或申报可用时段。");
      const w = read(),
        time = Date.now();
      if (JSON.stringify(w) !== JSON.stringify(week))
        return fail("当前班表或打卡记录有变化，请重新核对。");
      if (
        (op.action === "in" || op.action === "resume") &&
        w.records.some((x, t) => t !== s && x.started != null)
      )
        return fail("工位正在使用。说“回到计时工位”，先暂停或结束那一班。");
      try {
        const next = punch(w.records[s], op, time);
        if (overlaps(w, id, s, next))
          return fail(
            "这段时间与本人已结算的工时重叠。请修改上下班时间，避免重复计薪。",
          );
        w.records[s] = next;
        save(w);
        tick(time);
        confirm(false);
        setTimes(
          op.action === "adjust" ||
            op.action === "pause" ||
            op.action === "resume"
            ? { ...timing, start: op.action === "adjust" ? "" : timing.start }
            : blankTimes,
        );
        setMoving(false);
        planner.clear();
        goto(next.closed ? 3 : 2);
        const pay = amount(next.ms),
          begin = stamp(next.inAt!),
          finish = formatEnd(next, time);
        const message = next.closed
          ? person +
            " · 已结算。" +
            begin +
            " 至 " +
            finish +
            "，实计 " +
            clock(next.ms) +
            "，本班 " +
            pay +
            " 元，今日模拟工资 " +
            (daily(w, id, time) / 100).toFixed(2) +
            " 元。"
          : op.action === "in"
            ? "上班打卡成功。" + person + " 的上班时间是 " + begin + "。"
            : op.action === "resume"
              ? "已继续计时。"
              : op.action === "pause"
                ? "已暂停，累计 " + clock(next.ms) + "。"
                : op.action === "adjust"
                  ? "上班时间已改为 " +
                    begin +
                    "，当前工时 " +
                    clock(next.ms) +
                    "。"
                  : "已定位到 " +
                    finish +
                    "。实计 " +
                    clock(next.ms) +
                    "，预计 " +
                    pay +
                    " 元。";
        respond(
          message,
          false,
          next.closed
            ? "下班了。这班结算了" +
                pay +
                "元，今天合计" +
                (daily(w, id, time) / 100).toFixed(2) +
                "元。"
            : op.action === "in"
              ? "打卡成功，上班时间是" + timeWords(begin) + "。"
              : op.action === "seek"
                ? "已经到" + timeWords(finish) + "了，预计工资" + pay + "元。"
                : undefined,
        );
      } catch (e) {
        fail((e as Error).message);
      }
    }
    if (!edit) {
      if (
        /^(?:怎么打卡|我怎么打卡|怎么上班打卡|我要怎么打卡|怎么开始上班|如何打卡|打卡怎么做)[？?。]?$/.test(
          text.trim(),
        )
      ) {
        return result(
          "点上方的“上班打卡”，就从现在开始。也能先填上班时间，再点打卡。培训独立记录。",
        );
      }
      const raw = text.trim().replace(/[\s，,。！!？?]/g, "");
      if (
        /^(?:朗读工时|我的工时|我几点(?:钟)?(?:上班|打卡)(?:的|了)?|我什么时候打的卡|我今天(?:领了多少|工资多少|挣了多少|赚了多少)|今天(?:的)?工资(?:是多少|多少)?|我现在赚了多少)$/.test(
          raw,
        )
      ) {
        return result(
          describe(id, s) +
            "今日已结算" +
            (daily(week, id, Date.now()) / 100).toFixed(2) +
            "元。",
          false,
          describe(id, s) +
            "今日已结算" +
            (daily(week, id, Date.now()) / 100).toFixed(2) +
            "元。",
        );
      }
      if (
        /^(?:先|暂时)?(?:不要|别|先别|不用|不|取消)(?:下班结算|下班打卡|下班|确认结算|打卡|上班打卡)$/.test(
          raw,
        ) &&
        raw !== "取消结算"
      ) {
        confirm(false);
        return result("好的，打卡和工时记录保持原样。");
      }
      if (pending && c === "确认结算")
        return processPunch({ action: "end", ...timing });
      if (!pending) {
        if (c === "快进到此时")
          return processPunch({ action: "seek", ...timing });
        if (c === "修改上班时间" && timing.start)
          return processPunch({ action: "adjust", start: timing.start });
        const parsed = parsePunch(text);
        if (parsed) {
          if (parsed.action === "adjust" && !hasWork(r)) {
            setTimes({ ...timing, start: parsed.start || "" });
            return result(
              "已填上班时间 " + parsed.start + "。点上班打卡开始计时。",
            );
          }
          if (parsed.action === "in" && parsed.start && hasWork(r))
            return processPunch({ ...parsed, action: "adjust" });
          if (parsed.action === "in")
            return processPunch({
              ...parsed,
              start: parsed.start || timing.start,
            });
          if (parsed.action === "end")
            return processPunch({
              ...timing,
              ...parsed,
              start: parsed.start || timing.start,
              end: parsed.end || timing.end,
              tomorrow: parsed.end ? parsed.tomorrow : timing.tomorrow,
            });
          return processPunch(parsed);
        }
        if (c === "开始上岗")
          return processPunch({ action: "in", start: timing.start });
        if (c === "暂停计时" || c === "继续计时")
          return processPunch({
            action: c === "暂停计时" ? "pause" : "resume",
          });
        if (c === "稀疏排班") {
          const w = read();
          if (JSON.stringify(w) !== JSON.stringify(week))
            return fail("班表已更新，请重新核对。");
          const next = replan(
            w,
            w.slots,
            locked(w).map((row) => Math.max(1, row.length)),
          );
          next.fillCaps = fillLimits(w);
          save(next);
          setMoving(false);
          planner.clear();
          goto(0);
          return result(
            "已稀疏排班。每人保留一班，有打卡记录的班次全部保留。空位 " +
              (28 - next.plan.flat().length) +
              " 个。",
          );
        }
        if (c === "再排一班") {
          const w = read();
          if (JSON.stringify(w) !== JSON.stringify(week))
            return fail("班表已更新，请重新核对。");
          const t = w.slots[id].find(
            (x) => !w.plan.flat().includes(x) && !fixed(w.records[x]),
          );
          if (t == null || w.plan[id].length >= 7)
            return fail(
              "没有符合条件的空班，或本周已满七班。请先修改可用时段。",
            );
          w.plan[id].push(t);
          w.caps[id] = Math.max(w.caps[id], w.plan[id].length);
          save(w);
          switchTo(id, t);
          goto(0);
          return result(
            "新班已安排在" + spokenSlot(t) + "，可上班打卡或调班。",
          );
        }
        if (c === "选择调班" || c === "退出调班") {
          setMoving(c === "选择调班");
          planner.clear();
          goto(0);
          return result(
            c === "选择调班"
              ? "请在班表点选目标时间。可以选空班，也可以选其他人的班。"
              : "已退出调班。",
          );
        }
        if (source === "按钮" && c.startsWith("#move")) {
          setMoving(false);
          planner.move(Number(c.slice(5)), result);
          return;
        }
      }
    }

    function train() {
      const w = read();
      if (
        JSON.stringify(w) !== JSON.stringify(week) ||
        s < 0 ||
        !w.plan[id].includes(s)
      )
        return fail("班表已更新，请重新核对。");
      w.records[s] = { ...w.records[s], trained: Date.now() };
      save(w);
      answer(-1);
      result(
        "培训打卡成功。" +
          (hasWork(r) ? "原工时保持不变。" : "可直接点上班打卡。"),
      );
    }
    if (c === "开启读屏") {
      follow(true);
      return result(
        "读屏已开启。Tab 移动时朗读控件，操作后播报结果。",
        false,
        "读屏已开启。" + readPage(),
      );
    }
    if (c === "关闭读屏") {
      follow(false);
      return result("已关闭自动读屏。", false, "");
    }
    if (c === "停止朗读") return result("已停止本次朗读。", false, "");
    if (c === "朗读状态" || c === "朗读本页" || c === "朗读班表") {
      const txt =
        c === "朗读状态"
          ? describe(id, s)
          : c === "朗读本页"
            ? readPage()
            : "本周排班。" +
              staff
                .map(
                  (p) =>
                    p.name +
                    "，" +
                    (plan[p.id].length ? list(plan[p.id]) : "待安排"),
                )
                .join("。");
      return result(
        c === "朗读状态" ? txt : c + "，按 Esc 可中止。",
        false,
        txt,
      );
    }
    if (c === "指令帮助") {
      showHelp(true);
      return result(
        "已展开指令。当前可说，" + commands.join("，") + "。",
        false,
        "按 F8 说一句。当前可说，" + commands.join("，"),
      );
    }
    if (c === "大字模式" || c === "标准字") {
      font(c === "大字模式");
      return result("已切换为" + c + "。");
    }
    if (edit) {
      if (c === "取消修改") {
        change(false);
        return result("已取消修改，原班表不变。");
      }
      if (c === "保存排班")
        return schedule(
          slots.map((row, i) => (i === id ? draft : row)),
          caps.map((v, i) => (i === id ? cap : v)),
          person + " 已保存 " + draft.length + " 个可用时段。",
        );
      if (maxima.includes(c)) {
        const n = maxima.indexOf(c) + 1;
        if (n < pinned.length)
          return fail("已有 " + pinned.length + " 班打卡，上限不能更低。");
        limit(n);
        return result("每周上限已设为 " + n + " 班，请保存排班。");
      }
      if (Object.hasOwn(batches, c)) {
        const next = cleanSlots([...batches[c], ...pinned]);
        pick(next);
        return result(
          "已选 " +
            next.length +
            " 个时段。" +
            (pinned.length ? "已保留打卡班次。" : "") +
            "保存后生效。",
        );
      }
      if (periods.includes(c)) {
        const t = periods.indexOf(c);
        if (pinned.includes(t)) return fail("本班已打卡，必须保留。");
        const next = draft.includes(t)
          ? draft.filter((x) => x !== t)
          : [...draft, t];
        pick(next);
        return result(
          (next.includes(t) ? "已选" : "已取消") +
            spokenSlot(t) +
            "，共选 " +
            next.length +
            " 个。",
        );
      }
      return fail("正在修改时段，请先说保存排班或取消修改。");
    }
    if (pending) {
      if (c === "取消结算") {
        confirm(false);
        return result("已取消结算，" + state(r) + "。");
      }

      return fail("请先说确认结算，或取消结算。");
    }
    if (c === "回到计时工位") {
      if (anyRunning < 0) return result("工位现在空着，没有正在计时的班次。");
      const who = owner(anyRunning);
      switchTo(who, anyRunning);
      goto(2);
      return result(
        "已回到" +
          name(who) +
          "的工位。" +
          spokenSlot(anyRunning) +
          "这班正在计时。",
      );
    }
    if (tabs.includes(c)) {
      goto(tabs.indexOf(c));
      expand(false);
      return result(
        "已打开" + c + "。" + (s < 0 ? "当前伙伴尚未排班。" : ""),
        false,
        source === "语音" && agent === "quick" && !auto
          ? "已打开" + c + "。"
          : auto || source === "语音"
            ? "已打开" +
              c +
              "。" +
              (c === "培训打卡"
                ? courses.join("") +
                  (r.trained
                    ? "本班已打卡。"
                    : "可说选择第一项，或选择第二项。")
                : describe(id, s))
            : "",
      );
    }
    if (c === "下一位" || c === "上一位" || people.includes(c)) {
      const i = people.includes(c)
        ? people.indexOf(c)
        : (id + (c === "下一位" ? 1 : 19)) % 20;
      switchTo(i);
      const first = plan[i][0] ?? -1;
      const short = "已切换至" + name(i) + "。";
      const spoken =
        agent === "quick"
          ? short
          : short +
            (first < 0
              ? "还没排到班。可以说，修改时段。"
              : "这班是" +
                spokenSlot(first) +
                "。" +
                state(records[first]) +
                "。");
      return result(
        "已切换至" + describe(i, first),
        false,
        auto || source === "语音" || source === "试音" ? spoken : "",
      );
    }
    if (c === "下一班" && r.closed && mine.some((t) => !records[t].closed)) {
      const t = mine.find((t) => !records[t].closed)!;
      switchTo(id, t);
      goto(0);
      return result(describe(id, t));
    }
    if ((c === "下一班" || c === "上一班") && mine.length === 1)
      return result("本周仅此一班。" + describe(id, s));
    if (
      c === "下一班" ||
      c === "上一班" ||
      (c.startsWith("#slot") && source === "按钮")
    ) {
      const t = c.startsWith("#slot")
        ? Number(c.slice(5))
        : mine[
            (mine.indexOf(s) + (c === "下一班" ? 1 : mine.length - 1)) %
              mine.length
          ];
      if (t == null || owner(t) < 0) return fail("还没有班次，请先排班。");
      switchTo(owner(t), t);
      return result(describe(owner(t), t));
    }
    if (c === "修改时段") {
      goto(0);
      pick(slots[id]);
      limit(caps[id]);
      change(true);
      expand(false);
      return result(
        "正在修改 " +
          person +
          " 的可用时段。已选 " +
          slots[id].length +
          " 个，可连续多选，首个为首选。",
      );
    }
    if (c === "自动排班") return schedule();
    if (c === "解决冲突") {
      if (!conflict) return fail("这条指令仅适用于争班演示的初始班表。");
      switchTo(0, 1);
      return schedule(
        slots.map((row, i) => (i === 0 ? [0, 1] : row)),
        caps,
        "伙伴 01 增选周一 11 点，伙伴 02 获得 9 点班。",
      );
    }
    if (c === "逐人核对" || c === "关闭核对") {
      goto(0);
      expand(c === "逐人核对");
      return result(
        c === "逐人核对" ? "已展开 20 位伙伴的时段与班次。" : "已返回周班表。",
      );
    }
    if (c === "选择第一项" || c === "选择第二项" || c === "完成培训") {
      if (s < 0) return fail("尚未排班，请先修改时段。");
      if (r.trained) return fail("本班已打卡，可以上岗计时。");
      goto(1);
      if (c === "完成培训") {
        if (choice !== 1)
          return fail(
            choice < 0
              ? "请先选择答案。"
              : "请复习第三步，画面中断时应暂停操作，再选一次。",
          );
        return train();
      }
      const idx = c === "选择第一项" ? 0 : 1;
      answer(idx);
      return result("已选" + options[idx] + "。可说完成培训。");
    }
    if (c === "结束结算") {
      if (r.closed) return fail("本班已结算，不能重复结算。");
      if (!duration(r, Date.now())) return fail("本班尚无工时，不能结算。");
      goto(2);
      confirm(true);
      return result(
        "请核对" + person + "的" + spokenSlot(s) + "。说确认结算或取消结算。",
      );
    }
    if (c === "确认结算" || c === "取消结算")
      return fail("尚未发起结算，请先说结束结算。");
    if (
      (periods.includes(c) || c === "选择第一项" || c === "选择第二项") &&
      planner.draft
    ) {
      void planner.ask(text, respond);
      return;
    }
    if (
      periods.includes(c) ||
      maxima.includes(c) ||
      Object.hasOwn(batches, c) ||
      c === "保存排班"
    )
      return fail("请先说修改时段，再选择并保存。");
    void planner.ask(text, respond);
  }
  const direct = (cmd: string) => () => command(cmd);
  const blocked = edit || pending;

  return (
    <div className={"win cafe" + (big ? " big" : "")} onFocusCapture={focus}>
      <a className="skip34" href="#stage34">
        跳至当前工作区
      </a>
      <header>
        <div className="brand34">
          <span>
            <Coffee size={24} />
          </span>
          同桌咖啡 <small>远程工位</small>
        </div>
        <div className="row wrap">
          <button
            aria-pressed={big}
            onClick={direct(big ? "标准字" : "大字模式")}
          >
            <Type size={18} />
            {big ? "标准字" : "大字"}
          </button>
          <button
            aria-pressed={auto}
            onClick={direct(auto ? "关闭读屏" : "开启读屏")}
          >
            <Headphones size={18} />
            {auto ? "关闭读屏" : "开启读屏"}
          </button>
          <button
            aria-keyshortcuts="F9"
            onClick={direct(voice.speaking ? "停止朗读" : "朗读本页")}
          >
            <Volume2 size={18} />
            {voice.speaking ? "停止朗读" : "朗读本页"}
            <kbd>F9</kbd>
          </button>
        </div>
      </header>
      <main>
        <div className="bar top34">
          <div>
            <h1>{demo ? "争班演示" : "远程上岗工作台"}</h1>
            <p>
              {demo
                ? "独立练习 · 不影响原班表"
                : "模拟周一至周日 · 20 位虚拟伙伴"}
            </p>
          </div>
          <div className="row wrap">
            <a className="practice" href={demo ? "/s/34" : "/s/34?demo=1"}>
              {demo ? "返回原班表" : "争班演示"} <ChevronRight size={17} />
            </a>
            <label>
              当前伙伴
              <select
                aria-label="切换虚拟员工"
                disabled={blocked}
                value={id}
                onChange={(e) => command(people[+e.target.value])}
              >
                {staff.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} · {plan[p.id].length} 班
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
        {!edit && s >= 0 && (
          <PunchPanel
            r={r}
            now={now}
            s={s}
            person={person}
            today={daily(week, id, now)}
            times={timing}
            setTimes={setTimes}
            run={command}
            pending={pending}
            another={mine.some((t) => !records[t].closed)}
          />
        )}
        <section
          className={"voice34" + (voice.phase ? " active" : "")}
          aria-label="中文语音助手"
        >
          <div className="assistant34">
            <div className="label34">
              <AudioLines size={19} />
              语音伙伴 <small>本机对话 · Qwen2.5 / 语音 · Qwen3</small>
            </div>
            <label>
              助手
              <select
                aria-label="切换语音助手"
                value={agent}
                onChange={(e) =>
                  command(
                    e.target.value === "quick"
                      ? "切换到快捷助手"
                      : "切换到引导助手",
                  )
                }
              >
                {Object.entries(agents).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <div className="voices34">
              <label>
                音色
                <select
                  aria-label="选择音色"
                  value={tone}
                  onChange={(e) =>
                    command("换成" + tones[e.target.value as Tone])
                  }
                >
                  {Object.entries(tones).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              <button className="listen34" onClick={direct("试听声音")}>
                <Volume2 size={17} />
                试听
              </button>
            </div>
            <button
              className="hands34"
              aria-pressed={voice.continuous}
              onClick={direct(voice.continuous ? "关闭免提" : "开启免提")}
            >
              <Mic size={17} />
              {voice.continuous ? "关闭免提" : "开启免提"}
            </button>
          </div>
          <div className="talk34">
            <button
              className="go mic34"
              aria-keyshortcuts="F8"
              aria-describedby="micHint34"
              onClick={() => {
                planner.interrupt();
                report(blank);
                void voice.listen();
              }}
            >
              {voice.phase ? <Square size={21} /> : <Mic size={22} />}{" "}
              {voice.phase ? "取消语音" : "语音操作"} <kbd>F8</kbd>
            </button>
            <div className="say34">
              <div id="micHint34">
                {voice.phase ? (
                  <>
                    <AudioLines size={20} /> {voice.phase}{" "}
                    <meter
                      aria-label="麦克风音量"
                      min={0}
                      max={100}
                      value={voice.level}
                    />
                  </>
                ) : (
                  <>
                    {voice.preparing
                      ? "正在本机生成语音，可按 Esc 停止"
                      : voice.continuous
                        ? "免提中 · 说完后等我回复，按 Esc 退出"
                        : agent === "guide"
                          ? "按 F8 说说你的安排，比如“周六有事，帮我换个班”"
                          : "按 F8 说“下一步”直达页面，或说“换到三号伙伴”"}
                  </>
                )}
              </div>
              <div className="row wrap chips34">
                {commands.map((c) => (
                  <button
                    key={c}
                    aria-label={"执行指令 " + c}
                    onClick={direct(c)}
                  >
                    {c}
                  </button>
                ))}
              </div>
            </div>
            <button
              className="plain34"
              aria-expanded={help}
              onClick={() => showHelp(!help)}
            >
              {help ? "收起指令" : "全部指令"}
            </button>
          </div>
          <form
            className="chat34"
            onSubmit={(e) => {
              e.preventDefault();
              command(input, "文字");
            }}
          >
            <input
              id="typed34"
              aria-label="指令"
              maxLength={240}
              value={input}
              onChange={(e) => type(e.target.value)}
              placeholder={
                planner.draft
                  ? "可问“谁会受影响”，核对后说“确认调班”"
                  : "比如“一号和九号，周一和周三的早班对调”"
              }
            />
            {planner.busy ? (
              <button
                type="button"
                onClick={() => {
                  planner.interrupt();
                  report({ ...blank, message: "已停止，班表没有改动。" });
                }}
              >
                停止回答
              </button>
            ) : (
              <button type="submit" className="go" disabled={!input.trim()}>
                发送
              </button>
            )}
            {!blocked && !planner.busy && !planner.draft && (
              <button type="button" onClick={direct("选择调班")}>
                我想调班
              </button>
            )}
            {planner.canUndo && !planner.draft && !blocked && (
              <button type="button" onClick={direct("撤销调班")}>
                撤销调班
              </button>
            )}
          </form>
          <div className="feedback34">
            <div
              role="status"
              aria-live="polite"
              aria-atomic="true"
              className={voice.feedback || reply.error ? "bad34" : ""}
            >
              {planner.busy
                ? "正在理解你的安排，核对本周班表…"
                : voice.phase
                  ? voice.phase
                  : voice.feedback ||
                    (reply.message ? (
                      <>
                        {reply.title && <strong>{reply.title}　</strong>}
                        {reply.message}
                      </>
                    ) : (
                      <>
                        <Volume2 size={16} />
                        说“切换助手”可换助手。F9 朗读本页，Esc 停止朗读和免提。
                      </>
                    ))}
            </div>
            <button className="trial34" onClick={direct("下一步")}>
              {agent === "guide" ? "下一步怎么做？" : "前往下一步"}
            </button>
          </div>
          {planner.draft && !blocked && (
            <ShiftPanel draft={planner.draft} run={(t) => command(t)} />
          )}
          {planner.history.length > 0 && (
            <details className="history34">
              <summary>本次对话 · {planner.history.length} 轮</summary>
              {planner.history.map((turn, i) => (
                <div key={i}>
                  <b>你</b>　{turn.user}
                  <p>{turn.reply}</p>
                </div>
              ))}
              <button onClick={direct("重新聊")}>清空对话</button>
            </details>
          )}
          {help && (
            <div className="help34">
              <button
                className="trial34"
                disabled={!!voice.phase || blocked}
                onClick={() => {
                  report(blank);
                  void voice.listen(true);
                }}
              >
                合成试音 · 切到下一位
              </button>
              <p>
                可直接说“早上九点打卡”“快进到十点半”“下班结算”。培训单独记录。调班可说“我想换到周三下午”。挑好后，先看每个人的变动，确认调班才会生效。也可以说“取消调班”。
              </p>
              <p>
                允许使用麦克风，看到“正在听”后说一句，最长 12
                秒。免提会在每次回复后重新听一句，静默、切出页面或按 Esc
                时关闭。语音由本机处理，不保存录音。合成试音会模拟“下一位”，不打开麦克风。
              </p>
              <p>
                <b>语音伙伴　</b>
                切换到引导助手、切换到快捷助手、换成男声、换成女声、关闭免提。说“回到计时工位”找到正在计时的班次。问“我什么时候上班”查班次，或说“我想换个伙伴”，等追问后报编号。小禾会提示下一步，说“带我去”再打开。小简会直接打开相应页面。打卡和结算仍需自己操作。
              </p>
              <p>
                <b>补空班　</b>
                说“我要认领周三下午三点的空班”，或“把空班都填满”。听完预览后说“确认认领”或“确认补班”。也可以说“取消补班”“撤销补班”。
              </p>
              {helpGroups.map(([group, ...items]) => (
                <p key={group}>
                  <b>{group}　</b>
                  {items.join("、")}
                </p>
              ))}
              <p>
                伙伴编号一至二十。周一至周日可说九点、十一点、十三点、十五点。每周可选一至七班。已开启系统读屏时，可以关闭网页跟读，避免重复播报。
              </p>
            </div>
          )}
        </section>
        <nav className="tabs34" aria-label="工作环节">
          {tabs.map((t, j) => {
            const Icon = sections[j];
            return (
              <button
                aria-current={page === j ? "page" : undefined}
                disabled={blocked}
                key={t}
                onClick={direct(t)}
              >
                <Icon size={19} />
                {t}
              </button>
            );
          })}
        </nav>
        {demo && page === 0 && !edit && (
          <div className="bar demo34">
            <div>
              {conflict
                ? "伙伴 01 和 02 只选了周一 9 点。经 01 同意，可增加 11 点备选。"
                : plan[0].includes(1) && plan[1].includes(0)
                  ? "调班成功 · 伙伴 02 上 9 点班，伙伴 01 上 11 点班"
                  : "独立练习 · 只会清空本次练习记录"}
            </div>
            <div className="row wrap">
              {conflict && (
                <button className="go" onClick={direct("解决冲突")}>
                  增加备选并重排
                </button>
              )}
              {reset ? (
                <>
                  <button
                    onClick={() => {
                      voice.stop();
                      save(fresh(true));
                      sessionStorage.removeItem(key + "-person");
                      sessionStorage.removeItem(key + "-slot");
                      location.reload();
                    }}
                  >
                    确认清空练习记录
                  </button>
                  <button onClick={() => askReset(false)}>保留练习</button>
                </>
              ) : (
                <button onClick={() => askReset(true)}>重演</button>
              )}
            </div>
          </div>
        )}
        <div className="cols">
          <section className="box board34">
            <div className="bar boardHead34">
              <h2 id="stage34" ref={stage} tabIndex={-1}>
                {edit
                  ? person + " · 可用时段"
                  : details && page === 0
                    ? "逐人核对"
                    : tabs[page]}
              </h2>
              {page === 0 && !edit && (
                <div className="row wrap">
                  {!demo && stats.count > 20 && (
                    <button onClick={direct("稀疏排班")}>稀疏排班</button>
                  )}
                  {!details && s >= 0 && !fixed(r) && (
                    <button
                      className="moveToggle34"
                      aria-pressed={moving}
                      onClick={direct(moving ? "退出调班" : "选择调班")}
                    >
                      {moving ? "退出调班" : "我要调班"}
                    </button>
                  )}
                  <button
                    aria-expanded={details}
                    onClick={direct(details ? "关闭核对" : "逐人核对")}
                  >
                    {details ? "关闭核对" : "逐人核对"}
                  </button>
                  {details && <button onClick={exportSheet}>导出核对表</button>}
                  <button className="go" onClick={direct("自动排班")}>
                    自动排班
                  </button>
                </div>
              )}
              {page > 0 && (
                <span className="stamp34">
                  {person} · {slotName(s)}
                </span>
              )}
            </div>
            {edit ? (
              <div>
                <div className="bar cap34">
                  <label>
                    每周最多
                    <select
                      value={cap}
                      onChange={(e) => command(maxima[+e.target.value - 1])}
                    >
                      {limits.map((n) => (
                        <option key={n} value={n} disabled={n < pinned.length}>
                          {n} 班
                        </option>
                      ))}
                    </select>
                  </label>
                  <b>已选 {draft.length} / 28 个时段</b>
                </div>
                <p>
                  按意愿多选，第一项为首选。再次点击可取消。已打卡的班次将保留。
                </p>
                <div className="row wrap bulk34">
                  {Object.keys(batches).map((k) => (
                    <button key={k} onClick={direct(k)}>
                      {k}
                    </button>
                  ))}
                </div>
                <div className="week times">
                  {dayNames.map((d, i) => (
                    <div key={d}>
                      <b>周{d}</b>
                      {times.slice(i * 4, i * 4 + 4).map((t) => (
                        <button
                          key={t}
                          disabled={pinned.includes(t)}
                          aria-label={
                            spokenSlot(t) +
                            (draft[0] === t ? " 首选" : "") +
                            (pinned.includes(t) ? " 已打卡" : "")
                          }
                          aria-pressed={draft.includes(t)}
                          onClick={direct(periods[t])}
                          className={draft.includes(t) ? "go" : ""}
                        >
                          <strong>{slotName(t).slice(3, 8)}</strong>
                          <span>
                            {pinned.includes(t)
                              ? "锁定"
                              : draft[0] === t
                                ? "★ 首选"
                                : draft.includes(t)
                                  ? "✓ 已选"
                                  : "可选"}
                          </span>
                        </button>
                      ))}
                    </div>
                  ))}
                </div>
                <div className="bar">
                  <span>
                    {draft.length
                      ? "首选 " + slotName(draft[0])
                      : "本周未选时段，保存后不排班。"}
                  </span>
                  <div className="row wrap">
                    <button onClick={direct("取消修改")}>取消修改</button>
                    <button className="go" onClick={direct("保存排班")}>
                      保存并排班
                    </button>
                  </div>
                </div>
              </div>
            ) : page === 0 ? (
              <div>
                <div className="checks34">
                  {[
                    ["已排班次", stats.count + " / 28"],
                    ["已排伙伴", stats.people + " / 20"],
                    ["满足首选", stats.first + " 人"],
                    ["超出时段", stats.outside],
                    ["重复占班", stats.duplicate],
                  ].map(([label, value]) => (
                    <div key={label}>
                      <small>{label}</small>
                      <b>{value}</b>
                    </div>
                  ))}
                </div>
                {stats.waiting.length > 0 && (
                  <div className="pending34">
                    <div>
                      待安排　
                      {stats.waiting.map((i) => (
                        <button key={i} onClick={direct(people[i])}>
                          {name(i)} ·{" "}
                          {slots[i].length ? "时段冲突" : "未填时段"}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {vacancies.render(command, moving)}
                {details ? (
                  <table className="audit34">
                    <caption>20 位虚拟伙伴 · 首选排在第一项</caption>
                    <thead>
                      <tr>
                        <th scope="col">伙伴</th>
                        <th scope="col">可用时段</th>
                        <th scope="col">已排 / 上限</th>
                      </tr>
                    </thead>
                    <tbody>
                      {staff.map(({ id: i }) => (
                        <tr key={i}>
                          <th scope="row">
                            <button onClick={direct(people[i])}>
                              {name(i)}
                            </button>
                          </th>
                          <td>
                            {slots[i].map((t) => (
                              <div key={t}>{slotName(t)}</div>
                            ))}
                            {!slots[i].length && "未填写"}
                          </td>
                          <td>
                            <b>
                              {plan[i].length} / {caps[i]} 班
                            </b>
                            {plan[i].map((t) => (
                              <div key={t}>{slotName(t)}</div>
                            ))}
                            <small>{explain(week, i)}</small>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <div className="week">
                    {dayNames.map((day, i) => (
                      <div key={day}>
                        <b>周{day}</b>
                        {times.slice(4 * i, 4 * i + 4).map((t) => {
                          const worker = owner(t),
                            selected = worker === id;
                          return (
                            <button
                              key={t}
                              aria-label={
                                spokenSlot(t) +
                                " " +
                                (worker < 0
                                  ? moving
                                    ? "空班 调到此时"
                                    : "空班 认领，保留原班"
                                  : name(worker) + " " + state(records[t]))
                              }
                              aria-pressed={selected}
                              aria-current={t === s ? "true" : undefined}
                              disabled={
                                (worker < 0 && fixed(records[t])) ||
                                (moving &&
                                  (s < 0 ||
                                    fixed(r) ||
                                    selected ||
                                    fixed(records[t])))
                              }
                              onClick={direct(
                                (moving
                                  ? "#move"
                                  : worker < 0
                                    ? "#claim"
                                    : "#slot") + t,
                              )}
                              className={
                                selected
                                  ? "go"
                                  : worker < 0
                                    ? "free34"
                                    : moving
                                      ? "target34"
                                      : ""
                              }
                            >
                              <small>{slotName(t).slice(3, 8)}</small>
                              <strong>
                                {worker < 0
                                  ? moving
                                    ? "空班"
                                    : "认领空班"
                                  : name(worker)}
                              </strong>
                            </button>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                )}
                <div className="bar foot34">
                  <small>
                    计划每班 2 小时 · 深色为本人班次，边框标记当前班次
                  </small>
                  <button onClick={direct("朗读班表")}>
                    <Volume2 size={16} />
                    朗读班表
                  </button>
                </div>
                <p className="sub">
                  只排本人可用时段，优先让更多伙伴有班上。已有培训或工时的班次固定，其余可重新安排。
                </p>
              </div>
            ) : page === 1 ? (
              <div>
                <h3>远程交接微课</h3>
                <ol className="course34">
                  {courses.map((v, j) => (
                    <li key={v}>
                      <b>{j + 1}</b>
                      {v}
                    </li>
                  ))}
                </ol>
                {r.trained ? (
                  <>
                    <p className="done34">
                      <Check size={20} /> 培训已打卡　
                      {new Date(r.trained).toLocaleString("zh-CN")}
                    </p>
                    <button className="go" onClick={direct("上岗计时")}>
                      进入计时 <ArrowRight size={17} />
                    </button>
                  </>
                ) : (
                  <fieldset>
                    <legend>画面中断时怎么做？</legend>
                    {options.map((v, j) => (
                      <button
                        className={choice === j ? "go option34" : "option34"}
                        key={v}
                        aria-pressed={choice === j}
                        onClick={direct(j ? "选择第二项" : "选择第一项")}
                        disabled={s < 0}
                      >
                        <span>{j + 1}</span>
                        {v}
                        {choice === j && <Check size={18} />}
                      </button>
                    ))}
                    {s < 0 ? (
                      <p>当前尚未排班，请先申报可用时段。</p>
                    ) : (
                      <button
                        className="go"
                        disabled={choice === -1}
                        onClick={direct("完成培训")}
                      >
                        完成培训
                      </button>
                    )}
                  </fieldset>
                )}
              </div>
            ) : page === 2 ? (
              <div>
                <div className="dial">
                  <strong>{s < 0 ? "尚未排班" : state(r)} · 实计工时</strong>
                  <div role="timer" aria-live="off" aria-label="累计工时">
                    {clock(elapsed)}
                  </div>
                  <b>¥{amount(elapsed)}　/　每小时 30 元</b>
                </div>
                {s < 0 ? (
                  <button onClick={direct("排班表")}>先排班</button>
                ) : r.closed ? (
                  <button className="go" onClick={direct("结算记录")}>
                    查看结算记录
                  </button>
                ) : (
                  <div className="bar">
                    <p>
                      {hasWork(r)
                        ? "上方可修改时间、暂停或直接下班结算。"
                        : "点上方“上班打卡”，也可以说“九点打卡”。"}
                    </p>
                    {!!elapsed && !pending && (
                      <button onClick={direct("结束结算")}>核对后结算</button>
                    )}
                  </div>
                )}
                <p className="sub">
                  培训单独打卡。计划时段仅供排班，工资按上下班时间扣除暂停后计算。快进后可继续计时或直接结算。
                </p>
              </div>
            ) : (
              <div>
                <div className="sum34">
                  <small>全店本周已结算 · {closed.length} 班</small>
                  <strong>¥{total(week)}</strong>
                  <p>
                    {person} · 已结算{" "}
                    {mine.filter((t) => records[t].closed).length} 班 · ¥
                    {total({ ...week, records: mine.map((t) => records[t]) })}
                  </p>
                </div>
                {!closed.length ? (
                  <p>暂无已结算班次</p>
                ) : (
                  <table className="audit34">
                    <caption>模拟结算明细 · 计划班次与实际打卡</caption>
                    <thead>
                      <tr>
                        {["伙伴", "班次与打卡", "实计工时", "金额（元）"].map(
                          (x) => (
                            <th scope="col" key={x}>
                              {x}
                            </th>
                          ),
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {closed.map((t) => (
                        <tr key={t}>
                          <th scope="row">{name(owner(t))}</th>
                          <td>
                            {slotName(t)}
                            {records[t].inAt != null && (
                              <small>
                                上班 {stamp(records[t].inAt!)} · 下班{" "}
                                {formatEnd(records[t], now)}
                                {records[t].manual ? " · 已调时" : ""}
                                {!!records[t].rest &&
                                  " · 暂停 " + clock(records[t].rest!)}
                              </small>
                            )}
                          </td>
                          <td>
                            {clock(records[t].ms)}
                            <small>
                              {(records[t].ms / 1000).toFixed(3)} 秒
                            </small>
                          </td>
                          <td>¥{amount(records[t].ms)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                <p className="sub">
                  每小时 30 元。实计毫秒 × 3000 分 ÷
                  3600000，逐班四舍五入到分后相加。仅作模拟，不涉及支付。
                </p>
                <p>
                  <button onClick={exportSheet}>导出核对表</button>
                </p>
              </div>
            )}
          </section>
          <aside className="stack">
            <section className="lead">
              <div className="bar">
                <h2>{person}</h2>
                <span className="pill34">{s < 0 ? "待安排" : state(r)}</span>
              </div>
              <small>
                {edit ? "原班表" : "我的班次"} · 已排 {mine.length} 班 / 上限{" "}
                {caps[id]} 班
              </small>
              <div className="shifts34">
                {mine.map((t) => (
                  <button
                    key={t}
                    disabled={blocked}
                    aria-pressed={s === t}
                    aria-label={
                      "切换至" + spokenSlot(t) + " " + state(records[t])
                    }
                    onClick={direct("#slot" + t)}
                  >
                    {slotName(t)}
                    <span>{t === s ? "当前" : state(records[t])}</span>
                  </button>
                ))}
              </div>
              {!mine.length && <p>{explain(week, id)}</p>}
              <div className="bar">
                <small>
                  {anyRunning < 0
                    ? "工位空闲"
                    : name(owner(anyRunning)) + " 正在计时"}
                </small>
                <button className="read34" onClick={direct("朗读状态")}>
                  <Volume2 size={16} />
                  朗读状态
                </button>
              </div>
            </section>
            <section className="box avail34">
              <div className="bar">
                <h3>
                  {edit ? "待保存时段" : "我的可用时段"} ·{" "}
                  {(edit ? draft : slots[id]).length} 个
                </h3>
                {!edit && (
                  <button disabled={pending} onClick={direct("修改时段")}>
                    修改时段
                  </button>
                )}
              </div>
              <div className="list34">
                {(edit ? draft : slots[id]).map((t, i) => (
                  <div key={t}>
                    <span>{i === 0 ? "首选" : "备选"}</span>
                    {slotName(t)}
                    {pinned.includes(t) ? (
                      <b>已打卡</b>
                    ) : !edit && mine.includes(t) ? (
                      <b>已排</b>
                    ) : null}
                  </div>
                ))}
              </div>
              <p className="sub">
                {edit
                  ? "可在同一天选择多个时段，保存后自动重排。"
                  : explain(week, id)}
              </p>
            </section>
          </aside>
        </div>
        <footer>
          同桌咖啡 · 仅使用虚拟伙伴资料　 /　{" "}
          {demo
            ? "独立练习，记录仅在当前标签页保存"
            : "班表与工时保存在当前浏览器"}
        </footer>
      </main>
    </div>
  );
}
