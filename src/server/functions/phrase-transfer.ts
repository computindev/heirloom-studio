import { createServerFn } from "@tanstack/react-start";
import type { PhraseRequest } from "./phrase-transfer.server";

export const privatePhraseFile = createServerFn({ method: "POST" })
  .validator((input: PhraseRequest) => input)
  .handler(async ({ data }) => {
    const { privateResponse } = await import("./years.server");
    const { transferPhrases } = await import("./phrase-transfer.server");
    return privateResponse((signal) => transferPhrases(data, signal));
  });
