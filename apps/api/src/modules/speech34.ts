import { localPlanner, parseRequest } from "./agentModel34.ts";
import express from "express";
import { speechText } from "../../../shared/agent34.ts";
import { engines, voices } from "./voiceEngine34.ts";

const local = (host: string) => /^(::1|(::ffff:)?127\.0\.0\.1)$/.test(host);
export function speech34(base = process.cwd()) {
  const router = express.Router();
  const engine = engines(base);
  const plan = localPlanner(base);
  let active = 0;
  router.use((req, res, next) => {
    const origin = req.get("origin") || "";
    const host = req.get("host");
    const portable =
      host === "127.0.0.1:18334" &&
      /^http:\/\/(?:127\.0\.0\.1:(?:18334|18704|18734|3004)|localhost:3004)$/.test(
        origin,
      );
    const project =
      /^http:\/\/(localhost|127\.0\.0\.1|\[::1\]):3004$/.test(origin) &&
      host === new URL(origin).host;
    if (
      !local(req.socket.remoteAddress || "") ||
      !local(req.get("x-forwarded-for") || "127.0.0.1") ||
      !(portable || project)
    ) {
      res.sendStatus(403);
      return;
    }
    if (portable) {
      res.set("Access-Control-Allow-Origin", origin);
      res.set("Access-Control-Allow-Methods", "POST");
      res.set("Access-Control-Allow-Headers", "Content-Type, X-Cafe-Voice");
      if (req.method === "OPTIONS") {
        res.sendStatus(204);
        return;
      }
    }
    if (req.get("x-cafe-voice") !== "34") {
      res.sendStatus(403);
      return;
    }
    res.set("Cache-Control", "no-store");
    next();
  });
  router.post(
    "/:action",
    express.raw({ type: "application/octet-stream", limit: "440kb" }),
    async (req, res) => {
      const action = req.params.action;
      if (action === "ready") {
        res.json({ version: 4 });
        return;
      }
      if (action === "agent") {
        const turn = parseRequest(req.body);
        if (!turn) {
          res.sendStatus(400);
          return;
        }
        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(), 45000);
        res.once("close", () => ctl.abort());
        try {
          const result = await plan(turn, ctl.signal);
          if (!res.destroyed) res.json(result);
        } catch {
          if (!res.destroyed)
            res.status(503).json({ error: "本机语言模型暂时无法响应。" });
        } finally {
          clearTimeout(timer);
        }
        return;
      }
      const tts = action === "read";
      if (!tts && action !== "listen") {
        res.sendStatus(404);
        return;
      }
      const voice = req.body?.voice ?? "soft";
      if (
        tts
          ? typeof req.body?.text !== "string" ||
            !req.body.text.trim() ||
            req.body.text.length > 180 ||
            typeof voice !== "string" ||
            !Object.hasOwn(voices, voice)
          : !Buffer.isBuffer(req.body) ||
            req.body.length < 3200 ||
            req.body.length % 2 !== 0
      ) {
        res.sendStatus(400);
        return;
      }
      if (active >= 5) {
        res.sendStatus(429);
        return;
      }
      active++;
      // An interrupted utterance frees its place even while native inference finishes.
      res.once("close", () => {
        active--;
      });
      try {
        if (tts) {
          const audio = await engine.speak(
            req.body.text,
            voice as keyof typeof voices,
            () => res.destroyed,
          );
          if (audio && !res.destroyed) res.type("audio/wav").send(audio);
        } else {
          const text = await engine.hear(req.body);
          if (!res.destroyed) res.json({ text: speechText(text) });
        }
      } catch {
        if (!res.destroyed)
          res.status(503).json({ error: "本机离线语音包不可用" });
      }
    },
  );
  return router;
}