// PoC #1 — sol_to_franksol divides before multiplying (Critical)
// Target: FrankSol/programs/stake_v2/src/utils.rs:13-29  (commit on Solana-Audit-Arena `main`)
//
// Buggy formula:   out = (sol_in / total_sol) * supply      <- integer DIVISION first
// Correct formula: out = (sol_in * supply) / total_sol      <- as used by franksol_to_sol (utils.rs:38-42)
//
// JS BigInt is used to mirror Rust's u128 integer arithmetic exactly.

const SOL = 1_000_000_000n; // lamports per SOL

// Faithful re-implementation of the on-chain function (utils.rs:13-29).
function buggy_sol_to_franksol(sol_in, total_sol, supply) {
  if (sol_in === 0n) return { err: "InvalidAmount" };
  if (supply === 0n || total_sol === 0n) return { ok: sol_in }; // first deposit: 1:1
  const out = (sol_in / total_sol) * supply; // <-- THE BUG: u128 div before mul
  if (out === 0n) return { err: "InvalidAmount  => tx REVERTS (staking DoS)" };
  return { ok: out };
}

// What it should be (mirrors the correct franksol_to_sol ordering).
function correct_sol_to_franksol(sol_in, total_sol, supply) {
  if (sol_in === 0n) return { err: "InvalidAmount" };
  if (supply === 0n || total_sol === 0n) return { ok: sol_in };
  const out = (sol_in * supply) / total_sol; // mul first, then div
  if (out === 0n) return { err: "InvalidAmount" };
  return { ok: out };
}

const fmt = (r) => (r.ok !== undefined ? `${(Number(r.ok) / 1e9).toString()} frankSOL` : `ERR: ${r.err}`);

console.log("Pool state: a first staker has deposited 100 SOL (1:1), so total_sol = supply = 100 SOL.\n");
console.log("A second staker now tries to stake:\n");

// total_sol and supply after the first 100 SOL deposit.
const total_sol = 100n * SOL;
const supply = 100n * SOL;

let dosCount = 0;
for (const dep of [50n * SOL, 99n * SOL, 1n * SOL, 100n * SOL, 150n * SOL, 250n * SOL]) {
  const b = buggy_sol_to_franksol(dep, total_sol, supply);
  const c = correct_sol_to_franksol(dep, total_sol, supply);
  if (b.err) dosCount++;
  const flag = b.err ? "  <-- DoS"
    : (b.ok !== c.ok ? `  <-- under-mints by ${(Number(c.ok - b.ok) / 1e9)} frankSOL` : "");
  console.log(
    `  stake ${(Number(dep) / 1e9).toString().padStart(4)} SOL  ->  buggy: ${fmt(b).padEnd(34)} correct: ${fmt(c)}${flag}`
  );
}

console.log(`\nResult: ${dosCount} of the realistic deposits REVERT outright (anyone staking < total_sol`);
console.log("        is fully denied), and the rest silently lose the fractional remainder.");
console.log("Impact: once the pool has any balance, normal staking is bricked / mispriced. CRITICAL.");
