import { describe, expect, it } from "vitest";
import { createTechnicalConditionSignature, TECHNICAL_CONDITION_SIGNATURE_VERSION } from "./TechnicalConditionSignature";

const input = {
  stockCardId: "card", market: "SH" as const, symbol: "600000", interval: "5m" as const,
  condition: { kind: "volume_expansion" as const, minimumVolumeRatio: 1.5 },
  technicalRulesVersion: "technical-rules-v1", alertEvaluatorContractVersion: "technical-alert-contract-v1"
};

describe("technical condition signature", () => {
  it("is stable and explicitly versioned", () => {
    const first = createTechnicalConditionSignature(input);
    const second = createTechnicalConditionSignature({ ...input });
    expect(first).toEqual(second);
    expect(first.signatureVersion).toBe(TECHNICAL_CONDITION_SIGNATURE_VERSION);
  });

  it("changes with locked rule versions", () => {
    expect(createTechnicalConditionSignature(input).conditionSignature).not.toBe(
      createTechnicalConditionSignature({ ...input, technicalRulesVersion: "technical-rules-v2" }).conditionSignature
    );
  });
});
