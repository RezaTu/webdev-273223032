# Usage

One row per agent session. In Gemini CLI, type `/stats` before you quit and copy the input and output tokens. Copilot shows credits instead of tokens: write those in the credits column. The free tier charges nothing, so record what the session **would cost at the provider's published list price**, and note once below the table which price list you used. Leave the cost empty for rows that only show credits.

| Date | Tool | Input tokens | Output tokens | Credits (if no tokens) | List-price cost |
|---|---|---|---|---|---|
| 2026-12-10 | Copilot SDK session telemetry | 5,336,707 | 51,767 | — | — |
| 2026-12-14 | Copilot (Exercise 3, slice 2) | — | — | 65 AIC (32% of the 200 AIC monthly plan, from the Copilot status line) | — |
| 2026-12-15 | Claude Code (Opus 5.5), remote session: Exercises 3 and 4 completion | not shown in this session | not shown in this session | — | — |
| 2026-12-16 | Gemini CLI 0.73 (gemini-3.8-flash, router gemini-3-flash-preview), Exercise 1 description experiment, run 1: original description | 17,947 (+10,175 cached) | 92 (+613 thinking) | — | $0.016 |

Token totals are aggregated from this session's recorded model usage, not from the IDE `/stats` command; list-price cost is unavailable for these model identifiers.

Prices used: the provider's published list prices on the day of the session. The Copilot plan is billed per AI credit, so no token price applies. The Claude Code session (claude.ai, subscription plan) showed no token counts, so its cells say "not shown"; if the Claude usage page ever lists them, put them in.

Gemini CLI rows come from `/stats model`. Input is the uncached prompt tokens, with cache reads in brackets; output is the answer tokens, with thinking tokens in brackets, because thinking is billed as output. Run 1 used several models: gemini-3.8-flash answered (15,067 input, 10,175 cached, 49 output, 379 thinking), gemini-3-flash-preview routed (2,880 input, 43 output, 234 thinking), and gemini-3.5-flash-lite and gemini-3.1-pro-preview failed with no tokens (the free key has no Pro quota). Prices: paid-tier list prices per 1M tokens from ai.google.dev/pricing, read on 2026-12-16: gemini-3.8-flash $0.75 input, $0.075 cached input, $3.75 output; gemini-3-flash-preview $0.50 input, $3.00 output. Run 1: (15,067 × $0.75 + 10,175 × $0.075 + 428 × $3.75) / 1M = $0.0137, plus (2,880 × $0.50 + 277 × $3.00) / 1M = $0.0023, so about $0.016.
<!-- TODO (Reza): add the row for run 2 (vague description) from /stats model. -->
