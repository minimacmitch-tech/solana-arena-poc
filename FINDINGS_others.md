# Solana Audit Arena — findings across MissionX, Zenon, stake-flow

Found via 3 parallel audit passes, then **personally verified against source** where marked ✅.
Numeric/logic PoCs run with `node` (see `poc_*.mjs`). On-chain LiteSVM/Anchor packaging is the
remaining step for formal submission.

> Practice-arena caveat (unchanged): these are likely the intended bugs and may be duplicates on the
> leaderboard. Value = skill + portfolio, not a payout.

---

## stake-flow

### [Critical ✅ verified] `unstake_locked` ignores `reward_debt` → reward double-claim → vault drain
`programs/stake-flow/src/lib.rs:378-392` (vs `claim_rewards` at `:470-472`, `:502`)

`claim_rewards` correctly pays `pending = total_rewards - reward_debt` and then sets
`reward_debt = total_rewards`. `unstake_locked` recomputes rewards over the **full** stake window and
pays `amount + rewards` **without subtracting `reward_debt`**. So a user can `claim_rewards` (collecting
the window and bumping `reward_debt`), then `unstake_locked` and be **paid the same reward window again**.
Rewards are transferred from `stake_vault`, which holds all stakers' principal → the extra payout is
stolen from other users.
**PoC:** `node poc_stakeflow_double_claim.mjs` → attacker nets 120 tokens on a 110-token position (reward paid 2×).
**Fix:** `rewards = total_accrued - user_stake.reward_debt` in `unstake_locked`.

### [High — analysis] Rewards funded from the principal pool, not a reward budget
`lib.rs:390-417, 470-499`. Locked rewards are paid out of `stake_vault` (which only receives staked
principal); no instruction funds a reward budget into it. Any non-zero `locked_reward_rate_bps` makes the
protocol structurally under-collateralized — late unstakers hit `InsufficientVaultBalance` on their own
principal. (Mechanism clear from code; rated "analysis" pending an end-to-end on-chain demo.)

---

## Zenon

### [High ✅ verified] `escape_amount` validated against the wrong (unset) field → funds locked
`programs/zenon/src/instructions/market.rs:24` (assignment at `:30`)

`save_market` checks `if market.escape_amount > market.initial_mint` — but `market.escape_amount` is
still `0` on `init_market` (the new value isn't written until line 30). Note line 13 directly above
correctly validates `market_data.escape_amount`, making this a clear copy/order slip. The guard is dead,
so a market can be created with `escape_amount > initial_mint`. Curve completion needs
`sold_amount >= escape_amount`, but `sold_amount` can never exceed `initial_mint` → `completed` never
flips → `process_completed_curve` and `withdraw_tokens_fee` are unreachable → **all curve SOL is locked.**
**PoC:** `node poc_zenon_escape_amount.mjs` → `escape_amount = initial_mint + 1` is accepted; completion impossible.
**Fix:** read `market_data.escape_amount`, and run the check before assignment.

### [Medium ✅ verified] `initialize_market` has no authority check — anyone can create markets
`market.rs:73-86` (struct: only `payer: Signer`, no key pin) + `market.rs:7` (`authority = market_data.authority`).
Spec says market creation is admin-only; the code enforces nothing. Any user can squat a market `version`
(the PDA is `init`, so it can't be recreated → DoS of the intended deploy) or stand up
attacker-controlled markets with arbitrary fee treasuries/authority. Chains with the escape_amount bug.

### [Medium — analysis, not personally line-verified] `withdraw_tokens_fee` moves an arbitrary `tokens_amount`
`instructions/withdraw_tokens_fee.rs:12,46-49` — reported amount isn't capped to `market.tokens_fee_amount`
and isn't ordered after `process_completed_curve`; the market authority could route the whole token
reserve to the fee treasury. Authority-gated → Medium. (Flagged by the audit pass; confirm at line level before submitting.)

---

## MissionX

### [Critical ✅ verified] `init` owner is unconstrained — first caller seizes the protocol
`src/instructions/init.rs:18-20` (literal `// TODO: ensure that owner is our wallet`) + `:65` (`config.owner = *owner.key`).
`owner` is an unconstrained `Signer` and becomes `config.owner`; `require!(config.initialized == false)`
makes it a one-shot land-grab. The owner controls `set_global_config` (e.g. `fail_grace_period = 0`,
`fee_recipient`) and `withdraw_from_missionx` (sweeps a mission's tokens + lamports above rent), so an
attacker who wins the `init` race can drain Open/Failed missions. (Caveat: requires init not already done.)
**PoC:** on-chain (access-control, not arithmetic) — a 2-tx LiteSVM test: attacker `init`s, then drains.
**Fix:** pin `owner` with `#[account(address = EXPECTED_ADMIN)]` (resolve the TODO).

### [High — analysis, not personally line-verified] `reserve1` underflow on `buy` near migration
`src/instructions/buy.rs:105` (`reserve1 -= effective_buy_amount`). With `[profile.release] overflow-checks`
absent in `Cargo.toml`, an oversized `buy_amount` that skips the migration clamp underflows `reserve1`,
over-delivering tokens from the vault and corrupting the curve. Matches the arena's example hint
("reserve underflow on buy near migration"). (Flagged by the audit pass; verify line + Cargo profile before submitting.)

---

## Summary
| Program | Headline bug | Severity | Status |
|---|---|---|---|
| FrankSol | `sol_to_franksol` div-before-mul | Critical | ✅ verified + PoC |
| FrankSol | yield PnL sign inversion | Critical | ✅ verified + PoC |
| stake-flow | `unstake_locked` reward double-claim | Critical | ✅ verified + PoC |
| Zenon | `escape_amount` dead check → fund lock | High | ✅ verified + PoC |
| Zenon | permissionless market creation | Medium | ✅ verified |
| MissionX | unconstrained `init` owner | Critical | ✅ verified |
| MissionX | `buy` reserve underflow | High | ⚠ candidate |
