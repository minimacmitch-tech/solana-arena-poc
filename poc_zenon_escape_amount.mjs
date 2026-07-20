// PoC #4 — Zenon: escape_amount validated against the wrong (unset) field (High)
// Target: Zenon/programs/zenon/src/instructions/market.rs:23-30  (save_market)
//
//   market.initial_mint = market_data.initial_mint;          // line 23
//   if market.escape_amount > market.initial_mint { Err }    // line 24  <-- reads market.escape_amount...
//   ...                                                       //          ...which is still 0 on init_market
//   market.escape_amount = market_data.escape_amount;        // line 30  <-- only set AFTER the check
//
// Contrast line 13, which correctly validates the *_data field:
//   if market_data.tokens_fee_amount >= market_data.escape_amount { Err }   // line 13 (correct)

// Faithful model of save_market's escape_amount guard on init_market (fresh account => field == 0).
function saveMarket_buggy(marketField_escape_amount /* =0 on init */, market_data) {
  // line 23
  const initial_mint = market_data.initial_mint;
  // line 24 — BUG: reads the account field, not market_data
  if (marketField_escape_amount > initial_mint) return { err: "EscapeAmountTooHigh" };
  if (initial_mint === 0n) return { err: "EscapeAmountZero" };
  // line 30 — value finally written (unvalidated)
  return { ok: { initial_mint, escape_amount: market_data.escape_amount } };
}

function saveMarket_correct(_unused, market_data) {
  const initial_mint = market_data.initial_mint;
  if (market_data.escape_amount > initial_mint) return { err: "EscapeAmountTooHigh" }; // reads *_data
  if (initial_mint === 0n) return { err: "EscapeAmountZero" };
  return { ok: { initial_mint, escape_amount: market_data.escape_amount } };
}

const params = { initial_mint: 1_000_000n, escape_amount: 1_000_001n }; // escape > supply: must be rejected

const buggy = saveMarket_buggy(0n /* fresh account */, params);
const correct = saveMarket_correct(0n, params);

console.log("Creating a market with initial_mint = 1,000,000 and escape_amount = 1,000,001 (escape > supply):\n");
console.log(`  buggy save_market (init):   ${buggy.ok ? "ACCEPTED ✗  (escape_amount=" + buggy.ok.escape_amount + ")" : "rejected: " + buggy.err}`);
console.log(`  correct save_market:        ${correct.ok ? "accepted" : "REJECTED ✓ (" + correct.err + ")"}`);
console.log("");

if (buggy.ok) {
  // Curve completion requires sold_amount >= escape_amount, but sold_amount can never exceed initial_mint.
  const maxSold = buggy.ok.initial_mint;
  const canComplete = maxSold >= buggy.ok.escape_amount;
  console.log(`Consequence: curve completes only when sold_amount >= escape_amount (${buggy.ok.escape_amount}),`);
  console.log(`but sold_amount can never exceed initial_mint (${maxSold}).`);
  console.log(`  => completed can ever become true?  ${canComplete}`);
  console.log("");
  console.log("Since process_completed_curve and withdraw_tokens_fee both require completed == true,");
  console.log("every lamport accumulated in the curve is PERMANENTLY LOCKED. HIGH.");
  console.log("Fix: line 24 must read market_data.escape_amount (and ideally run before assignment).");
}
