import {fresh,auditPlan,staff,slotName} from '../apps/web/src/modules/m34/engine.ts'
import express from "express";
import { join } from "node:path";
import { mkdirSync } from "node:fs";
import { speech34 } from "../apps/api/src/modules/speech34.ts";

const app = express(),
  root = join(__dirname, "ui");
mkdirSync(join(__dirname, ".browser-cache"), { recursive: true });
app.use((req, res, next) => {
  if (req.get("host") !== "127.0.0.1:18334") {
    res.sendStatus(403);
    return;
  }
  res.set("Cache-Control", "no-store");
  next();
});
app.get('/api/sample-roster',(_,res)=>{
 const w=fresh()
 res.json({audit:auditPlan(w.slots,w.plan,w.caps),rows:staff.map((person,i)=>({name:person.name,shifts:w.plan[i].map(slotName)}))})
})
app.get("/ready" , (_, res) => res.send("CAFE34-AGENT4"));
app.use("/api/cafe-voice", express.json({ limit: "16kb" }), speech34(__dirname));
app.get(["/s/34", "/"], (_, res) => res.sendFile(join(root, "index.html")));
app.use(express.static(root));
const srv = app.listen(18334, "127.0.0.1", () =>
  console.log("http://127.0.0.1:18334/s/34"),
);
srv.on("error", (err: NodeJS.ErrnoException) => {
  if (err.code !== "EADDRINUSE") console.error(err.message);
});