import {test} from "node:test";
import assert from "node:assert/strict";
import {sparseWeek,auditPlan,auditSheet,amount,locked,replan,stamp,total} from "../apps/web/src/modules/m34/engine.ts";
import {exchange,commit,consult} from "../apps/web/src/modules/m34/shiftAgent.ts";
import {punch,parsePunch,formatEnd,daily,overlaps} from "../apps/web/src/modules/m34/punch34.ts";
const now=new Date(2026,11,19,9,0,0,0).getTime(),minute=60_000;
test("20 位伙伴每人一班，每天有空位，540 个目标全部提交并检查",()=>{
 const w=sparseWeek();const audit=auditPlan(w.slots,w.plan,w.caps);
 assert.equal(audit.count,20);assert.equal(audit.people,20);assert.equal(new Set(audit.empty.map(t=>Math.floor(t/4))).size,7);
 let count=0;
 for(const [id,[from]] of w.plan.entries()){
  for(let to=0;to<28;to++){
   if(from===to) continue;
   const q=exchange(w,id,from,to);assert.ok(q);
   const z=commit(w,id,{person:id,snapshot:JSON.stringify(w),choices:[q],selected:q})!;
   assert.deepEqual(z.plan[id],[to]); const audit=auditPlan(z.slots,z.plan,z.caps);
   assert.equal(audit.count,20);assert.equal(audit.outside+audit.over+audit.duplicate,0);
   assert.equal(audit.people,20);assert.ok(z.slots.every((v,i)=>i===id||v.join()===w.slots[i].join()));count++;
  }
 }
 assert.equal(count,540);
 const draft=consult(w,0,0,"一号和九号，周三和周一的早班互换","查班","").draft!;
 assert.deepEqual(commit(w,0,draft)?.plan[8],[0]);
});
test("不依赖培训。打卡后暂停五分钟，累计15分钟，刷新不丢失，封账防重",()=>{
 const w=sparseWeek();
 let r=punch(w.records[0],{action:"in"},now);
 w.records[0]=r;assert.deepEqual(locked(w)[0],[0]);assert.equal(exchange(w,0,0,11),undefined);
 assert.deepEqual(replan(w).plan[0],[0]);assert.equal(r.trained,undefined);
 r=punch(r,{action:"pause"},now+10*minute);
 r=punch(JSON.parse(JSON.stringify(r)),{action:"resume"},now+15*minute);
 r=punch(r,{action:"end"},now+20*minute);
 assert.equal(r.ms,900000);assert.equal(r.rest,300000);assert.equal(amount(r.ms),"7.50");
 assert.equal(stamp(r.inAt!),"09:00:00");assert.equal(formatEnd(r,now),"09:20:00");
 assert.throws(()=>punch(r,{action:"end"},now));assert.throws(()=>punch(r,{action:"adjust",start:"08:00"},now));w.records[0]=r;
 assert.match(auditSheet(w),/09:00:00 → 09:20:00,900.000,7.50/);
});
test("时间可改、快进停止、跨日明确选择。按实际时长计薪",()=>{
 let r=punch({ms:0},{action:"in",start:"09:00"},now);
 r=punch(r,{action:"seek",end:"10:30"},now+110);
 assert.equal(amount(r.ms),"45.00");assert.equal(r.started,undefined);
 r=punch(r,{action:"adjust",start:"08:30"},now+180000);assert.equal(amount(r.ms),"60.00");
 assert.throws(()=>punch(r,{action:"end",end:"08:00"},now));assert.throws(()=>punch(r,{action:"seek",end:"25:08"},now));
 const paid=punch(r,{action:"end",end:"17:00"},now);assert.equal(amount(paid.ms),"255.00");
 const overnight=punch(r,{action:"end",start:"23:00",end:"00:15",tomorrow:true},now);assert.equal(amount(overnight.ms),"37.50");
 const w=sparseWeek();w.records[0]=paid;
 assert.equal(daily(w,0,now),25500);assert.equal(daily(w,1,now),0);assert.equal(daily(w,0,now+86400000),0);assert.equal(total(w),"255.00");
 assert.ok(overlaps(w,0,20,paid));assert.ok(!overlaps(w,0,20,overnight));
});
test("口述时间与否定语句，设置下班时间不能直接结算",()=>{
 assert.equal(parsePunch("现在打卡")?.action,"in");assert.equal(parsePunch("从现在开始打卡")?.action,"in");
 assert.equal(parsePunch("请帮我早上九点半打卡")?.start,"09:30");
 assert.equal(parsePunch("上班时间改成八点半")?.start,"08:30");
 assert.equal(parsePunch("把下班时间改到下午五点")?.action,"seek");
 assert.equal(parsePunch("快进到下午三点十五分")?.end,"15:15");assert.equal(parsePunch("快进一小时")?.add,60);
 assert.equal(parsePunch("下午五点上班下午六点半下班")?.end,"18:30");
 for(const text of ["不要下班结算","我怎么打卡","我几点钟上班","我周一上班吗","还不能下班","今天要下班吗"])assert.equal(parsePunch(text),undefined);
});
