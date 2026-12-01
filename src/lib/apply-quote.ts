// Merges live prices from one venue link into the calculator inputs. Pure, so it has tests.
import type { Market, MarketType, Option } from "./types.ts";
import { MAX_OPTIONS, type LiveQuote } from "./quotes.ts";

export interface CalculatorInputs {
  title: string;
  type: MarketType;
  /** Every market shares the title, the type, and the option names. Only broker and prices differ. */
  markets: Market[];
}

export type QuoteResult =
  | { ok: true; inputs: CalculatorInputs; notes: string[] }
  | { ok: false; error: string };

const norm = (name: string) => name.trim().toLowerCase();

/** True when the user has not named any option: names are blank or the "Option N" defaults. */
export const hasPlaceholderNames = (names: string[]) => names.every((n) => !n.trim() || /^option \d+$/i.test(n.trim()));

/** Finds the quote option for one of our option names: exact match first, then one name inside the other. */
export function matchOption(name: string, options: LiveQuote["options"]) {
  const exact = options.find((o) => norm(o.name) === norm(name));
  if (exact || !norm(name)) return exact;
  const partial = options.filter((o) => norm(o.name).includes(norm(name)) || norm(name).includes(norm(o.name)));
  return partial.length === 1 ? partial[0] : undefined;
}

/** An alias that says "this row is not on the venue": the user types its prices instead. */
export const NOT_LISTED = "\u0000not-listed";

/**
 * Pairs each row with a venue option: the user's match first, then by name.
 * A venue option pairs with one row at most.
 */
export function matchRows(
  rows: Option[],
  options: LiveQuote["options"],
  aliases: Record<string, string>
): Map<string, LiveQuote["options"][number]> {
  const result = new Map<string, LiveQuote["options"][number]>();
  const used = new Set<string>();
  for (const row of rows) {
    const alias = aliases[row.id];
    const match = alias ? options.find((o) => o.name === alias) : undefined;
    if (match) {
      result.set(row.id, match);
      used.add(match.name);
    }
  }
  for (const row of rows) {
    if (result.has(row.id) || aliases[row.id] === NOT_LISTED) continue;
    const match = matchOption(row.name, options.filter((o) => !used.has(o.name)));
    if (match) {
      result.set(row.id, match);
      used.add(match.name);
    }
  }
  return result;
}

const hasPrices = (m: Market) => m.options.some((o) => o.prices.yes > 0 || o.prices.no > 0);

/**
 * Fills the market `marketId` from a live quote.
 *
 * The quote also sets the title, the type, and the option names when the card is the first one,
 * or when the user has not named the options yet. Otherwise the card matches options by name.
 */
export function applyQuote(
  inputs: CalculatorInputs,
  marketId: string,
  quote: LiveQuote,
  newId: () => string,
  /** The user's own matches for this venue: option id → venue option name. */
  aliases: Record<string, string> = {}
): QuoteResult {
  const target = inputs.markets.find((m) => m.id === marketId);
  if (!target) return { ok: false, error: "This card no longer exists." };

  const notes: string[] = [];
  const isFirst = inputs.markets[0].id === marketId;
  const optionNames = inputs.markets[0].options.map((o) => o.name);
  const quoteType: MarketType = quote.options.length === 1 ? "binary" : "multi";
  if (quote.truncated) {
    notes.push(`Only the ${MAX_OPTIONS} most likely options are shown, so "Yes on every option" results are not safe.`);
  }

  if (isFirst || hasPlaceholderNames(optionNames)) {
    const names = quoteType === "binary" ? [""] : quote.options.map((o) => o.name);
    let cleared = false;
    const markets = inputs.markets.map((m): Market => {
      if (m.id === marketId) {
        return {
          ...m,
          broker: quote.broker,
          type: quoteType,
          options: quote.options.map((o, j) => ({ id: newId(), name: names[j], prices: { yes: o.yes, no: o.no } })),
        };
      }
      // Other cards keep the prices whose option still exists.
      const keep = (name: string): Option["prices"] | undefined =>
        m.type !== quoteType
          ? undefined
          : quoteType === "binary"
            ? m.options[0]?.prices
            : m.options.find((o) => norm(o.name) === norm(name))?.prices;
      const options = names.map((name) => ({ id: newId(), name, prices: keep(name) ?? { yes: 0, no: 0 } }));
      if (hasPrices(m) && !hasPrices({ ...m, options })) cleared = true;
      return { ...m, type: quoteType, options };
    });
    if (cleared) notes.push(`The options changed to ${quote.broker}'s, so enter the other venues' prices again.`);
    if (quoteType === "binary" && !isFirst) notes.push("Check that Yes means the same thing on each venue.");
    const title = inputs.title.trim() ? inputs.title : quote.title;
    return { ok: true, inputs: { title, type: quoteType, markets: markets.map((m) => ({ ...m, title })) }, notes };
  }

  if (inputs.type === "binary") {
    if (quoteType !== "binary") {
      return { ok: false, error: "This link has several options. Paste the link of one market, or switch to Multiple Choice." };
    }
    const [{ yes, no }] = quote.options;
    const markets = inputs.markets.map((m) =>
      m.id === marketId ? { ...m, broker: quote.broker, options: [{ ...m.options[0], prices: { yes, no } }] } : m
    );
    notes.push("Check that Yes means the same thing on each venue.");
    return { ok: true, inputs: { ...inputs, markets }, notes };
  }

  const matches = matchRows(target.options, quote.options, aliases);
  const missing = target.options.filter((o) => !matches.has(o.id) && aliases[o.id] !== NOT_LISTED).length;
  if (missing === target.options.length) {
    notes.push(`${quote.broker} names the outcomes differently. Match each row to a ${quote.broker} outcome in the table.`);
  } else if (missing) {
    notes.push(`Match the ${missing} remaining row${missing > 1 ? "s" : ""} to a ${quote.broker} outcome in the table.`);
  }
  const usedNames = new Set([...matches.values()].map((o) => o.name));
  const extra = quote.options.filter((o) => !usedNames.has(o.name));
  if (extra.length && missing < target.options.length) {
    notes.push(`${quote.broker} also lists: ${extra.map((o) => o.name).join(", ")}.`);
  }
  const markets = inputs.markets.map((m) =>
    m.id !== marketId
      ? m
      : {
          ...m,
          broker: quote.broker,
          options: m.options.map((o) => {
            const match = matches.get(o.id);
            return match ? { ...o, prices: { yes: match.yes, no: match.no } } : o;
          }),
        }
  );
  return { ok: true, inputs: { ...inputs, markets }, notes };
}
