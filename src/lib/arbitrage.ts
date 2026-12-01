// Pure arbitrage math. Type-only imports keep this file runnable by `node --test`.
import type { Broker, CalculationInput, Leg, Market, Opportunity, OpportunityKind } from "./types";

/**
 * Taker fees per venue, in dollars, for `contracts` contracts at `price` dollars each.
 * Check these against each venue's current fee schedule.
 */
export const FEE_RULES: Record<Broker, { label: string; fee: (contracts: number, price: number) => number }> = {
  // Kalshi: 0.07 × C × P × (1 − P), rounded up to the next cent per order.
  Kalshi: {
    label: "7% × P × (1 − P) per contract, rounded up per order",
    fee: (c, p) => roundUpToCent(0.07 * c * p * (1 - p)),
  },
  // Robinhood: $0.01 commission + $0.01 exchange fee per contract.
  Robinhood: {
    label: "$0.02 per contract",
    fee: (c) => 0.02 * c,
  },
  // Polymarket: no trading fee on most markets, and the relayer pays gas.
  Polymarket: {
    label: "No trading fee on most markets",
    fee: () => 0,
  },
};

export interface Quote {
  broker: Broker;
  outcome: string;
  side: "Yes" | "No";
  /** Cents. */
  price: number;
}

interface Candidate {
  kind: OpportunityKind;
  legs: Quote[];
  /** Dollars each set pays, whatever the result. */
  payoutPerSet: number;
  requiresExhaustiveOptions: boolean;
}

/** Every set of contracts that pays the same whatever the result, profitable or not. */
function candidates(markets: Market[]): Candidate[] {
  const quotes = collectQuotes(markets);
  const outcomes = [...new Set(quotes.map((q) => q.outcome))];
  const isMulti = markets.some((m) => m.type === "multi");
  const found: Candidate[] = [];

  // 1. Yes and No on the same outcome. One side always pays $1.
  for (const outcome of outcomes) {
    const yes = quotes.filter((q) => q.outcome === outcome && q.side === "Yes");
    const no = quotes.filter((q) => q.outcome === outcome && q.side === "No");
    for (const y of yes) {
      for (const n of no) found.push({ kind: "yes-no", legs: [y, n], payoutPerSet: 1, requiresExhaustiveOptions: false });
    }
  }

  // 2 and 3 need at least two outcomes, each with a quote on that side.
  if (isMulti && outcomes.length >= 2) {
    // 2. Yes on every outcome. Exactly one outcome wins, so the set pays $1.
    const allYes = cheapestPerOutcome(quotes, outcomes, "Yes");
    if (allYes) found.push({ kind: "all-yes", legs: allYes, payoutPerSet: 1, requiresExhaustiveOptions: true });

    // 3. No on every outcome. Every outcome but the winner pays, so the set pays $(N − 1).
    const allNo = cheapestPerOutcome(quotes, outcomes, "No");
    if (allNo) {
      found.push({ kind: "all-no", legs: allNo, payoutPerSet: outcomes.length - 1, requiresExhaustiveOptions: true });
    }
  }
  return found;
}

export function findArbitrage({ markets, principal, dte }: CalculationInput): Opportunity[] {
  if (principal <= 0 || dte < 1) return [];
  const results: Opportunity[] = [];
  for (const c of candidates(markets)) {
    push(results, c.kind, c.legs, c.payoutPerSet, principal, dte, c.requiresExhaustiveOptions);
  }
  return results.sort((a, b) => b.profit - a.profit);
}

export interface NearMiss {
  kind: OpportunityKind;
  legs: Quote[];
  /** Dollars for one set, fees included (fees priced at 100 sets). */
  costPerSet: number;
  payoutPerSet: number;
  /** Cents the set costs above its payout. Prices must fall this much in total for a profit. */
  shortfallCents: number;
}

/** The set that comes closest to a profit, for when there is no arbitrage. */
export function closestTrade(markets: Market[]): NearMiss | null {
  let best: NearMiss | null = null;
  for (const c of candidates(markets)) {
    const costPerSet = setCost(c.legs, 100).cost / 100;
    const miss: NearMiss = {
      kind: c.kind,
      legs: c.legs,
      costPerSet: round2(costPerSet),
      payoutPerSet: c.payoutPerSet,
      shortfallCents: Math.max(0, Math.ceil((costPerSet - c.payoutPerSet) * 100 - 1e-9)),
    };
    if (!best || costPerSet / c.payoutPerSet < best.costPerSet / best.payoutPerSet) best = miss;
  }
  return best;
}

/** Cost of buying `contracts` of every leg, in dollars. */
export function setCost(legs: Quote[], contracts: number): { cost: number; fees: number[] } {
  const fees = legs.map((l) => FEE_RULES[l.broker].fee(contracts, l.price / 100));
  const prices = legs.reduce((sum, l) => sum + (contracts * l.price) / 100, 0);
  return { cost: prices + fees.reduce((a, b) => a + b, 0), fees };
}

/** The most sets that fit in `principal`, after fees. */
export function maxContracts(legs: Quote[], principal: number): number {
  const pricePerSet = legs.reduce((s, l) => s + l.price / 100, 0);
  if (pricePerSet <= 0) return 0;
  // Cost rises with size. Fees are not linear (per-order rounding), so binary search.
  let lo = 0;
  let hi = Math.floor(principal / pricePerSet);
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (setCost(legs, mid).cost <= principal + 1e-9) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

function push(
  results: Opportunity[],
  kind: OpportunityKind,
  quotes: Quote[],
  payoutPerSet: number,
  principal: number,
  dte: number,
  requiresExhaustiveOptions: boolean
) {
  if (quotes.reduce((s, q) => s + q.price, 0) >= payoutPerSet * 100) return;

  const contracts = maxContracts(quotes, principal);
  if (contracts < 1) return;

  const { cost, fees } = setCost(quotes, contracts);
  const payout = contracts * payoutPerSet;
  const profit = round2(payout - cost);
  if (profit <= 0) return;

  const legs: Leg[] = quotes.map((q, i) => ({ ...q, fees: round2(fees[i]) }));
  const returnPct = profit / cost;

  results.push({
    id: `${kind}:${legs.map((l) => `${l.broker}-${l.outcome}-${l.side}`).join("|")}`,
    kind,
    legs,
    contracts,
    totalCost: round2(cost),
    totalFees: round2(fees.reduce((a, b) => a + b, 0)),
    payout: round2(payout),
    profit,
    returnPct,
    annualizedPct: returnPct * (365 / dte),
    requiresExhaustiveOptions,
  });
}

function collectQuotes(markets: Market[]): Quote[] {
  const quotes: Quote[] = [];
  for (const market of markets) {
    for (const option of market.options) {
      // A binary market has one outcome. Without a title, call it "This market", so prices still count.
      const outcome = market.type === "binary" ? market.title.trim() || "This market" : option.name.trim();
      if (!outcome) continue;
      // A blank price is 0. Skip it: it is a missing quote, not a free contract.
      if (option.prices.yes > 0) quotes.push({ broker: market.broker, outcome, side: "Yes", price: option.prices.yes });
      if (option.prices.no > 0) quotes.push({ broker: market.broker, outcome, side: "No", price: option.prices.no });
    }
  }
  return quotes;
}

function cheapestPerOutcome(quotes: Quote[], outcomes: string[], side: "Yes" | "No"): Quote[] | null {
  const picks: Quote[] = [];
  for (const outcome of outcomes) {
    const options = quotes.filter((q) => q.outcome === outcome && q.side === side);
    if (options.length === 0) return null;
    picks.push(options.reduce((best, q) => (setCost([q], 100).cost < setCost([best], 100).cost ? q : best)));
  }
  return picks;
}

function roundUpToCent(dollars: number): number {
  return Math.ceil(dollars * 100 - 1e-9) / 100;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
