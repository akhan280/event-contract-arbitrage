import { AlertTriangle, CheckCircle2, Info } from "lucide-react";
import ArbitrageCard from "@/components/arbitrage-card";
import type { Outcome } from "@/hooks/use-calculator";
import type { NearMiss } from "@/lib/arbitrage";

const usd = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });

const kindLabels: Record<NearMiss["kind"], string> = {
  "yes-no": "Yes + No on the same outcome",
  "all-yes": "Yes on every outcome",
  "all-no": "No on every outcome",
};

export function Results({ outcome, days, principal }: { outcome: Outcome; days: number; principal: number }) {
  switch (outcome.kind) {
    case "empty":
      return null;
    case "needs":
      return (
        <p className="flex items-center gap-2 rounded-lg bg-gray-50 p-4 text-sm text-gray-600">
          <Info className="h-4 w-4 shrink-0" />
          {outcome.message}
        </p>
      );
    case "none":
      return <NoArbitrage nearMiss={outcome.nearMiss} />;
    case "found": {
      const [best] = outcome.opportunities;
      return (
        <section className="space-y-4" aria-live="polite">
          <div className="flex items-start gap-3 rounded-lg bg-emerald-50 p-4 text-emerald-900">
            <CheckCircle2 className="h-5 w-5 mt-0.5 shrink-0 text-emerald-600" />
            <div>
              <p className="font-medium">
                Arbitrage found: {usd(best.profit)} profit on {usd(best.totalCost)} ({(best.returnPct * 100).toFixed(2)}%)
              </p>
              <p className="text-sm">
                {outcome.opportunities.length > 1 ? `${outcome.opportunities.length} trades work. The best one is first. ` : ""}
                The highlighted prices are the ones it uses.
              </p>
            </div>
          </div>
          <div className="flex gap-2 text-sm text-amber-800 bg-amber-50 p-3 rounded-lg">
            <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0 text-amber-500" />
            <span>
              Check that each venue settles on the same source, date, and rules. If they settle differently, both legs can
              lose. Prices move, so confirm them before you trade. This is not financial advice.
            </span>
          </div>
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            {outcome.opportunities.map((o) => (
              <ArbitrageCard key={o.id} opportunity={o} dte={days} />
            ))}
          </div>
          <p className="text-xs text-gray-500">Sized for {usd(principal)} over {days} days.</p>
        </section>
      );
    }
    default: {
      const unreachable: never = outcome;
      return unreachable;
    }
  }
}

function NoArbitrage({ nearMiss }: { nearMiss: NearMiss | null }) {
  return (
    <section className="rounded-lg border p-4 space-y-2" aria-live="polite">
      <p className="font-medium">No arbitrage at these prices</p>
      {nearMiss ? (
        <>
          <p className="text-sm text-gray-600">
            Closest trade: {kindLabels[nearMiss.kind]}. It costs {usd(nearMiss.costPerSet)} with fees for{" "}
            {usd(nearMiss.payoutPerSet)} back, so the prices must fall{" "}
            <b>
              {nearMiss.shortfallCents}¢ in total
            </b>{" "}
            before it makes money.
          </p>
          <ul className="text-sm text-gray-600 list-disc pl-5">
            {nearMiss.legs.map((leg) => (
              <li key={`${leg.broker}-${leg.outcome}-${leg.side}`}>
                {leg.outcome} {leg.side} on {leg.broker} at {leg.price}¢
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="text-sm text-gray-600">
          Enter a Yes price and a No price for the same outcome, or a Yes price for every outcome.
        </p>
      )}
    </section>
  );
}
