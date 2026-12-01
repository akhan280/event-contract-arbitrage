import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Broker, CalculationInput, Market, Opportunity, Option } from "@/lib/types";
import { closestTrade, findArbitrage, type NearMiss } from "@/lib/arbitrage";
import type { LiveQuote } from "@/lib/quotes";
import { applyQuote, NOT_LISTED, type CalculatorInputs } from "@/lib/apply-quote";

const newId = () => crypto.randomUUID();
const DAY_MS = 24 * 3600 * 1000;

/** A linked venue: its link, its outcomes, and the user's matches (option id → venue outcome name). */
export interface VenueLink {
  url: string;
  options: LiveQuote["options"];
  aliases: Record<string, string>;
}

/** Where a venue's prices come from. Each state holds only the data it needs. */
export type VenueSource =
  | { kind: "manual" }
  | { kind: "loading"; link: VenueLink }
  | { kind: "live"; link: VenueLink; loadedAt: number }
  | { kind: "failed"; link: VenueLink; error: string };

/** Days to expiration, and where the number came from. */
export type Days =
  | { kind: "default"; days: number }
  | { kind: "link"; days: number; broker: Broker }
  | { kind: "user"; days: number };

/** What the results area shows. */
export type Outcome =
  | { kind: "empty" }
  | { kind: "needs"; message: string }
  | { kind: "found"; opportunities: Opportunity[] }
  | { kind: "none"; nearMiss: NearMiss | null };

export interface LinkResult {
  error?: string;
  notes: string[];
}

const newOption = (name: string): Option => ({ id: newId(), name, prices: { yes: 0, no: 0 } });

export const hasPrices = (m: Market) => m.options.some((o) => o.prices.yes > 0 || o.prices.no > 0);

const EMPTY: CalculatorInputs = { title: "", type: "binary", markets: [] };

/** Keeps price input to two decimals between 0 and 100 cents. */
export const parsePrice = (value: string): number => {
  const [whole, fraction] = value.replace(/[^\d.]/g, "").split(".");
  const num = parseFloat(whole + (fraction !== undefined ? "." + fraction.slice(0, 2) : "")) || 0;
  return Math.min(Math.max(num, 0), 100);
};

async function requestQuote(url: string): Promise<LiveQuote> {
  const res = await fetch(`/api/quote?url=${encodeURIComponent(url)}`);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? "Could not load prices.");
  return body.quote as LiveQuote;
}

/** A new venue with the shared title, type, and outcome names, and no prices. */
const blankMarket = (cur: CalculatorInputs, broker: Broker): Market => ({
  id: newId(),
  title: cur.title,
  broker,
  type: cur.type,
  options: (cur.markets[0]?.options.map((o) => o.name) ?? [""]).map(newOption),
});

export function useCalculator() {
  const [inputs, setInputs] = useState<CalculatorInputs>(EMPTY);
  const [sources, setSources] = useState<Record<string, VenueSource>>({});
  const [days, setDaysState] = useState<Days>({ kind: "default", days: 30 });
  const [principal, setPrincipal] = useState(1000);

  // Link requests are async. They merge into the latest inputs, not the ones from when they started.
  const latest = useRef({ inputs, sources });
  useEffect(() => {
    latest.current = { inputs, sources };
  }, [inputs, sources]);

  const { markets, title, type } = inputs;

  const setSource = (id: string, source: VenueSource) => {
    latest.current.sources = { ...latest.current.sources, [id]: source };
    setSources(latest.current.sources);
  };

  const commitInputs = (next: CalculatorInputs) => {
    latest.current.inputs = next;
    setInputs(next);
  };

  /** A user-typed number always wins. Otherwise use the latest close date of any linked venue. */
  const takeCloseDate = (quote: LiveQuote) => {
    if (!quote.closesAt) return;
    const linkDays = Math.max(1, Math.ceil((Date.parse(quote.closesAt) - Date.now()) / DAY_MS));
    setDaysState((d) => {
      if (d.kind === "user") return d;
      if (d.kind === "link" && d.days >= linkDays) return d;
      return { kind: "link", days: linkDays, broker: quote.broker };
    });
  };

  /** Merges a quote into one venue of `base`. */
  const merge = (
    base: CalculatorInputs,
    marketId: string,
    url: string,
    quote: LiveQuote,
    aliases: Record<string, string> = {}
  ): LinkResult => {
    const result = applyQuote(base, marketId, quote, newId, aliases);
    if (!result.ok) return { error: result.error, notes: [] };
    commitInputs(result.inputs);
    // Outcome ids change when the quote replaces the outcomes. Keep only matches for rows that still exist.
    const ids = new Set(result.inputs.markets.find((m) => m.id === marketId)?.options.map((o) => o.id));
    const kept = Object.fromEntries(Object.entries(aliases).filter(([id]) => ids.has(id)));
    setSource(marketId, { kind: "live", link: { url, options: quote.options, aliases: kept }, loadedAt: Date.now() });
    takeCloseDate(quote);
    return { notes: result.notes };
  };

  /** Loads a venue link as a new venue. */
  const addLink = async (url: string): Promise<LinkResult> => {
    let quote: LiveQuote;
    try {
      quote = await requestQuote(url);
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error), notes: [] };
    }
    const cur = latest.current.inputs;
    const market = blankMarket(cur, quote.broker);
    return merge({ ...cur, markets: [...cur.markets, market] }, market.id, url, quote);
  };

  /** Loads a linked venue's prices again. Keeps the old prices if the venue fails. */
  const refresh = async (marketId: string): Promise<LinkResult> => {
    const source = latest.current.sources[marketId];
    if (!source || source.kind === "manual" || source.kind === "loading") return { notes: [] };
    const { link } = source;
    setSource(marketId, { kind: "loading", link });
    let quote: LiveQuote;
    try {
      quote = await requestQuote(link.url);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setSource(marketId, { kind: "failed", link, error: message });
      return { error: message, notes: [] };
    }
    if (!latest.current.inputs.markets.some((m) => m.id === marketId)) return { notes: [] };
    // Use the newest matches: the user can match a row while the request runs.
    const current = latest.current.sources[marketId];
    const aliases = current && current.kind !== "manual" ? current.link.aliases : link.aliases;
    const result = merge(latest.current.inputs, marketId, link.url, quote, aliases);
    if (result.error) setSource(marketId, { kind: "failed", link, error: result.error });
    return result;
  };

  /** The user says which venue outcome a row is. Fills its prices and keeps the match for refreshes. */
  const matchRow = (marketId: string, index: number, venueOption: string) => {
    const source = latest.current.sources[marketId];
    if (!source || source.kind === "manual") return;
    const option = source.link.options.find((o) => o.name === venueOption);
    const row = latest.current.inputs.markets.find((m) => m.id === marketId)?.options[index];
    if (!row || (!option && venueOption !== NOT_LISTED)) return;
    // A venue outcome matches one row at most. Many rows can be "not listed".
    const aliases = Object.fromEntries(
      Object.entries(source.link.aliases).filter(([, name]) => venueOption === NOT_LISTED || name !== venueOption)
    );
    setSource(marketId, { ...source, link: { ...source.link, aliases: { ...aliases, [row.id]: venueOption } } });
    if (!option) return;
    update((cur) => ({
      ...cur,
      markets: cur.markets.map((m) =>
        m.id !== marketId
          ? m
          : { ...m, options: m.options.map((o, i) => (i === index ? { ...o, prices: { yes: option.yes, no: option.no } } : o)) }
      ),
    }));
  };

  const addManualVenue = (broker: Broker) => {
    const market = blankMarket(latest.current.inputs, broker);
    commitInputs({ ...latest.current.inputs, markets: [...latest.current.inputs.markets, market] });
    setSource(market.id, { kind: "manual" });
  };

  const removeVenue = (marketId: string) => {
    const cur = latest.current.inputs;
    const rest = cur.markets.filter((m) => m.id !== marketId);
    commitInputs(rest.length ? { ...cur, markets: rest } : { ...EMPTY, title: cur.title });
    const { [marketId]: _removed, ...others } = latest.current.sources;
    void _removed;
    latest.current.sources = others;
    setSources(others);
  };

  const update = (fn: (cur: CalculatorInputs) => CalculatorInputs) => commitInputs(fn(latest.current.inputs));

  const setBroker = (marketId: string, broker: Broker) =>
    update((cur) => ({ ...cur, markets: cur.markets.map((m) => (m.id === marketId ? { ...m, broker } : m)) }));

  const setTitle = (next: string) =>
    update((cur) => ({ ...cur, title: next, markets: cur.markets.map((m) => ({ ...m, title: next })) }));

  /** One outcome is a binary market. A second outcome makes it multiple choice. */
  const addOutcome = () =>
    update((cur) => ({
      ...cur,
      type: "multi",
      markets: cur.markets.map((m) => ({ ...m, type: "multi", options: [...m.options, newOption("")] })),
    }));

  const removeOutcome = (index: number) =>
    update((cur) => {
      const nextType = cur.markets[0].options.length - 1 <= 1 ? "binary" : "multi";
      return {
        ...cur,
        type: nextType,
        markets: cur.markets.map((m) => ({
          ...m,
          type: nextType,
          options: m.options.filter((_, i) => i !== index).map((o) => (nextType === "binary" ? { ...o, name: "" } : o)),
        })),
      };
    });

  const renameOutcome = (index: number, name: string) =>
    update((cur) => ({
      ...cur,
      markets: cur.markets.map((m) => ({ ...m, options: m.options.map((o, i) => (i === index ? { ...o, name } : o)) })),
    }));

  const setPrice = (marketId: string, index: number, side: "yes" | "no", value: string) =>
    update((cur) => ({
      ...cur,
      markets: cur.markets.map((m) =>
        m.id !== marketId
          ? m
          : {
              ...m,
              options: m.options.map((o, i) => (i === index ? { ...o, prices: { ...o.prices, [side]: parsePrice(value) } } : o)),
            }
      ),
    }));

  const setDays = (n: number) => setDaysState({ kind: "user", days: n });

  const reset = () => {
    commitInputs(EMPTY);
    latest.current.sources = {};
    setSources({});
    setDaysState({ kind: "default", days: 30 });
  };

  /** Replaces all inputs, for example from a shared link. */
  const load = useCallback((input: CalculationInput) => {
    const next = { title: input.markets[0].title, type: input.markets[0].type, markets: input.markets };
    const nextSources = Object.fromEntries(input.markets.map((m): [string, VenueSource] => [m.id, { kind: "manual" }]));
    latest.current = { inputs: next, sources: nextSources };
    setInputs(next);
    setSources(nextSources);
    setDaysState({ kind: "user", days: input.dte });
    setPrincipal(input.principal);
  }, []);

  const outcome = useMemo((): Outcome => {
    if (!markets.some(hasPrices)) return { kind: "empty" };
    const names = markets[0].options.map((o) => o.name.trim().toLowerCase());
    if (type === "multi" && names.some((n) => !n)) return { kind: "needs", message: "Name every outcome to compare them." };
    if (type === "multi" && new Set(names).size !== names.length) {
      return { kind: "needs", message: "Give each outcome a different name." };
    }
    if (principal <= 0) return { kind: "needs", message: "Enter an amount to invest." };
    if (days.days < 1) return { kind: "needs", message: "Days until it settles must be 1 or more." };
    const opportunities = findArbitrage({ markets, dte: days.days, principal });
    return opportunities.length ? { kind: "found", opportunities } : { kind: "none", nearMiss: closestTrade(markets) };
  }, [markets, type, principal, days.days]);

  return {
    markets,
    title,
    type,
    sources,
    days,
    principal,
    outcome,
    addLink,
    refresh,
    matchRow,
    addManualVenue,
    removeVenue,
    setBroker,
    setTitle,
    addOutcome,
    removeOutcome,
    renameOutcome,
    setPrice,
    setDays,
    setPrincipal,
    reset,
    load,
  };
}
