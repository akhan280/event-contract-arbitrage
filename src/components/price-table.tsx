import Image from "next/image";
import { Loader2, Plus, RefreshCw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import BrokerSelect from "@/components/broker-select";
import type { VenueSource } from "@/hooks/use-calculator";
import { matchRows, NOT_LISTED } from "@/lib/apply-quote";
import { Broker, Market, MarketType } from "@/lib/types";

export const brokerLogos: Record<Broker, string> = {
  Polymarket: "/polymarket.png",
  Kalshi: "/kalshi.jpg",
  Robinhood: "/robinhood.png",
};

/** The outcome name the math uses for a row. Binary markets use the title. */
export const outcomeLabel = (type: MarketType, title: string, name: string) =>
  type === "binary" ? title.trim() || "This market" : name.trim();

export const legKey = (broker: Broker, outcome: string, side: "Yes" | "No") => `${broker}|${outcome}|${side}`;

interface PriceTableProps {
  markets: Market[];
  type: MarketType;
  title: string;
  sources: Record<string, VenueSource>;
  /** Cells used by the trade shown in the results, as legKey values. */
  highlight: Set<string>;
  onPrice: (marketId: string, index: number, side: "yes" | "no", value: string) => void;
  onRename: (index: number, name: string) => void;
  onAddOutcome: () => void;
  onRemoveOutcome: (index: number) => void;
  onRefresh: (marketId: string) => void;
  onRemoveVenue: (marketId: string) => void;
  onBroker: (marketId: string, broker: Broker) => void;
  onMatch: (marketId: string, index: number, venueOption: string) => void;
}

export function PriceTable(props: PriceTableProps) {
  const { markets, type, title, sources, highlight } = props;
  const rows = markets[0].options;
  // For each linked venue: which rows have a venue outcome, and which venue outcomes are still free.
  const matching = new Map(
    markets.flatMap((m) => {
      const source = sources[m.id];
      if (!source || source.kind === "manual" || type === "binary") return [];
      const matched = matchRows(m.options, source.link.options, source.link.aliases);
      const used = new Set([...matched.values()].map((o) => o.name));
      const needsMatch = new Set(m.options.filter((o) => !matched.has(o.id) && source.link.aliases[o.id] !== NOT_LISTED).map((o) => o.id));
      return [[m.id, { needsMatch, free: source.link.options.filter((o) => !used.has(o.name)) }] as const];
    })
  );

  return (
    <div className="space-y-3">
      <div className="overflow-x-auto -mx-1 px-1">
        <table className="border-separate border-spacing-y-1 text-sm">
          <thead>
            <tr className="align-bottom">
              <th className="sticky left-0 bg-white text-left font-medium text-gray-500 pr-3 min-w-36">
                {type === "binary" ? "Market" : "Outcome"}
              </th>
              {markets.map((m) => (
                <th key={m.id} colSpan={2} className="text-left font-normal px-2 pb-1 min-w-48">
                  <VenueHeader
                    market={m}
                    source={sources[m.id] ?? { kind: "manual" }}
                    onRefresh={() => props.onRefresh(m.id)}
                    onRemove={() => props.onRemoveVenue(m.id)}
                    onBroker={(b) => props.onBroker(m.id, b)}
                  />
                </th>
              ))}
            </tr>
            <tr className="text-xs text-gray-500">
              <th className="sticky left-0 bg-white" />
              {markets.map((m) => (
                <SideHeaders key={m.id} />
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => {
              const outcome = outcomeLabel(type, title, row.name);
              return (
                <tr key={row.id}>
                  <td className="sticky left-0 bg-white pr-3 z-10">
                    {type === "binary" ? (
                      <span className="block max-w-56 truncate font-medium" title={outcome}>
                        {outcome}
                      </span>
                    ) : (
                      <div className="flex items-center gap-1">
                        <Input
                          value={row.name}
                          onChange={(e) => props.onRename(i, e.target.value)}
                          placeholder={`Outcome ${i + 1}`}
                          aria-label={`Outcome ${i + 1} name`}
                          className="h-9 min-w-32"
                        />
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 shrink-0 text-gray-400"
                          onClick={() => props.onRemoveOutcome(i)}
                          aria-label={`Remove ${row.name || `outcome ${i + 1}`}`}
                        >
                          <X className="h-4 w-4" />
                        </Button>
                      </div>
                    )}
                  </td>
                  {markets.map((m) => (
                    <PriceCells
                      key={m.id}
                      market={m}
                      index={i}
                      outcome={outcome}
                      highlight={highlight}
                      onPrice={props.onPrice}
                      matchChoices={
                        matching.get(m.id)?.needsMatch.has(m.options[i]?.id)
                          ? matching.get(m.id)!.free.map((o) => o.name)
                          : null
                      }
                      onMatch={(name) => props.onMatch(m.id, i, name)}
                    />
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <Button variant="ghost" size="sm" onClick={props.onAddOutcome} className="text-gray-600">
        <Plus className="h-4 w-4 mr-1" />
        {type === "binary" ? "Split into several outcomes" : "Add outcome"}
      </Button>
    </div>
  );
}

function SideHeaders() {
  return (
    <>
      <th className="text-left font-normal px-2 text-green-700">Yes ask</th>
      <th className="text-left font-normal px-2 text-purple-700">No ask</th>
    </>
  );
}

function PriceCells({
  market,
  index,
  outcome,
  highlight,
  onPrice,
  matchChoices,
  onMatch,
}: {
  market: Market;
  index: number;
  outcome: string;
  highlight: Set<string>;
  onPrice: PriceTableProps["onPrice"];
  /** Venue outcomes this row can match, or null when the row already has a match. */
  matchChoices: string[] | null;
  onMatch: (venueOption: string) => void;
}) {
  const option = market.options[index];
  if (matchChoices) {
    return (
      <td colSpan={2} className="px-2">
        <select
          value=""
          onChange={(e) => e.target.value && onMatch(e.target.value)}
          aria-label={`Match ${outcome || "this row"} to a ${market.broker} outcome`}
          className="h-9 w-full min-w-48 rounded-md border border-amber-300 bg-amber-50 px-2 text-sm text-amber-900"
        >
          <option value="">Match a {market.broker} outcome…</option>
          {matchChoices.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
          <option value={NOT_LISTED}>Not listed on {market.broker}: type prices</option>
        </select>
      </td>
    );
  }
  return (
    <>
      {(["yes", "no"] as const).map((side) => {
        const used = highlight.has(legKey(market.broker, outcome, side === "yes" ? "Yes" : "No"));
        return (
          <td key={side} className="px-2">
            <div className="relative w-24">
              <Input
                inputMode="decimal"
                value={option?.prices[side] || ""}
                onChange={(e) => onPrice(market.id, index, side, e.target.value)}
                placeholder="–"
                aria-label={`${outcome} ${side === "yes" ? "Yes" : "No"} ask on ${market.broker}, in cents`}
                className={`h-9 w-24 pr-6 tabular-nums ${used ? "ring-2 ring-emerald-500 border-emerald-500 bg-emerald-50" : ""}`}
              />
              <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-gray-400">¢</span>
            </div>
          </td>
        );
      })}
    </>
  );
}

function VenueHeader({
  market,
  source,
  onRefresh,
  onRemove,
  onBroker,
}: {
  market: Market;
  source: VenueSource;
  onRefresh: () => void;
  onRemove: () => void;
  onBroker: (broker: Broker) => void;
}) {
  return (
    <div className="flex items-start justify-between gap-2">
      <div className="space-y-1">
        {source.kind === "manual" ? (
          <BrokerSelect value={market.broker} onChange={onBroker} />
        ) : (
          <a
            href={source.link.url}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-2 font-medium hover:underline"
          >
            <Image src={brokerLogos[market.broker]} alt="" width={20} height={20} className="rounded-full" />
            {market.broker}
          </a>
        )}
        <SourceStatus source={source} onRefresh={onRefresh} />
      </div>
      <Button
        variant="ghost"
        size="icon"
        className="h-8 w-8 text-gray-400"
        onClick={onRemove}
        aria-label={`Remove ${market.broker}`}
      >
        <X className="h-4 w-4" />
      </Button>
    </div>
  );
}

function SourceStatus({ source, onRefresh }: { source: VenueSource; onRefresh: () => void }) {
  switch (source.kind) {
    case "manual":
      return <p className="text-xs text-gray-500">Prices entered by hand</p>;
    case "loading":
      return (
        <p className="flex items-center gap-1 text-xs text-gray-500">
          <Loader2 className="h-3 w-3 animate-spin" /> Loading prices…
        </p>
      );
    case "live":
      return (
        <button
          onClick={onRefresh}
          title="Load the latest prices"
          className="flex items-center gap-1 text-xs text-gray-500 hover:text-gray-900"
        >
          <RefreshCw className="h-3 w-3" />
          <span className="whitespace-nowrap">
            {new Date(source.loadedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })} · Refresh
          </span>
        </button>
      );
    case "failed":
      return (
        <button onClick={onRefresh} className="flex items-center gap-1 text-xs text-red-600 hover:underline" title={source.error}>
          <RefreshCw className="h-3 w-3" />
          Refresh failed. Try again
        </button>
      );
    default: {
      const unreachable: never = source;
      return unreachable;
    }
  }
}
