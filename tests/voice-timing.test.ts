import { expect, test } from "vitest";
import { voiceRanges, readDetail, detailTiming } from "../src/voice-note";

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

test("a chosen detail comes and goes during exactly one photograph", () => {
  const choice = readDetail({ photo: 3, cell: 0 }, 5);
  expect(detailTiming(choice, 845, 5)).toEqual({ start: 380, end: 464 });
  expect(detailTiming({ photo: 2, cell: 8 }, 272, 3, [70, 201])).toEqual({
    start: 103,
    end: 168,
  });
  expect(detailTiming({ photo: 1, cell: 4 }, 1800, 3)).toEqual({
    start: 240,
    end: 360,
  });
  expect(detailTiming({ photo: 3, cell: 1 }, 180, 3)).toEqual({
    start: 135,
    end: 165,
  });
});
test("a detail cannot silently select another region or a different photograph", () => {
  for (const bad of [
    null,
    {},
    [],
    { photo: 0, cell: 2 },
    { photo: 4, cell: 1 },
    { photo: "1", cell: 1 },
    { photo: 2.5, cell: 1 },
    { photo: 1, cell: 9 },
    { photo: 1, cell: -1 },
    { photo: 1, cell: 0.5 },
    { photo: 2, cell: null },
    { photo: 1, cell: 4, path: "no" },
  ]) {
    expect(() => readDetail(bad, 3)).toThrow();
  }
});
