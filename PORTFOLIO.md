# Smart-Contract Security — Work Portfolio

A record of hands-on security-research work: verified vulnerability findings with runnable
proofs-of-concept, plus deep manual reviews of two production, audited protocols. Built to serve as a
track record for entering **audit contests** (Code4rena / Sherlock / Cantina / CodeHawks) — the real
on-ramp to paid smart-contract security work.

---

## 1. Verified vulnerability findings (with runnable PoCs)

Found by manual source review of open-source **Solana / Anchor** programs. Each critical is backed by a
faithful, runnable PoC (`node poc_*.mjs`) that mirrors the on-chain arithmetic.

| # | Program | Vulnerability | Severity | Proof |
|---|---------|---------------|----------|-------|
| 1 | FrankSol `stake_v2` | `sol_to_franksol` divides before multiplying → staking DoS + mispricing | Critical | `poc_sol_to_franksol.mjs` |
| 2 | FrankSol `stake_v2` | `withdraw_from_yield` applies yield PnL with inverted sign → insolvency | Critical | `poc_pnl_inversion.mjs` |
| 3 | stake-flow | `unstake_locked` ignores `reward_debt` → reward double-claim → vault drain | Critical | `poc_stakeflow_double_claim.mjs` |
| 4 | Zenon | `escape_amount` validated against wrong (unset) field → curve funds locked | High | `poc_zenon_escape_amount.mjs` |
| 5 | Zenon | `initialize_market` has no authority check → anyone creates markets | Medium | verified in source |
| 6 | MissionX | Unconstrained `init` owner (literal `// TODO`) → protocol takeover | Critical | verified in source |

Detailed write-ups (root cause, impact, fix) in **`FINDINGS.md`** and **`FINDINGS_others.md`**.

**Vulnerability classes demonstrated:** precision/ordering errors (div-before-mul), sign inversions,
missing `reward_debt` accounting, stale-read validation bugs, and missing signer/authority checks —
the core Solana/Anchor bug taxonomy.

---

## 2. Methodology on production code (audited protocols → clean)

Real audit work is mostly *disproving* attack hypotheses. Two production protocols were reviewed in
depth with **no exploitable findings** — which is the expected, and demonstrable, outcome for
well-audited code:

- **Morpho Midnight** (Solidity, fixed-rate lending; $400k Cantina competition, formally verified).
  Built a **stateful invariant fuzzer** in Foundry (`SolvencyInvariant.t.sol`) — two solvency
  invariants + a reentrancy attacker, exercised across **128,000 randomized operation sequences**
  (takes, liquidations, bad-debt realization, fee claims, callback reentrancy). Invariants held.
  Harness + writeup: **`../midnight-audit-harness/`**.
- **MarginFi v2** (Rust/Anchor lending; live protocol, $500k bug bounty). Reviewed the cross-protocol
  integration surface (Kamino / Drift / JupLend / Solend): config modules, the JupLend oracle
  exchange-rate valuation (all three oracle paths — price *and* confidence scaled consistently), and
  the integration withdraw paths (expected-vs-actual CPI reconciliation with tolerance checks).
  Conclusion: solid.

---

## 3. Tooling stood up

- **Foundry** (forge/anvil) — EVM build + invariant fuzzing, incl. bleeding-edge `evm_version = osaka`.
- **Solana SBF toolchain** (Rust + Agave `cargo build-sbf`) — compiled a real Anchor program to BPF.
- **Node/BigInt PoCs** — faithful `u128` arithmetic reproductions for root-cause proofs.

---

## 4. Honest scope note

- Findings 1-6 are from the **Solana Audit Arena**, a *practice* arena of intentionally-vulnerable
  AI-generated programs. They demonstrate real skill but are **not** paid/novel disclosures.
- Morpho and MarginFi are **real, audited** protocols; the clean results reflect genuine review, not
  lack of effort.

## 5. Next steps to convert this into paid work

1. **Enter a live audit contest** (Code4rena, Sherlock, Cantina) or a **CodeHawks First Flight** to
   start a public, verifiable track record.
2. **Publish these write-ups** (a personal repo / blog) as evidence of method.
3. **Specialize** — the Solana/Anchor + Rust niche has a smaller reviewer pool and pays a premium.
