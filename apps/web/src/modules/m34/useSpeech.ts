import { useState, useRef, useEffect } from "react";

import type { Tone } from "../../../../shared/agent34";
const portable = "http://127.0.0.1:18334";
let endpoint: Promise<string> | undefined;
async function locate() {
  if (location.port === "18704" || location.port === "18734") return portable;
  if (location.port !== "3004") return "";
  // A running multi-project preview may still have the previous Windows speech API.
  const ready = await fetch("/api/cafe-voice/ready", {
    method: "POST",
    headers: { "X-Cafe-Voice": "34" },
  });
  return ready.ok && (await ready.json()).version === 4 ? "" : portable;
}
export async function service(
  action: string,
  body: string | ArrayBuffer,
  signal: AbortSignal,
) {
  const base = await (endpoint ??= locate().catch(() => portable));
  const response = await fetch(base + "/api/cafe-voice/" + action, {
    method: "POST",
    signal,
    headers: {
      "X-Cafe-Voice": "34",
      "Content-Type":
        typeof body === "string"
          ? "application/json"
          : "application/octet-stream",
    },
    body,
  });
  if (!response.ok)
    throw Error(
      response.status === 503
        ? "本机中文语音包不可用，请从新版启动程序进入。"
        : response.status === 429
          ? "语音服务正忙，请稍后重试。"
          : "语音服务未就绪，请从第 34 题启动程序进入。",
    );
  return response;
}
export function useSpeech(
  run: (text: string, source: "语音" | "试音") => void,
  readPage: () => string,
  scope: string,
  tone: Tone,
  thinking: boolean,
) {
  const [phase, setPhase] = useState(""),
    [level, setLevel] = useState(0),
    [feedback, report] = useState(""),
    [preparing, prepare] = useState(false),
    [speaking, playing] = useState(false);
  const active = useRef<AbortController | null>(null),
    narration = useRef<AbortController | null>(null);
  const latest = useRef(run);
  latest.current = run;
  function stopReading() {
    narration.current?.abort();
    narration.current = null;
    prepare(false);
    playing(false);
  }
  function cancel() {
    active.current?.abort();
    active.current = null;
    setPhase("");
    setLevel(0);
  }
  function stop() {
    cancel();
    stopReading();
  }
  const [continuous, setContinuous] = useState(false);
  function endSession() {
    setContinuous(false);
    stop();
  }
  async function read(text: string) {
    stop();
    const ctl = new AbortController(),
      signal = ctl.signal;
    narration.current = ctl;
    playing(true);
    // Keep short turns intact. For page narration split at punctuation only.
    const parts: string[] = [];
    let rest = text.trim();
    while (rest) {
      let cut = rest.length;
      if (cut > 46) {
        const stops = Array.from(rest.slice(0, 46).matchAll(/[。！？]/g));
        const pauses = Array.from(rest.slice(0, 46).matchAll(/[，；、]/g));
        const pos = stops.at(-1)?.index ?? pauses.at(-1)?.index;
        if (pos !== undefined) cut = pos + 1;
        else {
          const after = rest.slice(46).search(/[。！？；，、]/);
          cut = Math.min(160, after < 0 ? cut : 47 + after);
          while (
            cut < rest.length &&
            cut > 2 &&
            /[\d.:]/.test(rest[cut]) &&
            /[\d.:]/.test(rest[cut - 1])
          )
            cut--;
        }
      }
      parts.push(rest.slice(0, cut));
      rest = rest.slice(cut).trimStart();
    }
    if (!parts.length) {
      playing(false);
      narration.current = null;
      return;
    }
    prepare(true);
    const request = (line: string) =>
      service("read", JSON.stringify({ text: line, voice: tone }), signal)
        .then((r) => r.blob())
        .catch(() => null);
    try {
      let next = request(parts[0]);
      for (let i = 0; i < parts.length; i++) {
        const blob = await next;
        if (signal.aborted) return;
        if (!blob) throw Error();
        prepare(false);
        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        try {
          if (i + 1 < parts.length) next = request(parts[i + 1]);
          await new Promise<void>((resolve, reject) => {
            const done = () => resolve();
            signal.addEventListener("abort", done, { once: true });
            audio.onended = done;
            audio.onerror = () => reject(Error());
            void audio.play().catch(reject);
          });
        } finally {
          audio.pause();
          URL.revokeObjectURL(url);
        }
      }
    } catch {
      if (!signal.aborted) {
        setContinuous(false);
        report(
          "自然语音暂时无法播放。可继续用文字或按钮，请检查本机语音包和声音输出。",
        );
      }
    } finally {
      if (narration.current === ctl) {
        narration.current = null;
        prepare(false);
        playing(false);
      }
      ctl.abort();
    }
  }
  async function listen(sample = false, handsFree = false) {
    if (active.current) {
      endSession();
      report("已取消本次语音。");
      return;
    }
    stopReading();
    const ctl = new AbortController(),
      signal = ctl.signal;
    active.current = ctl;
    report("");
    let stream: MediaStream | undefined, ctx: AudioContext | undefined;
    function release() {
      stream?.getTracks().forEach((t) => t.stop());
      if (ctx && ctx.state !== "closed") void ctx.close();
    }
    signal.addEventListener("abort", release, { once: true });
    try {
      let input: Int16Array<ArrayBuffer>;
      if (sample) {
        setPhase("正在识别合成语音「下一位」");
        const wav = await service(
          "read",
          JSON.stringify({ text: "下一位", voice: "soft" }),
          signal,
        );
        const offline = new OfflineAudioContext(1, 16000, 16000);
        const decoded = await offline.decodeAudioData(await wav.arrayBuffer());
        input = new Int16Array(decoded.length + 19200);
        input.set(
          Int16Array.from(decoded.getChannelData(0), (x) =>
            Math.round(32000 * x),
          ),
          3200,
        );
      } else {
        setPhase("等待麦克风授权");
        if (!navigator.mediaDevices?.getUserMedia)
          throw Error(
            "此窗口不支持麦克风。请用 Chrome 打开 http://127.0.0.1:18334/s/34 。",
          );
        ctx = new AudioContext({ sampleRate: 16000 });
        await ctx.resume();
        await ctx.audioWorklet.addModule("/cafe-mic.js");
        if (signal.aborted) return;
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            channelCount: 1,
            noiseSuppression: false,
            echoCancellation: true,
            autoGainControl: false,
          },
        });
        if (signal.aborted) return;
        const source = ctx.createMediaStreamSource(stream),
          worklet = new AudioWorkletNode(ctx, "cafe-input");
        setPhase(
          handsFree
            ? "正在听 · 免提中，说“关闭免提”退出"
            : "正在听，说说你的安排吧",
        );
        input = await new Promise<Int16Array<ArrayBuffer>>(
          (resolve, reject) => {
            const pcm = new Int16Array(192000);
            let pos = 0,
              heard = 0,
              last = 0;
            const timer = setTimeout(finish, 12200);
            function finish() {
              clearTimeout(timer);
              worklet.port.onmessage = null;
              if (heard < 3)
                reject(Error("没有听到清晰的声音，请检查麦克风，靠近后重试。"));
              else {
                const data = pcm.slice(0, pos);
                let peak = 0;
                for (const x of data) peak = Math.max(peak, Math.abs(x));
                if (peak && peak < 13000) {
                  const boost = Math.min(8, 20000 / peak);
                  for (let i = 0; i < data.length; i++)
                    data[i] = Math.round(data[i] * boost);
                }
                // 给短指令留出静音边界，避免本机识别器截掉首字或末字。
                const padded = new Int16Array(data.length + 12800);
                padded.set(data, 4000);
                resolve(padded);
              }
            }
            signal.addEventListener(
              "abort",
              () => {
                clearTimeout(timer);
                reject(Error("已取消"));
              },
              { once: true },
            );
            worklet.port.onmessage = (e) => {
              const block: Int16Array = e.data;
              const rms =
                Math.sqrt(block.reduce((a, x) => a + x * x, 0) / block.length) /
                32768;
              setLevel(Math.min(100, Math.round(rms * 1200)));
              pcm.set(block, pos);
              pos += block.length;
              if (rms > 0.006) {
                heard++;
                last = pos;
              }
              if (pos >= pcm.length || (heard >= 3 && pos - last >= 17280))
                finish();
            };
            source.connect(worklet);
            worklet.connect(ctx!.destination);
          },
        );
        release();
        setLevel(0);
      }
      if (signal.aborted) return;
      setPhase("本机识别中");
      const reply = await service("listen", input.buffer, signal);
      const { text } = await reply.json();
      if (signal.aborted) return;
      if (!text) {
        setContinuous(false);
        report("没听清，可以再说一遍吗？");
        return;
      }
      if (sample && text !== "下一位") {
        report("试音未通过，请检查本机语音包。");
        return;
      }
      active.current = null;
      setPhase("");
      latest.current(text, sample ? "试音" : "语音");
    } catch (e) {
      if (signal.aborted) return;
      setContinuous(false);
      if (handsFree && (e as Error).message?.startsWith("没有听到")) {
        report("这次没听到声音，免提已关闭。");
        return;
      }
      const name = (e as Error).name;
      report(
        name === "NotAllowedError"
          ? "未获麦克风权限。请在地址栏的站点设置中允许麦克风，或用 Chrome 打开本机入口。"
          : name === "NotFoundError"
            ? "未检测到麦克风，请检查输入设备。"
            : name === "NotReadableError"
              ? "麦克风可能被占用，请关闭占用它的程序后再试。"
              : name === "TypeError"
                ? "未连接本机语音服务，请双击「启动第34题」后重试。"
                : (e as Error).message || "语音未完成，请重试。",
      );
    } finally {
      release();
      if (active.current === ctl) {
        active.current = null;
        setPhase("");
        setLevel(0);
      }
    }
  }
  useEffect(() => {
    if (feedback && !/朗读|播放|已取消|免提已关闭/.test(feedback))
      void read(feedback);
  }, [feedback]);
  useEffect(() => {
    if (
      thinking ||
      !continuous ||
      phase ||
      speaking ||
      feedback ||
      document.hidden
    )
      return;
    const timer = window.setTimeout(() => {
      if (!active.current && !narration.current && !document.hidden)
        void listen(false, true);
    }, 450);
    return () => window.clearTimeout(timer);
  }, [continuous, phase, speaking, feedback, scope, thinking]);
  useEffect(() => {
    const hide = () => {
      if (document.hidden) endSession();
    };
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", endSession);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", endSession);
    };
  }, []);
  useEffect(() => {
    cancel();
    stopReading();
  }, [scope]);
  const hotkeys = useRef({ listen, readPage, read, endSession });
  hotkeys.current = { listen, readPage, read, endSession };
  useEffect(() => {
    function hotkey(e: KeyboardEvent) {
      if (e.repeat || e.ctrlKey || e.altKey || e.metaKey) return;
      const { listen, read, readPage, endSession } = hotkeys.current;
      if (e.key === "F8") {
        e.preventDefault();
        void listen();
      }
      if (e.key === "F9") {
        e.preventDefault();
        void read(readPage());
      }
      if (e.key === "Escape") {
        endSession();
      }
    }
    window.addEventListener("keydown", hotkey);
    return () => window.removeEventListener("keydown", hotkey);
  }, []);
  return {
    listen,
    read,
    stop,
    speaking,
    preparing,
    continuous,
    setContinuous,
    phase,
    level,
    feedback,
    clear: () => report(""),
  };
}
