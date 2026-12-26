# Data model — the Python ↔ TypeScript contract

`tr_board.py --emit-model --fi <csv>` prints a **language-neutral, deterministic**
JSON model computed from the CSV alone (no live prices, no localisation). This is
the single contract both the Python core and the future TypeScript core must
produce **identically** — enforced by the golden fixtures in `fixtures/`.

## Number semantics (pinned)
All monetary and quantity values are emitted as **decimal strings**, rounded with
**ROUND_HALF_UP**:

| kind | decimals | example |
|---|---|---|
| money (totals, costs, gains, interest) | 2 | `"105.73"` |
| price / average cost | 4 | `"204.2000"` |
| shares / quantity | 10 | `"0.0826910000"` |

Strings (not floats) avoid cross-language float drift. In TypeScript use
`decimal.js` (or integer minor units) with the same rounding.

## Shape
```jsonc
{
  "schema": 1,
  "instruments":  [ { "isin", "name" } ],                 // sorted by isin
  "etf_journal":  [ {
      "date": "YYYY-MM-DD",
      "kind": "buy" | "saveback" | "sell",
      "isin", "name",
      "price", "shares", "total", "fee",                  // decimal strings
      "comment": "card_saveback" | "card_roundup" | "sell" | null
  } ],
  "stock_trades": [ { "date","dir":"BUY|SELL","isin","name","qty","price","amount","fee" } ],
  "stock_positions": [ {
      "isin","name","shares_held","avg_cost","remaining_cost","realised_gain"
  } ],                                                    // weighted-average cost
  "monthly_value": [ {
      "year","month",                                     // ints
      "buys","saveback","cost_of_month","cumulative_cost",
      "portfolio_value"                                   // mark-to-market at transaction prices
  } ],
  "tax": [ { "year", "interest","realised_gain","contributions" } ]
}
```

## Notes
- **Round-up** (card spare change) is the holder's own money, so it is a
  `kind: "buy"` entry flagged with `comment: "card_roundup"`, and it counts in
  `buys` / `contributions`. Real exports carry **no dedicated type** for it: it is
  a plain "Savings plan execution" buy, so both cores infer it. When the export has
  card payments, the plan executions of one ISIN that match no benefit credit are
  round-ups if their amount is not a whole number of euros and appears fewer than
  3 times, provided there are at least 2 distinct such amounts. A whole-euro amount
  counts only within 10 days after another round-up and up to the largest one.
  A credit whose type contains `SPARE` or `ROUND` is still honoured.
  Limit: a one-off, irregular change to a plan can be taken for a round-up.
- `monthly_value.portfolio_value` uses **transaction-date prices** (deterministic
  from the CSV). The workbook/UI may override the *last* point with a live price;
  that's a renderer concern, not part of this contract.
- Aggregations currently done by Excel formulas (per-ETF, per-year tables) will be
  added to the model when the TS core needs them, and covered by the same fixtures.
