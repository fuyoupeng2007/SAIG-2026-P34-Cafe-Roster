import { normalize, people } from "./voice34.ts";

export const agents = { guide: "小禾 · 引导助手", quick: "小简 · 快捷助手" };
export const tones = { soft: "轻柔女声", light: "明亮女声", calm: "温和男声" };
export const preview = "你好呀，今天想怎么安排？咱们一起看看吧。";
export type Agent = keyof typeof agents;
export type Tone = keyof typeof tones;
export type FollowUp =
  "partner" | "training" | "timer" | "ledger" | "edit" | "";
export type Context = {
  agent: Agent;
  follow: FollowUp;
  edit: boolean;
  pending: boolean;
  assigned: boolean;
  trained: boolean;
  closed: boolean;
  running: boolean;
  elapsed: number;
  choice: number;
  person: string;
  shifts: string;
  current: string;
  busy: string;
  count: number;
};
type Intent =
  | { type: "command"; action: string }
  | { type: "answer"; message: string; follow?: FollowUp }
  | { type: "agent"; agent: Agent }
  | { type: "tone"; tone: Tone }
  | { type: "continuous"; enabled: boolean }
  | { type: "preview" };

const direct = (action: string): Intent => ({ type: "command", action });
const say = (message: string, follow?: FollowUp): Intent => ({
  type: "answer",
  message,
  follow,
});
const routes = {
  training: "培训打卡",
  timer: "上岗计时",
  ledger: "结算记录",
  edit: "修改时段",
};

// Keep homophones local to speech input. Never infer a settlement confirmation.
const homophones: Record<string, string> = {
  上港纪时: "上岗计时",
  上岗记时: "上岗计时",
  上岗纪时: "上岗计时",
  上岗及时: "上岗计时",
  上港计时: "上岗计时",
  结数结算: "结束结算",
  竹人核对: "逐人核对",
  主人核对: "逐人核对",
  打字模式: "大字模式",
  开启毒品: "开启读屏",
  关闭毒品: "关闭读屏",
  打开毒品: "开启读屏",
  打开毒屏: "开启读屏",
  开启毒屏: "开启读屏",
  关闭毒屏: "关闭读屏",
  下一本: "下一班",
  尽早办: "仅早班",
  继续计食: "继续计时",
  大开免提: "打开免提",
  关闭命题: "关闭免提",
  打开命题: "打开免提",
};
export function speechText(text: string) {
  const raw = text
    .replace(/\s/g, "")
    .replace(/^(上班|下班|现在|开始)?(?:打咖|打卡儿|打咔|打卡)$/, "$1打卡")
    .replace(/^(?:下班)(?:结算|结蒜|计算|结算了|结帐)$/, "下班结算")
    .replace(/^(快进|快镜|快劲|快境|快近)(?:到|道)/, "快进到")
    .replace(/^(确认|确定)(?:掉班|调斑|掉斑)$/, "$1调班")
    .replace(
      /(?:班次|单词|班辞|班子|斑次)?(?:队调|对掉|对调|对吊)(?=一下|吧|$)/g,
      "对调",
    )
    .replace(
      /(?:火班|或半|伙办|伙半|火伴|火半|伙伴儿)(?=[零〇幺一二两三四五六七八九十\d])/g,
      "伙伴",
    )
    .replace(/^(?:沃|或)(?=周[一二三四五六日末])/, "我")
    .replace(
      /^(取消|不要|不想|我想|我想换|想换|帮我)(?:掉班|掉斑|调斑|调般)(?:德|的)?$/,
      "$1调班",
    )
    .replace(
      /^(?:不要|不想|先别|别)(?:却认|去认|确认)(?:调班|掉班|掉斑|换班)$/,
      "取消调班",
    );
  if (Object.hasOwn(homophones, raw)) return homophones[raw];
  return raw
    .replace(
      /(?:火班|或半|伙办|伙半|火伴|火半|伙伴)(?=[零一二两三四五六七八九十儿\d]+$)/,
      "伙伴",
    )
    .replace(/伙伴儿$/, "伙伴二")
    .replace(/([男女])生$/, "$1声");
}

function step(c: Context): Intent {
  const guide = c.agent === "guide";
  const offer = (target: keyof typeof routes, hint: string) =>
    guide
      ? say(hint + " 说“带我去”，我帮你打开。", target)
      : direct(routes[target]);
  if (c.pending) return say("正在核对这班的工时。请说“确认结算”或“取消结算”。");
  if (c.edit)
    return say("选好时段后，说“保存排班”。想保留原来的安排，就说“取消修改”。");
  if (!c.assigned)
    return offer("edit", c.person + " 这周还没排到班，可以先选方便的时段。");
  if (c.closed) return offer("ledger", "这班已经结算了，可以去看记录。");
  if (!c.trained && c.choice >= 0)
    return say("你已经选了答案。说“完成培训”就能提交。");
  if (c.running) return say("这班正在计时。想休息一会儿，就说“暂停计时”。");
  if (c.busy) return say(c.busy + " 正在用工位，请等这班暂停后再开始。");
  return offer(
    "timer",
    c.elapsed
      ? "这班暂停了。准备好以后，可以说“继续计时”。"
      : "培训完成了。点上方的“上班打卡”，就从现在开始计时。培训可以单独打卡。",
  );
}

// The agent can open a work area or propose the next action. Writes still go through Page34.
export function decide(text: string, c: Context): Intent {
  const compact = text.trim().replace(/[。！!，,、？?\s]/g, "");
  const raw = compact
    .replace(/^(?:你好)?(?:小禾|小河|小简|小剪|助手)/, "")
    .replace(
      /^(?:请你帮我|请帮我|麻烦你|麻烦|帮我|给我|请你|请|我要|我想要|我想)/,
      "",
    )
    .replace(/(?:吧|好吗|可以吗)$/, "");
  if (/^(?:切换|换|换个|换一个)(?:语音)?(?:助手|智能体|agent)$/i.test(raw))
    return { type: "agent", agent: c.agent === "guide" ? "quick" : "guide" };
  if (
    /^(?:切换到?|换到|换成|用|启用|选择|打开)?(?:小禾|小河|引导(?:助手|模式)|陪伴(?:助手|模式))$/.test(
      raw,
    )
  )
    return { type: "agent", agent: "guide" };
  if (
    /^(?:切换到?|换到|换成|用|启用|选择|打开)?(?:小简|小剪|快捷(?:助手|模式)|简洁(?:助手|模式))$/.test(
      raw,
    )
  )
    return { type: "agent", agent: "quick" };
  if (/^(?:试听|听听声音|试听声音|试听音色)$/.test(raw))
    return { type: "preview" };
  const tone = raw
    .replace(/^(?:把)?(?:声音|音色|语音)/, "")
    .match(
      /^(?:切换到?|换到|换成|改成|用|选择)?(温柔女声|轻柔女声|温柔一点|女声|明亮女声|温和男声|男声)$/,
    );
  if (tone)
    return {
      type: "tone",
      tone: tone[1].includes("男")
        ? "calm"
        : tone[1] === "明亮女声"
          ? "light"
          : "soft",
    };
  if (/^(?:打开|开启|开始)(?:免提|连续对话|连续语音)$/.test(raw))
    return { type: "continuous", enabled: true };
  if (/^(?:关闭|结束|停止|退出)(?:免提|连续对话|连续语音|聆听|监听)$/.test(raw))
    return { type: "continuous", enabled: false };
  if (
    /^(?:下一步|下一步怎么做|下一步做什么|接下来呢|接下来做什么|我该怎么做|怎么上岗|上班|上岗|带我上岗)$/.test(
      raw,
    )
  )
    return step(c);
  if (
    /^(?:我什么时候上班|什么时候上班|我有几班|我这周有几班|我的班表|看看我的班表|我的班次有哪些|这周我哪天上班|我哪天上班)$/.test(
      raw,
    )
  )
    return say(
      c.assigned
        ? c.person + " 这周有 " + c.count + " 班，" + c.shifts + "。"
        : c.person + " 这周还没排到班。",
    );
  if (/^(?:现在是谁|我是谁|当前伙伴|现在是哪位伙伴)$/.test(raw))
    return say(
      "当前是" +
        c.person +
        "。" +
        (c.assigned ? "选中的是" + c.current + "。" : "本周还没有班次。"),
    );
  if (/^(?:谁在上班|谁在计时|工位有人吗|工位空闲吗)$/.test(raw))
    return say(c.busy ? c.busy + " 正在计时。" : "工位现在空着。");
  if (/^(?:你好|你是谁|你能做什么|你能做啥)$/.test(compact))
    return say(
      c.agent === "guide"
        ? "我是小禾。你可以问我下一步怎么做，也可以说，换到三号伙伴。"
        : "我是小简。说下一步，我就打开对应页面。",
    );
  if (
    /^(?:带我去|帮我打开|打开吧|就去这里)$/.test(compact) &&
    c.follow &&
    c.follow !== "partner" &&
    !c.edit &&
    !c.pending
  )
    return direct(routes[c.follow]);
  if (
    /^(?:切换|换|换个|换一个|换一位|切换一下)(?:虚拟)?伙伴$/.test(raw) &&
    !c.edit &&
    !c.pending
  )
    return say("想换到几号伙伴？请说一到二十之间的编号。", "partner");
  if (
    /^(?:回到|切回|切到|切换到|换到|找到|找一下)(?:正在)?(?:上岗|上班|计时|工作)(?:的)?(?:伙伴|那一班|那个人|工位)$/.test(
      raw,
    )
  )
    return direct("回到计时工位");
  const who = raw
    .replace(/^(?:切换到?|切到|换到|换成|选中|选择|选|换)/, "")
    .replace("两", "二");
  const numbered = who.match(
    /^(?:伙伴第?([零一二三四五六七八九十\d]+)号?|第?([零一二三四五六七八九十\d]+)(?:号|位|个)(?:伙伴)?)$/,
  );
  const n =
    numbered?.[1] ||
    numbered?.[2] ||
    (c.follow === "partner" && /^[零一二三四五六七八九十\d]+$/.test(who)
      ? who
      : "");
  if (n) {
    const action = normalize("伙伴" + n);
    return people.includes(action)
      ? direct(action)
      : say("伙伴编号从一到二十，请再说一次。", "partner");
  }
  if (/^(?:下一个伙伴|下一位伙伴|换下一位|换到下一位|换下一个伙伴)$/.test(raw))
    return direct("下一位");
  if (/^(?:上一个伙伴|上一位伙伴|换上一位|换到上一位)$/.test(raw))
    return direct("上一位");
  if (
    /^(?:看|看看|查看|打开)(?:这周的?|本周的?)?(?:班表|排班表|排班)$/.test(raw)
  )
    return direct("排班表");
  if (/^(?:休息一下|休息一会儿|先暂停一下|暂停一下|暂停计时)$/.test(raw))
    return direct("暂停计时");
  if (/^(?:继续上班|继续上岗|恢复工作)$/.test(raw)) return direct("继续计时");
  if (/^(?:念一下班表|念班表|读一下班表|读班表)$/.test(raw))
    return direct("朗读班表");
  if (/^(?:现在上了多久|上了多久|我工作了多久|我上了多久)$/.test(raw))
    return direct("朗读状态");
  if (/^(?:算了|取消|不用了)$/.test(raw) && c.follow)
    return say("好的，保持现在的设置。");
  // Keep all other actions, especially confirmation, on the existing exact-match path.
  const addressed = compact.replace(
    /^(?:你好)?(?:小禾|小河|小简|小剪|助手)/,
    "",
  );
  return direct(normalize(addressed));
}
