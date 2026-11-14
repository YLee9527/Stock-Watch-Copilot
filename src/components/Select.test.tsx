import { Fragment } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Select, selectOptions } from "./Select";

describe("shared select", () => {
  it("preserves mapped options, fragments, labels and numeric values", () => {
    const result=selectOptions(<><Fragment><option value={5}>5 分钟</option></Fragment><option label="日线" value="day">Daily</option></>);
    expect(result.map(o=>[o.value,o.label])).toEqual([["5","5 分钟"],["day","日线"]]);
  });
  it("inherits optgroup disabling without disabling other options", () => {
    const result=selectOptions(<><optgroup label="不可用" disabled><option value="a">A</option></optgroup><option value="b">B</option></>);
    expect(result[0]).toMatchObject({group:"不可用",disabled:true});expect(result[1].disabled).toBe(false);
  });
  it("exposes the selected text and combobox semantics, without a visible native menu", () => {
    const html=renderToStaticMarkup(<Select id="market" aria-label="市场" name="market" value="SZ" onChange={()=>{}}><option value="SH">上海</option><option value="SZ">深圳</option></Select>);
    expect(html).toContain('role="combobox"');expect(html).toContain('aria-expanded="false"');expect(html).toContain('hidden=""');expect(html).toContain('name="market"');expect(html).toContain('<span>深圳</span>');
  });
  it("keeps disabled controls and the underlying form control disabled", () => {
    const html=renderToStaticMarkup(<Select disabled value="deepseek"><option value="deepseek">DeepSeek</option></Select>);
    expect(html.match(/disabled=""/g)).toHaveLength(2);
  });
});
