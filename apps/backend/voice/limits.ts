// Trade a little old history for room to finish a spoken sentence. The
// provider's output limit also covers reasoning, not just audible speech.
export const limits = { maxSeconds: 60, maxResponses: 8, maxOutputTokens: 640 }
export const historyTokens = 11000

// Application estimates in microdollars. Keep the per-call reservation
// stable, including headroom for instructions, tools and transcription.
const instructionsAndTools = 4000
const transcriptionMargin = 3600
export const callHold =
  limits.maxResponses *
  ((historyTokens + instructionsAndTools) * 10 +
    limits.maxOutputTokens * 20 +
    transcriptionMargin)
