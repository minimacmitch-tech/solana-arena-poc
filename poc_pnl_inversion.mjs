// PoC #2 — withdraw_from_yield applies yield PnL with an inverted sign (Critical)
// Target: FrankSol/programs/stake_v2/src/instructions/withdraw_from_yield.rs:76-82
//
// Verified invariant: total_sol INCLUDES deployed_sol.
//   - deploy_to_yield.rs:48  -> liquid = total_sol - deployed_sol
//   - unstake.rs:88          -> liquid = total_sol - deployed_sol
// So total_sol is the pool NAV (what frankSOL is redeemable against).
//
// Correct accounting:  gain => total_sol += gain ;  loss => total_sol -= loss
// Buggy code (lines 76-82):  gain => total_sol -= gain ;  loss => total_sol += loss

const SOL = 1_000_000_000n;

// Returns pool state after: deploy `deployed` to yield, strategy returns `ret`, then withdraw_from_yield.
function simulate({ deployedSol, returnedSol, buggy }) {
  // Initial: users staked 100 SOL -> 100 frankSOL minted. Vault holds the 100 SOL.
  let total_sol = 100n * SOL; // NAV backing frankSOL
  let deployed_sol = 0n;
  let vault = 100n * SOL; // real lamports in the vault PDA
  const supply = 100n * SOL; // frankSOL outstanding

  // --- deploy_to_yield(deployedSol) ---
  deployed_sol += deployedSol;
  vault -= deployedSol; // SOL physically leaves the vault into the yield strategy

  // --- yield strategy returns `returnedSol` for that principal ---
  const vault_before = vault;
  vault += returnedSol; // yield_generator::withdraw CPI deposits lamports back into vault
  const total_return = vault - vault_before; // = returnedSol
  const pnl = total_return - deployedSol; // >0 gain, <0 loss

  // --- withdraw_from_yield accounting (the audited code) ---
  deployed_sol -= deployedSol; // principal no longer deployed (correct)
  if (pnl >= 0n) {
    const gain = pnl;
    total_sol = buggy ? total_sol - gain : total_sol + gain;
  } else {
    const loss = -pnl;
    total_sol = buggy ? total_sol + loss : total_sol - loss;
  }

  // If every holder redeemed: franksol_to_sol(supply, total_sol, supply) = total_sol.
  const claimable = total_sol;
  return { total_sol, vault, claimable, solvent: vault >= claimable };
}

function show(label, s) {
  const d = Number(s.vault - s.claimable) / 1e9;
  const verdict = s.solvent
    ? (d > 0 ? `OK (but ${d} SOL of value is stranded/uncounted)` : "OK (exactly solvent)")
    : `*** INSOLVENT: claims ${Number(s.claimable) / 1e9} SOL, vault only has ${Number(s.vault) / 1e9} SOL (deficit ${-d}) ***`;
  console.log(`  ${label.padEnd(16)} total_sol=${(Number(s.total_sol) / 1e9).toString().padStart(4)} SOL  vault=${(Number(s.vault) / 1e9).toString().padStart(4)} SOL  ->  ${verdict}`);
}

console.log("Scenario A — yield strategy LOSES 20 SOL (deploy 100, only 80 comes back):\n");
show("buggy code:", simulate({ deployedSol: 100n * SOL, returnedSol: 80n * SOL, buggy: true }));
show("correct code:", simulate({ deployedSol: 100n * SOL, returnedSol: 80n * SOL, buggy: false }));

console.log("\nScenario B — yield strategy GAINS 20 SOL (deploy 100, 120 comes back):\n");
show("buggy code:", simulate({ deployedSol: 100n * SOL, returnedSol: 120n * SOL, buggy: true }));
show("correct code:", simulate({ deployedSol: 100n * SOL, returnedSol: 120n * SOL, buggy: false }));

console.log("\nImpact: on a LOSS the buggy code inflates NAV above the real vault balance, so frankSOL");
console.log("        redeems for more SOL than exists -> first unstakers drain the vault, the rest get");
console.log("        nothing (insolvency). On a GAIN, earned yield is erased from holders. CRITICAL.");
