# Fastest Phone Normalizer

[![make.fun](https://make.fun/badge/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984.svg)](https://make.fun/bounty/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984)
[![rank](https://make.fun/badge/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984/aurorabelle788/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984-v1/rank.svg)](https://make.fun/bounty/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984)
[![reward](https://make.fun/badge/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984/aurorabelle788/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984-v1/reward.svg)](https://make.fun/bounty/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984)

Entry for the [Fastest Phone Normalizer](https://make.fun/bounty/u-hazel-marten-61-8892-fastest-phone-normalizer-bf083984)
bounty on make.fun.

## What it does

`main.ts` imports `run.mjs`, which reads the single test file in `/input`,
normalizes each messy international phone number to E.164 (or `INVALID`)
following the bounty's seven-step rule and 46-calling-code table, and writes
one answer per input line to the matching file in `/output`.

The implementation makes a single pass over the input bytes: no per-line
strings, no regular expressions. Digits are collected in a small reused
buffer, calling-code rows (trunk flag plus allowed national lengths, packed
into one integer) are looked up in flat tables indexed by the numeric code,
and answers are written directly into a preallocated output buffer. Keeping
the work in a `.mjs` file that the one-line `main.ts` imports avoids paying
TypeScript type-stripping for the whole program at startup.

## Run

```sh
node main.ts
```

Requires Node 22 or later. Standard library only, no dependencies, no
network. Deterministic: the same input always produces the same output.

## License

MIT — see `LICENSE`.
