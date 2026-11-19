import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { WeixinCard } from "./WeixinSettings";
import type { WeixinStatus } from "../services/analysis/WeixinService";
const base: WeixinStatus = { connected: false, enabled: false, results: false, commands: false, conversationReady: false, error: "", failedMessages: 0 };
function render(status: WeixinStatus) {
  return renderToStaticMarkup(<WeixinCard status={status} language="zh-CN" busy={false} onConfigure={() => {}} onConnect={() => {}} onDisconnect={() => {}} onTest={() => {}} />);
}
describe("WeChat channel settings", () => {
  it("offers QR login separately from research extensions", () => {
    const html = render(base);
    expect(html).toContain("扫码连接微信"); expect(html).toContain("个人微信"); expect(html).not.toContain('type="checkbox"');
  });
  it("keeps external report sharing and remote commands opt-in and explains paid confirmation", () => {
    const html = render({ ...base, connected: true, enabled: true });
    expect(html.match(/checked=""/g)).toHaveLength(1);
    expect(html).toContain("再次确认"); expect(html).toContain("模型额度"); expect(html).toContain("不会回传");
    expect(html).toContain("已绑定 · 等待微信消息"); expect(html).toContain("发送“帮助”"); expect(html).toContain("无需重新扫码"); expect(html).toContain('disabled=""');
  });
  it("reports ambiguous delivery without claiming success or replaying it", () => {
    const html = render({ ...base, connected: true, enabled: true, conversationReady: true, failedMessages: 1 });
    expect(html).toContain("结果未知"); expect(html).toContain("未自动重发"); expect(html).toContain("可以发送"); expect(html).not.toContain("等待微信消息");
  });
});
