import { describe, expect, it } from "vitest";
import { defaultSchedule, hasScheduleIntent, scheduleDescription } from "./taskSchedules";
describe("research task schedules", () => {
  it("routes scheduling requests away from one-off research", () => {
    for (const text of ["每个交易日下午4点整理沪电股份当天复盘", "每周一下午3点分析", "每天16:30复盘", "定时整理新闻", "Every trading day at 16:00 recap this stock"]) expect(hasScheduleIntent(text)).toBe(true);
    expect(hasScheduleIntent("分析沪电股份的主要增长因素")).toBe(false);
  });
  it("labels calendar rules and timezone without implying a rolling interval", () => {
    expect(scheduleDescription(defaultSchedule)).toBe("每个 A 股交易日 16:00 · 北京时间");
    expect(scheduleDescription({ ...defaultSchedule, kind: "weekly", weekdays: [1, 5], time: "17:30" })).toBe("每周 一、五 17:30 · 北京时间");
    expect(scheduleDescription({ ...defaultSchedule, kind: "once", date: "2026-11-16" }, false)).toBe("2026-11-16 16:00 · Asia/Shanghai");
  });
});
