import { existsSync } from "node:fs";
import { resolve } from "node:path";
import type { ChatHistoryItem } from "node-llama-cpp";

const modelFile = "qwen2.5-1.5b-instruct-q4_k_m.gguf";
const labels = [
  "调班",
  "查班",
  "查可用时间",
  "查工时",
  "查空班",
  "找人",
  "培训",
  "聊天",
];
const rules = [
  "你是同桌咖啡的排班助理，负责选择最合适的工具，只输出工具名，不执行命令。",
  "调班：想挪动或交换班次、有事来不了、不能出勤、请求另找时间、修改方案、对调班追问作补充。",
  "查班：询问自己或别人的班次、谁在哪天值班。查可用时间：查询本人申报的空闲时段。",
  "查工时：询问收入、工资、工作了多久、计时或结算情况。查空班：找无人值守的班。",
  "找人：想切换到另一位员工。培训：需要上岗指引。聊天：其他问题、闲聊、希望解释。",
  "例：家里临时有事周六脱不开身→调班。那天谁替我最合适→调班。礼拜一谁值班→查班。陪我说说话→聊天。",
].join("\n");

async function load(base: string) {
  const file = resolve(base, "models/shop30", modelFile);
  if (!existsSync(file)) throw Error("missing local model");
  const { getLlama, LlamaChatSession } = await import("node-llama-cpp");
  const llama = await getLlama({
    gpu: false,
    build: "never",
    skipDownload: true,
  });
  const model = await llama.loadModel({ modelPath: file, useMmap: true });
  try {
    const context = await model.createContext({
      contextSize: 2048,
      threads: 5,
      batchSize: 256,
    });
    const grammar = await llama.createGrammar({
      grammar:
        "root ::= " + labels.map((label) => JSON.stringify(label)).join(" | "),
    });
    const picker = await llama.createGrammar({
      grammar: "root ::= [ABCDEFGHIJKLZ]",
    });
    return {
      model,
      picker,
      sequence: context.getSequence(),
      LlamaChatSession,
      grammar,
    };
  } catch (e) {
    await model.dispose();
    throw e;
  }
}
type Turn = { user: string; reply: string };
export type Request34 = {
  text: string;
  history: Turn[];
  context: string;
  discussing: boolean;
  name: string;
  options?: string[];
};
export function parseRequest(data: unknown): Request34 | undefined {
  if (!data || typeof data !== "object") return;
  const { text, history, context, discussing, name, options } =
    data as Partial<Request34>;
  if (
    typeof text !== "string" ||
    !text.trim() ||
    text.length > 240 ||
    !Array.isArray(history) ||
    typeof context !== "string"
  )
    return;
  return {
    text: text.trim(),
    options: Array.isArray(options)
      ? options
          .filter((x) => typeof x === "string")
          .slice(0, 12)
          .map((x) => x.slice(0, 72))
      : undefined,
    context: context.slice(0, 480),
    name: name === "小简" ? "小简" : "小禾",
    discussing: discussing === true,
    history: history
      .slice(-4)
      .filter(
        (t) => t && typeof t.user === "string" && typeof t.reply === "string",
      )
      .map((t) => ({
        user: t.user.slice(0, 160),
        reply: t.reply.slice(0, 160),
      })),
  };
}

export function localPlanner(base: string) {
  let engine: ReturnType<typeof load> | undefined,
    queue = Promise.resolve(),
    active = 0;
  let idle: ReturnType<typeof setTimeout> | undefined;
  return async (request: Request34, signal: AbortSignal) => {
    if (active >= 3) throw Error("busy");
    active++;
    clearTimeout(idle);
    const before = queue;
    let release!: () => void;
    queue = new Promise<void>((resolve) => {
      release = resolve;
    });
    try {
      await before;
      signal.throwIfAborted();
      const ctx = await (engine ??= load(base).catch((e) => {
        engine = undefined;
        throw e;
      }));
      signal.throwIfAborted();
      async function ask(
        system: string,
        question: string,
        route: boolean | "pick",
      ) {
        const session = new ctx.LlamaChatSession({
          contextSequence: ctx.sequence,
          autoDisposeSequence: false,
          systemPrompt: system,
        });
        try {
          if (!route) {
            const history: ChatHistoryItem[] = [
              { type: "system", text: system },
            ];
            for (const t of request.history)
              history.push(
                { type: "user", text: t.user },
                { type: "model", response: [t.reply] },
              );
            session.setChatHistory(history);
          }
          return (
            await session.prompt(question, {
              signal,
              maxTokens: route === "pick" ? 1 : route ? 12 : 110,
              temperature: route ? 0 : 0.3,
              grammar:
                route === "pick" ? ctx.picker : route ? ctx.grammar : undefined,
              repeatPenalty: { penalty: route ? 1 : 1.1 },
            })
          ).trim();
        } finally {
          session.dispose({ disposeSequence: false });
        }
      }
      const previous = request.history
        .slice(-2)
        .map((t) => "用户：" + t.user + "\n助手：" + t.reply)
        .join("\n");
      if (request.options?.length) {
        const options = request.options;
        const letter = await ask(
          "你为咖啡厅员工推荐调班方案。用户要求在前，可行方案在后。按用户最后的偏好选时间最合适的一班，如避开早起、尽量晚、离周末近或减少受影响的人。没有特别偏好时选影响人数最少的一班。只输出一个选项字母。都不合适输出Z。",
          "用户的请求：" +
            request.history
              .slice(-3)
              .map((t) => t.user)
              .concat(request.text)
              .join("，") +
            "\n可行方案：\n" +
            options
              .map((v, i) => String.fromCharCode(65 + i) + ". " + v)
              .join("\n") +
            "\n首选字母：",
          "pick",
        );
        const n = letter.charCodeAt(0) - 65;
        return {
          tool: "比较方案",
          suggestion: n >= 0 && n < options.length ? n : null,
          model: "Qwen2.5-1.5B-Instruct",
        };
      }
      const tool = await ask(
        rules,
        (previous ? previous + "\n" : "") +
          (request.discussing
            ? "正在商量调班，用户补充日期、时间、选择方案、询问谁会受影响时都选择调班。\n"
            : "") +
          "这次用户说：" +
          request.text +
          "\n应该调用的工具名：",
        true,
      );
      if (!labels.includes(tool)) throw Error("invalid tool");
      let answer = "";
      if (tool === "聊天") {
        answer = await ask(
          "你是同桌咖啡的本机工作助手" +
            request.name +
            "，用温和简短的中文直接回答，最多两句。可以谈心或解释工作。鼓励新人时可以说“第一天紧张很正常，我们先一起看交接步骤”。不知道对方的经验、身份和过往，绝不推测。不要称呼编号。你只在模拟工作台，能协助调班、查班、查工时，不控制真实设备。你无权写入、承诺或声称已修改任何信息，禁止虚构数据。资料：" +
            request.context,
          request.text,
          false,
        );
      }
      return { tool, answer, model: "Qwen2.5-1.5B-Instruct" };
    } finally {
      release();
      active--;
      if (!active) {
        idle = setTimeout(() => {
          const e = engine;
          engine = undefined;
          void e?.then((x) => x.model.dispose()).catch(() => {});
        }, 180000);
        idle.unref();
      }
    }
  };
}
