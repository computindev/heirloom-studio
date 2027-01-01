import { expect, test } from "vitest";
import { voiceRanges } from "../src/voice-note";

test("the default and the family's own cues cover every frame once", () => {
  expect(voiceRanges(272, 3)).toEqual([
    { inFrame: 0, outFrame: 90 },
    { inFrame: 90, outFrame: 181 },
    { inFrame: 181, outFrame: 272 },
  ]);
  expect(voiceRanges(272, 3, [70, 201])).toEqual([
    { inFrame: 0, outFrame: 70 },
    { inFrame: 70, outFrame: 201 },
    { inFrame: 201, outFrame: 272 },
  ]);
  expect(voiceRanges(300, 5, [60, 120, 180, 240])).toHaveLength(5);
});

test("rejects incomplete, non-integer, reversed or crowded changes", () => {
  for (const cuts of [
    [],
    [70],
    [70, 201, 210],
    [59, 201],
    [70, 129],
    [70, 213],
    [201, 70],
    [70, 70],
    [70.5, 201],
    [70, NaN],
  ])
    expect(() => voiceRanges(272, 3, cuts), JSON.stringify(cuts)).toThrow();
});
