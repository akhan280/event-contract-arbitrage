import { useId, useState } from "react";
import { Link2, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/** One box for any Kalshi or Polymarket link. The parent loads it and reports errors. */
export function LinkBox({
  onSubmit,
  label,
  placeholder,
  large = false,
}: {
  onSubmit: (url: string) => Promise<boolean>;
  label: string;
  placeholder: string;
  large?: boolean;
}) {
  const id = useId();
  const [link, setLink] = useState("");
  const [loading, setLoading] = useState(false);

  const submit = async (url: string) => {
    if (!url.trim() || loading) return;
    setLoading(true);
    const ok = await onSubmit(url.trim());
    setLoading(false);
    if (ok) setLink("");
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit(link);
      }}
      className="space-y-2"
    >
      <label htmlFor={id} className={large ? "text-base font-medium" : "text-sm font-medium"}>
        {label}
      </label>
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Link2 className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
          <Input
            id={id}
            value={link}
            onChange={(e) => setLink(e.target.value)}
            // A pasted link loads at once. Typing still needs the button or Enter.
            onPaste={(e) => {
              const pasted = e.clipboardData.getData("text");
              if (/^https?:\/\//i.test(pasted.trim())) {
                e.preventDefault();
                setLink(pasted.trim());
                submit(pasted);
              }
            }}
            placeholder={placeholder}
            disabled={loading}
            className={`pl-9 bg-white ${large ? "h-12 text-base" : ""}`}
          />
        </div>
        <Button type="submit" disabled={loading || !link.trim()} className={large ? "h-12 px-6" : ""}>
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : "Load prices"}
        </Button>
      </div>
    </form>
  );
}
