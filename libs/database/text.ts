import { z } from 'zod'

// PostgreSQL text and JSONB reject NUL and unpaired surrogates. Unicode mode
// treats a valid surrogate pair as one code point, so emoji remain intact.
export const storedText = z
  .string()
  .trim()
  .min(1)
  .refine((value) => !/[\0\ud800-\udfff]/u.test(value))
