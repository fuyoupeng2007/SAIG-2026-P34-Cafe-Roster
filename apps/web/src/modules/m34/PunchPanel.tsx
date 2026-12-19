import { Clock3, Check } from "lucide-react";
import {
  amount,
  clock,
  duration,
  hasWork,
  slotName,
  stamp,
  type Record34,
} from "./engine";
import { formatEnd, punch } from "./punch34";
export type Timing = { start: string; end: string; tomorrow: boolean };
export const blankTimes: Timing = { start: "", end: "", tomorrow: false };
export function PunchPanel({
  r,
  now,
  s,
  person,
  today,
  times,
  setTimes,
  run,
  pending,
  another,
}: {
  r: Record34;
  now: number;
  s: number;
  person: string;
  today: number;
  times: Timing;
  setTimes: (v: Timing) => void;
  run: (s: string) => void;
  pending: boolean;
  another: boolean;
}) {
  const started = hasWork(r);
  const { start, end, tomorrow } = times;
  const elapsed = duration(r, now);
  let preview = elapsed,
    error = "";
  if (started && !r.closed && (end || start)) {
    try {
      preview = punch(r, { action: "check", start, end, tomorrow }, now).ms;
    } catch (e) {
      error = (e as Error).message;
    }
  }
  const main = (text: string) => (
    <button type="button" className="go punchGo" onClick={() => run(text)}>
      {r.closed ? <Check size={19} /> : <Clock3 size={19} />}
      {text}
    </button>
  );
  return (
    <section className="punch34" aria-label="上下班打卡">
      <div className="clockGrid34">
        <div className="who34">
          <div className="clockTag34">
            <i aria-hidden="true" />
            {person} ·{" "}
            {r.closed
              ? "本班已结算"
              : r.started != null
                ? "正在计时"
                : started
                  ? r.pausedAt != null
                    ? "已暂停"
                    : "时间已定位"
                  : "待上班"}
          </div>
          <strong>
            {r.closed
              ? "今日模拟工资 ¥" + (today / 100).toFixed(2)
              : started
                ? clock(elapsed)
                : "现在 " + stamp(now)}
          </strong>
          <small>计划班次　{slotName(s)}</small>
        </div>
        {r.closed ? (
          <>
            <div>
              <small>上下班时间{r.manual ? " · 已调时" : ""}</small>
              <strong>
                {r.inAt != null
                  ? stamp(r.inAt) + " – " + formatEnd(r, now)
                  : "旧版工时"}
              </strong>
            </div>
            <div>
              <small>实计 {clock(elapsed)}</small>
              <strong>本班 ¥{amount(elapsed)}</strong>
            </div>
            {main(another ? "下一班" : "再排一班")}
          </>
        ) : (
          <>
            <div>
              <label htmlFor="punchStart34">
                {started
                  ? "上班 " + (r.inAt == null ? "旧记录" : stamp(r.inAt))
                  : "上班时间"}
              </label>
              <div className="timeRow34">
                <input
                  type="time"
                  aria-label="上班时间"
                  id="punchStart34"
                  value={start}
                  onChange={(e) =>
                    setTimes({ ...times, start: e.target.value })
                  }
                />
                {started && start ? (
                  <button onClick={() => run("修改上班时间")}>保存</button>
                ) : !started && start ? (
                  <button onClick={() => setTimes(blankTimes)}>现在</button>
                ) : null}
              </div>
              <small>{started ? "结算前可修改" : "不填就按现在打卡"}</small>
            </div>
            {started ? (
              <div>
                <label htmlFor="punchEnd34">下班 / 快进时间</label>
                <div className="timeRow34">
                  <input
                    type="time"
                    aria-label="下班时间"
                    id="punchEnd34"
                    value={end}
                    onChange={(e) =>
                      setTimes({ ...times, end: e.target.value })
                    }
                  />
                  <button onClick={() => run("快进到此时")} disabled={!end}>
                    快进到此时
                  </button>
                </div>
                <small>
                  {end ? (
                    <label>
                      <input
                        type="checkbox"
                        checked={tomorrow}
                        onChange={(e) =>
                          setTimes({ ...times, tomorrow: e.target.checked })
                        }
                      />
                      次日
                    </label>
                  ) : (
                    "当前 " + formatEnd(r, now)
                  )}
                </small>
              </div>
            ) : (
              <div className="punchGuide34">
                <b>模拟时薪 ¥30</b>
                <small>打卡后可快进，也可填写下班时间。</small>
              </div>
            )}
            <div className="take34">
              {started ? (
                <>
                  <b>{error ? "请核对时间" : "预计 ¥" + amount(preview)}</b>
                  {main(pending ? "确认结算" : "下班结算")}
                </>
              ) : (
                main("上班打卡")
              )}
            </div>
          </>
        )}
      </div>
      {!r.closed && started && (
        <div className="clockTools34">
          <div className="row wrap">
            {pending ? (
              <button className="cancel34" onClick={() => run("取消结算")}>
                取消结算
              </button>
            ) : (
              <>
                <button
                  onClick={() =>
                    run(r.started != null ? "暂停计时" : "继续计时")
                  }
                >
                  {r.started != null ? "暂停计时" : "继续计时"}
                </button>
                <button onClick={() => run("快进30分钟")}>快进 30 分钟</button>
                <button onClick={() => run("快进1小时")}>快进 1 小时</button>
                <button onClick={() => run("朗读工时")}>朗读工时</button>
              </>
            )}
          </div>
          <span aria-live="polite" className={error ? "bad34" : ""}>
            {error ||
              (start || end
                ? "按填写时间结算 · " + clock(preview)
                : "暂停不计薪 · 快进后停在指定时间 · 下班即结算")}
          </span>
        </div>
      )}
    </section>
  );
}
