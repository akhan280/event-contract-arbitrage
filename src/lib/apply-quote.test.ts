import { test } from "node:test";
import assert from "node:assert/strict";
import { applyQuote, hasPlaceholderNames, type CalculatorInputs } from "./apply-quote.ts";
import type { LiveQuote } from "./quotes.ts";
import type { Broker, Market, MarketType } from "./types.ts";

let n = 0;
const newId = () => `id-${n++}`;

const market = (id: string, broker: Broker, type: MarketType, options: [string, number, number][]): Market => ({
  id,
  title: "",
  broker,
  type,
  options: options.map(([name, yes, no]) => ({ id: newId(), name, prices: { yes, no } })),
});

const senate: LiveQuote = {
  broker: "Kalshi",
  title: "Senate leader",
  options: [
    { name: "Chuck Schumer", yes: 60, no: 42 },
    { name: "John Thune", yes: 30, no: 72 },
    { name: "Tom Cotton", yes: 8, no: 93 },
  ],
  truncated: false,
  closesAt: null,
};

const binary: LiveQuote = { broker: "Kalshi", title: "Fed cut", options: [{ name: "Fed cut", yes: 40, no: 62 }], truncated: false, closesAt: null };

const ok = (r: ReturnType<typeof applyQuote>) => {
  assert.equal(r.ok, true, r.ok ? "" : r.error);
  return r as Extract<typeof r, { ok: true }>;
};

test("a link on the second card sets the options when the first card has placeholder names", () => {
  // The first card is Robinhood, which has no link box, so the user pastes on the second card.
  const inputs: CalculatorInputs = {
    title: "",
    type: "multi",
    markets: [
      market("rh", "Robinhood", "multi", [["Option 1", 0, 0], ["Option 2", 0, 0]]),
      market("k", "Kalshi", "multi", [["Option 1", 0, 0], ["Option 2", 0, 0]]),
    ],
  };
  const r = ok(applyQuote(inputs, "k", senate, newId));
  assert.equal(r.inputs.title, "Senate leader");
  for (const m of r.inputs.markets) {
    assert.deepEqual(m.options.map((o) => o.name), ["Chuck Schumer", "John Thune", "Tom Cotton"]);
    assert.equal(m.title, "Senate leader");
  }
  assert.deepEqual(r.inputs.markets[1].options.map((o) => o.prices), [
    { yes: 60, no: 42 },
    { yes: 30, no: 72 },
    { yes: 8, no: 93 },
  ]);
  assert.deepEqual(r.inputs.markets[0].options.map((o) => o.prices.yes), [0, 0, 0]);
  assert.equal(r.inputs.markets[0].broker, "Robinhood");
});

test("a multi-option link on the second card switches a fresh binary calculator to multiple choice", () => {
  const inputs: CalculatorInputs = {
    title: "",
    type: "binary",
    markets: [market("rh", "Robinhood", "binary", [["", 0, 0]]), market("k", "Kalshi", "binary", [["", 0, 0]])],
  };
  const r = ok(applyQuote(inputs, "k", senate, newId));
  assert.equal(r.inputs.type, "multi");
  assert.ok(r.inputs.markets.every((m) => m.type === "multi" && m.options.length === 3));
});

test("a binary link on the second card keeps the first card's binary price", () => {
  const inputs: CalculatorInputs = {
    title: "My market",
    type: "binary",
    markets: [market("rh", "Robinhood", "binary", [["", 55, 47]]), market("k", "Kalshi", "binary", [["", 0, 0]])],
  };
  const r = ok(applyQuote(inputs, "k", binary, newId));
  assert.equal(r.inputs.title, "My market");
  assert.deepEqual(r.inputs.markets[0].options[0].prices, { yes: 55, no: 47 });
  assert.deepEqual(r.inputs.markets[1].options[0].prices, { yes: 40, no: 62 });
  assert.ok(r.notes.some((note) => note.includes("Yes means the same thing")));
});

test("the user's own option names are kept and matched by name", () => {
  const inputs: CalculatorInputs = {
    title: "Senate leader",
    type: "multi",
    markets: [
      market("rh", "Robinhood", "multi", [["Schumer", 58, 44], ["Thune", 33, 69]]),
      market("k", "Kalshi", "multi", [["Schumer", 0, 0], ["Thune", 0, 0]]),
    ],
  };
  const r = ok(applyQuote(inputs, "k", senate, newId));
  assert.deepEqual(r.inputs.markets[1].options.map((o) => [o.name, o.prices.yes]), [
    ["Schumer", 60],
    ["Thune", 30],
  ]);
  assert.deepEqual(r.inputs.markets[0].options.map((o) => o.prices.yes), [58, 33]);
  assert.ok(r.notes.some((note) => note.includes("Tom Cotton")));
});

test("a link with different names adds its prices to no row and asks for matches", () => {
  const inputs: CalculatorInputs = {
    title: "Fed",
    type: "multi",
    markets: [
      market("k", "Kalshi", "multi", [["Hike", 5, 96], ["Hold", 90, 12]]),
      market("p", "Polymarket", "multi", [["Hike", 0, 0], ["Hold", 0, 0]]),
    ],
  };
  const fed: LiveQuote = {
    broker: "Polymarket",
    title: "Fed",
    options: [
      { name: "25 bps increase", yes: 4, no: 97 },
      { name: "No change", yes: 92, no: 9 },
    ],
    truncated: false,
    closesAt: null,
  };
  const r = ok(applyQuote(inputs, "p", fed, newId));
  assert.deepEqual(r.inputs.markets[1].options.map((o) => o.prices.yes), [0, 0]);
  assert.ok(r.notes.some((note) => note.includes("names the outcomes differently")));

  // After the user matches the rows, a refresh fills them.
  const [hike, hold] = inputs.markets[1].options;
  const aliases = { [hike.id]: "25 bps increase", [hold.id]: "No change" };
  const again = ok(applyQuote(inputs, "p", fed, newId, aliases));
  assert.deepEqual(again.inputs.markets[1].options.map((o) => o.prices), [
    { yes: 4, no: 97 },
    { yes: 92, no: 9 },
  ]);
  assert.deepEqual(again.notes, []);
});

test("replacing placeholder options says when typed prices were cleared", () => {
  const inputs: CalculatorInputs = {
    title: "",
    type: "multi",
    markets: [
      market("rh", "Robinhood", "multi", [["Option 1", 50, 52], ["Option 2", 0, 0]]),
      market("k", "Kalshi", "multi", [["Option 1", 0, 0], ["Option 2", 0, 0]]),
    ],
  };
  const r = ok(applyQuote(inputs, "k", senate, newId));
  assert.ok(r.notes.some((note) => note.includes("enter the other venues' prices again")));
});

test("placeholder names are blank or Option N", () => {
  assert.equal(hasPlaceholderNames([""]), true);
  assert.equal(hasPlaceholderNames(["Option 1", "option 2", " "]), true);
  assert.equal(hasPlaceholderNames(["Option 1", "Schumer"]), false);
});
