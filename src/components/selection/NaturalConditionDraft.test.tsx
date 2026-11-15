import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DraftMapping } from "./NaturalConditionDraft";
import type { ConditionDraft } from "../../types/selection";

describe("natural condition mapping disclosure",()=>{
  it("keeps unsupported and ambiguous original clauses beside exact units and model version",()=>{
    const draft:ConditionDraft={version:"nl-conditions-1",draftId:"test",requestText:"成交额至少1亿元，利润增长，低估",model:"fixture",createdAtMs:1,parsed:{conditions:[{field:"amount",min:100000000,max:null,unit:"cny",definition:"单位换算为100000000元"}],boards:["main"],scopeExplanation:"默认沪深主板",segments:[{text:"成交额至少1亿元",state:"supported",supports:[0],explanation:"数值下限"},{text:"利润增长",state:"unsupported",supports:[],explanation:"缺财务字段"},{text:"低估",state:"clarification",supports:[],explanation:"请明确阈值"}]}};
    const html=renderToStaticMarkup(<DraftMapping draft={draft} zh />);
    expect(html).toContain("利润增长");expect(html).toContain("不支持，未应用");expect(html).toContain("需要澄清，未应用");expect(html).toContain("100000000元");expect(html).toContain("nl-conditions-1");
  });
});
