# Usage

One row per agent session. In Gemini CLI, type `/stats` before you quit and copy the input and output tokens. Copilot shows credits instead of tokens: write those in the credits column. The free tier charges nothing, so record what the session **would cost at the provider's published list price**, and note once below the table which price list you used. Leave the cost empty for rows that only show credits.

| Date | Tool | Input tokens | Output tokens | Credits (if no tokens) | List-price cost |
|---|---|---|---|---|---|
| 2026-12-10 | Copilot SDK session telemetry | 5,336,707 | 51,767 | — | — |
| 2026-12-14 | Copilot (Exercise 3, slice 2) | — | — | 65 AIC (32% of the 200 AIC monthly plan, from the Copilot status line) | — |
| 2026-12-15 | Claude Code (Opus 5.5), remote session: Exercises 3 and 4 completion | not shown in this session | not shown in this session | — | — |

Token totals are aggregated from this session's recorded model usage, not from the IDE `/stats` command; list-price cost is unavailable for these model identifiers.

Prices used: the provider's published list prices on the day of the session. The Copilot plan is billed per AI credit, so no token price applies. The Claude Code session (claude.ai, subscription plan) showed no token counts, so its cells say "not shown"; if the Claude usage page ever lists them, put them in.
<!-- TODO (Reza): add one row per Gemini CLI session (/stats) for the Exercise 1 description experiment. -->
