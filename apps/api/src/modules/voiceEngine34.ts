import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { existsSync, readFileSync, mkdirSync, unlinkSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";

export const voices = {
  soft: "serena",
  light: "vivian",
  calm: "uncle_fu",
} as const;
type Voice = keyof typeof voices;
type Audio = { samples: Float32Array; sampleRate: number };
type Input = { acceptWaveform: (audio: Audio) => void };
type Listener = {
  createStream: () => Input;
  decodeAsync: (stream: Input) => Promise<{ text: string }>;
};

const digits = "零一二三四五六七八九";
function num(n: number): string {
  if (n < 10) return digits[n];
  if (n >= 10000) return String(n).replace(/\d/g, (d) => digits[+d]);
  const m = n >= 1000 ? 1000 : n >= 100 ? 100 : 10;
  const rest = n % m;
  return (
    (n < 20 ? "" : digits[Math.floor(n / m)]) +
    (m === 1000 ? "千" : m === 100 ? "百" : "十") +
    (rest
      ? (rest < m / 10 ? "零" : rest < 20 && rest >= 10 ? "一" : "") + num(rest)
      : "")
  );
}
export function pronounce(text: string) {
  const spoken = text
    .normalize("NFKC")
    .replace(/(^|[^\d])2\s*(班|小时|个|人|位)/g, "$1两$2")
    .replace(/\bTab\b/gi, "制表键")
    .replace(/\bEsc\b/gi, "退出键")
    .replace(/\bAgent\b/gi, "助手")
    .replace(/F([89])/g, "艾弗$1")
    .replace(/(\d+):00/g, "$1点")
    .replace(/[–—]/g, "到")
    .replace(/伙伴\s*0?(\d{1,2})(?:号)?/g, (_, n) => num(+n) + "号")
    .replace(
      /周([一二三四五六日])\s*0?(\d{1,2})点(?:到(\d{1,2})点)?/g,
      (_, d, start, end) => {
        const h = +start;
        const time = (n: number) =>
          num(n === 14 ? 2 : n > 12 ? n - 12 : n) + "点";
        return (
          "周" +
          d +
          (h < 10 ? "早上" : h < 12 ? "上午" : "下午") +
          time(h) +
          (end ? "到" + (h < 12 && +end > 12 ? "下午" : "") + time(+end) : "")
        );
      },
    )
    .replace(
      /(\d+)(?:\.(\d+))?/g,
      (_, whole, fraction) =>
        num(+whole) +
        (fraction && +fraction
          ? "点" +
            fraction
              .replace(/0+$/, "")
              .replace(/\d/g, (d: string) => digits[+d])
          : ""),
    )
    .replace(/[\s「」“”《》]/g, "")
    .replace(/[、·，：:；;,]/g, "，")
    .replace(/！|\./g, "。")
    .replace(/\?/g, "？")
    .replace(/[，。？]+([。？])/g, "$1");
  return /[，。？]$/.test(spoken) ? spoken : spoken + "。";
}

export function engines(base: string) {
  const load = createRequire(resolve(base, "server.cjs"));
  function file(dir: string, name: string) {
    const path = resolve(base, "models", dir, name);
    if (!existsSync(path)) throw Error("缺少语音模型 " + name);
    return path;
  }

  // Only bundled, generic replies are persistent. New utterances are cached in memory.
  const dir = resolve(base, "models", "mandarin34");
  const cache = new Map<string, Buffer>();
  let queue = Promise.resolve();
  let sequence = 0;
  let asr: Promise<Listener> | undefined;
  async function speak(text: string, voice: Voice, cancelled: () => boolean) {
    const line = pronounce(text);
    if (!/[\u3400-\u9fff]/.test(line)) throw Error("没有可读内容");
    const key = createHash("sha256")
      .update(voices[voice] + "/" + line)
      .digest("hex");
    const ready = resolve(dir, "phrases", key + ".wav");
    if (existsSync(ready)) return readFileSync(ready);
    if (cache.has(key)) return cache.get(key);
    const task = queue.then(async () => {
      if (cancelled()) return;
      if (cache.has(key)) return cache.get(key);
      const work = resolve(base, ".browser-cache");
      mkdirSync(work, { recursive: true });
      const filename =
        "tts-" + process.pid + "-" + Date.now() + "-" + ++sequence + ".wav";
      const output = resolve(work, filename);
      try {
        const args = [
          "--model",
          "../models/mandarin34/qwen-talker-0.6b-customvoice-Q8_0.gguf",
          "--codec",
          "../models/mandarin34/qwen-tokenizer-12hz-Q8_0.gguf",
          "--lang",
          "chinese",
          "--speaker",
          voices[voice],
          "--seed",
          "42",
          "--max-new",
          String(Math.min(900, Math.max(56, line.length * 6 + 25))),
          "-o",
          filename,
        ];
        await new Promise<void>((ok, fail) => {
          const child = spawn(file("mandarin34", "qwen-tts.exe"), args, {
            cwd: work,
            windowsHide: true,
            stdio: ["pipe", "ignore", "ignore"],
            timeout: 80000,
          });
          const watch = setInterval(() => {
            if (cancelled() && !child.killed) child.kill();
          }, 120);
          child.once("error", (e) => {
            clearInterval(watch);
            fail(e);
          });
          child.once("close", (code) => {
            clearInterval(watch);
            if (code === 0 || cancelled()) ok();
            else fail(Error("本机语音生成失败"));
          });
          child.stdin.on("error", () => {});
          child.stdin.end(line + "\n", "utf8");
        });
        if (cancelled()) return;
        const audio = readFileSync(output);
        if (audio.length < 1000 || audio.toString("ascii", 0, 4) !== "RIFF")
          throw Error("语音为空");
        if (cache.size >= 40) cache.delete(cache.keys().next().value!);
        cache.set(key, audio);
        return audio;
      } finally {
        if (existsSync(output)) unlinkSync(output);
      }
    });
    queue = task.then(
      () => {},
      () => {},
    );
    return task;
  }
  async function hear(pcm: Buffer) {
    const samples = new Float32Array(pcm.length / 2);
    let peak = 0;
    for (let i = 0; i < samples.length; i++) {
      samples[i] = pcm.readInt16LE(i * 2) / 32768;
      peak = Math.max(peak, Math.abs(samples[i]));
    }
    if (peak < 0.008) return "";
    try {
      const listener: Listener = await (asr ??= load(
        "sherpa-onnx-node",
      ).OfflineRecognizer.createAsync({
        featConfig: { sampleRate: 16000, featureDim: 80 },
        modelConfig: {
          paraformer: { model: file("para30", "model.int8.onnx") },
          tokens: file("para30", "tokens.txt"),
          provider: "cpu",
          numThreads: 3,
          debug: 0,
        },
      }));
      const stream = listener.createStream();
      stream.acceptWaveform({ samples, sampleRate: 16000 });
      return (await listener.decodeAsync(stream)).text.trim();
    } catch (e) {
      asr = undefined;
      throw e;
    }
  }
  return { speak, hear };
}
