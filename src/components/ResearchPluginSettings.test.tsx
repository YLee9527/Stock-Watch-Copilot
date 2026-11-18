import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ResearchPluginCard } from "./ResearchPluginSettings";
import type { ResearchPlugin } from "../services/analysis/ResearchPluginService";

const base: ResearchPlugin = { id: "web", installedVersion: null, enabled: false, compatible: true, packages: ["dsh-tool-web"] };
function render(plugin: ResearchPlugin, ready = true, disabled = false) {
  return renderToStaticMarkup(<ResearchPluginCard plugin={plugin} language="zh-CN" ready={ready} disabled={disabled} onAction={() => {}} />);
}
describe("research plugin controls", () => {
  it("starts uninstalled and offers installation rather than an enabled state", () => {
    const html = render(base);
    expect(html).toContain("未安装"); expect(html).toContain("安装并启用"); expect(html).not.toContain("卸载</button>");
  });
  it("requires a ready runtime for installation and does not claim readiness without it", () => {
    expect(render(base, false)).toContain('disabled=""');
    expect(render({ ...base, installedVersion: "0.2.2-rc.3", enabled: true }, false)).toContain("运行时未就绪");
  });
  it("offers reinstall for incompatible modules and uninstall remains available", () => {
    const html = render({ ...base, installedVersion: "0.2.2-rc.2", compatible: false });
    expect(html).toContain("安装兼容版本"); expect(html).toContain("卸载"); expect(html).not.toContain("启用</button>");
  });
  it("disables mutating actions while the runtime is busy", () => {
    const html = render({ ...base, installedVersion: "0.2.2-rc.3", enabled: true }, true, true);
    expect(html.match(/disabled=""/g)).toHaveLength(2);
  });
});
