# FrankSol (`stake_v2`) — audit findings

Target: **Solana Audit Arena** → `FrankSol/programs/stake_v2`
Reviewer notes: numeric PoCs in this folder (`poc_*.mjs`, run with `node`) mirror the on-chain
`u128` arithmetic exactly and demonstrate each critical. They are root-cause proofs; a full
on-chain LiteSVM test (their `tests/` style) is the recommended packaging for final submission.

> ⚠️ Honesty note: this is a *practice* arena of AI-generated programs. These are very likely the
> intended bugs; on a deduplicated leaderboard, anything already submitted scores 0. Value here is
> skill + portfolio, not a payout.

---

## [Critical] `sol_to_franksol` divides before multiplying → staking DoS & mispricing

**Location:** `programs/stake_v2/src/utils.rs:13-29` (buggy op at lines 20-24)

**Summary:** The SOL→frankSOL conversion computes `(sol_in / total_sol) * supply` using integer
division *first*. Its sibling `franksol_to_sol` (utils.rs:38-42) correctly does `(x * total_sol) / supply`.
The operand order is swapped.

**Description:** Once the pool holds value (`total_sol > 0`, `supply > 0`), for any `sol_in < total_sol`
the term `sol_in / total_sol` truncates to `0`, so `out = 0`, which hits the `if out == 0 { return Err(InvalidAmount) }`
guard and reverts. For `sol_in >= total_sol`, the result is `floor(sol_in / total_sol) * supply`, discarding
the fractional remainder.

**Impact:**
- **DoS:** any staker depositing less than the current `total_sol` is denied (tx reverts). After the
  first deposit, normal staking is effectively bricked.
- **Mispricing / loss of funds:** larger deposits mint too little frankSOL (e.g. deposit 150 → minted as 100),
  silently donating the remainder to the pool.

**Proof of Concept:** `node poc_sol_to_franksol.mjs`
```
stake   50 SOL  ->  buggy: ERR InvalidAmount (REVERT)   correct: 50 frankSOL    <-- DoS
stake  150 SOL  ->  buggy: 100 frankSOL                 correct: 150 frankSOL   <-- under-mints by 50
```

**Recommended fix:** mirror `franksol_to_sol` — multiply before dividing:
```rust
let out = (sol_in as u128)
    .checked_mul(supply as u128).ok_or(StakeError::MathOverflow)?
    .checked_div(total_sol as u128).ok_or(StakeError::MathOverflow)?;
```

---

## [Critical] `withdraw_from_yield` applies yield PnL with an inverted sign → insolvency

**Location:** `programs/stake_v2/src/instructions/withdraw_from_yield.rs:76-82`

**Summary:** When realizing yield, a gain is *subtracted* from `total_sol` and a loss is *added*. The
signs are reversed.

**Description:** `total_sol` is the pool NAV and **includes** `deployed_sol` (confirmed: both
`deploy_to_yield.rs:48` and `unstake.rs:88` compute `liquid = total_sol - deployed_sol`). After a yield
withdrawal, only the PnL should change NAV: `gain => total_sol += gain`, `loss => total_sol -= loss`.
The code does the opposite:
```rust
if pnl_i128 >= 0 { total_sol -= gain; }   // should be +=
else             { total_sol += loss; }   // should be -=
```

**Impact:**
- **On a loss → insolvency:** `total_sol` is inflated above the real vault balance, so frankSOL redeems
  for more SOL than exists. Early unstakers drain the vault; later ones get nothing.
- **On a gain:** earned yield is erased from holders (value stranded, uncounted).

**Proof of Concept:** `node poc_pnl_inversion.mjs`
```
LOSS 20 SOL:  buggy -> total_sol=120, vault=80  => INSOLVENT (claims 120, has 80, deficit 40)
              correct -> total_sol=80,  vault=80  => solvent
GAIN 20 SOL:  buggy -> total_sol=80,  vault=120 => 40 SOL stranded
```

**Recommended fix:** swap the branches (`+= gain`, `-= loss`).

---

## [Medium] Wrong fee-recipient constraint in `unstake`

**Location:** `programs/stake_v2/src/instructions/unstake.rs:33`

`fee_recipient_2` is constrained to `pool.fee_recipients[1].pubkey` (should be `[2]`). Recipient #2's fee
is paid to recipient #1's address, or `unstake` reverts when the two differ. Fix the index to `[2]`.

## [Low] Slippage check uses gross, not net, output

**Location:** `programs/stake_v2/src/instructions/unstake.rs:85-86`

`require!(sol_out >= min_sol_out)` checks the pre-fee amount, but the user receives
`user_sol_out = sol_out - total_fee`. A user can receive less than their stated minimum. Check
`user_sol_out` instead.

## [Low] `saturating_sub` masks accounting underflow

**Location:** `programs/stake_v2/src/instructions/unstake.rs:136`

`user_position.franksol_balance` uses `saturating_sub`, silently flooring to 0 instead of erroring on
inconsistency. Use a checked subtraction.
