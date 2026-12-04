import { describe, expect, it } from "vitest";
import {
  libIconAccentClass,
  parseLibIconAccent,
} from "./libIconAccent";

describe("libIconAccent", () => {
  it("parses known tokens and rejects junk", () => {
    expect(parseLibIconAccent("amber")).toBe("amber");
    expect(parseLibIconAccent(" Violet ")).toBe("violet");
    expect(parseLibIconAccent("😀")).toBeNull();
    expect(parseLibIconAccent(null)).toBeNull();
  });

  it("builds accent class names", () => {
    expect(libIconAccentClass("coral")).toBe("caster-lib-kind--accent-coral");
    expect(libIconAccentClass(null)).toBeUndefined();
  });
});
