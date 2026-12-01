"use client";
import { Suspense, useMemo, useState } from "react";
import Image from "next/image";
import { Loader2, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AdditionalInformation } from "@/components/additional-info";
import Credit from "@/components/credit";
import EmailSubscription from "@/components/email-input";
import Header from "@/components/header";
import { LinkBox } from "@/components/link-box";
import { brokerLogos, legKey, PriceTable } from "@/components/price-table";
import { Results } from "@/components/results";
import ShareButton from "@/components/sharable-url";
import { useCalculator, type Days, type LinkResult } from "@/hooks/use-calculator";
import { SharedDataLoader } from "@/hooks/use-shared-data";
import { toast } from "@/hooks/use-toast";
import { BROKERS, type Broker } from "@/lib/types";

export default function Home() {
  const calc = useCalculator();
  const [loadingShare, setLoadingShare] = useState(false);

  const report = (result: LinkResult, what: string): boolean => {
    if (result.error) {
      toast({ variant: "destructive", title: `Could not load ${what}`, description: result.error });
      return false;
    }
    if (result.notes.length) toast({ title: `Loaded ${what}`, description: result.notes.join(" ") });
    return true;
  };

  const highlight = useMemo(() => {
    const legs =
      calc.outcome.kind === "found"
        ? calc.outcome.opportunities[0].legs
        : calc.outcome.kind === "none"
          ? (calc.outcome.nearMiss?.legs ?? [])
          : [];
    return new Set(legs.map((l) => legKey(l.broker, l.outcome, l.side)));
  }, [calc.outcome]);

  const hasVenues = calc.markets.length > 0;

  return (
    <>
      {/* useSearchParams needs its own boundary, or the whole page renders only on the client. */}
      <Suspense fallback={null}>
        <SharedDataLoader onLoad={calc.load} setLoading={setLoadingShare} />
      </Suspense>

      <div className="flex flex-col lg:grid lg:grid-cols-[30%_70%] min-h-screen lg:h-screen lg:overflow-hidden">
        <aside className="order-2 lg:order-1 lg:h-screen lg:overflow-y-auto flex flex-col">
          <div className="hidden lg:block">
            <Header />
          </div>
          <div className="flex-1 flex flex-col justify-evenly items-center">
            <AdditionalInformation />
            <div className="p-4">
              <EmailSubscription />
            </div>
          </div>
          <div className="flex justify-center w-full mb-6">
            <Credit />
          </div>
        </aside>

        <main className="order-1 lg:order-2 lg:overflow-y-auto border-t lg:border-t-0 lg:border-l border-black/20">
          <Card className="mb-8 border-0 shadow-none">
            <div className="lg:hidden">
              <Header />
            </div>
            <CardContent className="space-y-8 pt-6 max-w-5xl">
              {loadingShare && (
                <p className="flex items-center gap-2 text-sm text-gray-500">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Loading shared calculation…
                </p>
              )}

              {!hasVenues ? (
                <section className="space-y-4 py-6">
                  <LinkBox
                    large
                    label="Paste a Kalshi or Polymarket market link"
                    placeholder="https://kalshi.com/markets/… or https://polymarket.com/event/…"
                    onSubmit={async (url) => report(await calc.addLink(url), "prices")}
                  />
                  <ManualVenueButtons onAdd={calc.addManualVenue} lead="Or enter prices by hand:" />
                  <p className="text-sm text-gray-500">
                    The link fills in the outcomes, the live ask prices, and the days until the market closes. Then add a
                    second venue to compare.
                  </p>
                </section>
              ) : (
                <>
                  <Input
                    value={calc.title}
                    onChange={(e) => calc.setTitle(e.target.value)}
                    placeholder="Market title (optional)"
                    aria-label="Market title"
                    className="text-xl lg:text-2xl h-auto py-3 border-0 border-b rounded-none shadow-none px-0 focus-visible:ring-0 focus-visible:ring-offset-0"
                  />

                  <PriceTable
                    markets={calc.markets}
                    type={calc.type}
                    title={calc.title}
                    sources={calc.sources}
                    highlight={highlight}
                    onPrice={calc.setPrice}
                    onRename={calc.renameOutcome}
                    onAddOutcome={calc.addOutcome}
                    onRemoveOutcome={calc.removeOutcome}
                    onRefresh={async (id) => {
                      report(await calc.refresh(id), "prices");
                    }}
                    onRemoveVenue={calc.removeVenue}
                    onBroker={calc.setBroker}
                    onMatch={calc.matchRow}
                  />

                  <section className="space-y-3 rounded-lg bg-gray-50 p-4">
                    <LinkBox
                      label="Compare another venue"
                      placeholder="Paste a Kalshi or Polymarket link for the same market"
                      onSubmit={async (url) => report(await calc.addLink(url), "prices")}
                    />
                    <ManualVenueButtons onAdd={calc.addManualVenue} lead="Or add a venue by hand:" />
                  </section>

                  <TradeSettings
                    days={calc.days}
                    principal={calc.principal}
                    onDays={calc.setDays}
                    onPrincipal={calc.setPrincipal}
                  />

                  <Results outcome={calc.outcome} days={calc.days.days} principal={calc.principal} />

                  <div className="flex flex-wrap gap-2 border-t pt-4">
                    <ShareButton markets={calc.markets} dte={calc.days.days} principal={calc.principal} />
                    <Button variant="ghost" onClick={calc.reset} className="gap-2 text-gray-600">
                      <RotateCcw className="h-4 w-4" />
                      Start over
                    </Button>
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        </main>
      </div>
    </>
  );
}

function ManualVenueButtons({ onAdd, lead }: { onAdd: (broker: Broker) => void; lead: string }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm text-gray-600">
      <span>{lead}</span>
      {BROKERS.map((b) => (
        <Button key={b} variant="outline" size="sm" onClick={() => onAdd(b)} className="gap-2 bg-white">
          <Image src={brokerLogos[b]} alt="" width={16} height={16} className="rounded-full" />
          {b}
        </Button>
      ))}
      <span className="text-xs text-gray-500">Robinhood has no public price feed, so enter its prices by hand.</span>
    </div>
  );
}

function TradeSettings({
  days,
  principal,
  onDays,
  onPrincipal,
}: {
  days: Days;
  principal: number;
  onDays: (n: number) => void;
  onPrincipal: (n: number) => void;
}) {
  const daysNote =
    days.kind === "link" ? `From ${days.broker}'s close date` : days.kind === "default" ? "A guess. Enter the real number" : null;
  return (
    <section className="flex flex-wrap gap-6">
      <div className="space-y-1">
        <Label htmlFor="principal">Amount to invest</Label>
        <div className="relative">
          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500">$</span>
          <Input
            id="principal"
            inputMode="decimal"
            value={principal || ""}
            onChange={(e) => onPrincipal(Math.max(0, parseFloat(e.target.value.replace(/[^\d.]/g, "")) || 0))}
            className="w-40 pl-6 tabular-nums"
          />
        </div>
      </div>
      <div className="space-y-1">
        <Label htmlFor="dte">Days until it settles</Label>
        <Input
          id="dte"
          inputMode="numeric"
          value={days.days || ""}
          onChange={(e) => onDays(Math.max(0, parseInt(e.target.value.replace(/\D/g, "")) || 0))}
          className="w-40 tabular-nums"
        />
        {daysNote && <p className="text-xs text-gray-500">{daysNote}</p>}
      </div>
    </section>
  );
}
