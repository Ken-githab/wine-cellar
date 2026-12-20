import type { ReactNode } from "react";
import type { EventWine } from "@/app/types/event";

interface Props {
  wine: EventWine;
  children: ReactNode;
}

export function EventWineSummary({ wine, children }: Props) {
  const producer = wine.producer && !wine.name.startsWith(wine.producer) ? wine.producer : "";
  const grape = wine.grapeVariety.split("\n")[0];

  return (
    <div className="min-w-0 flex-1">
      <div className="flex flex-wrap items-start gap-x-2 gap-y-1">
        <h3 className="wine-label min-w-0 flex-[1_1_9rem] text-sm font-bold leading-snug text-(--c-dark)">
          {producer && <span className="block text-xs font-medium text-(--c-main)">{producer}</span>}
          {wine.name}
        </h3>
        {children}
      </div>
      {(wine.region || grape || wine.price) && (
        <p className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-xs leading-relaxed text-[#695D7A]">
          {wine.region && <span className="wine-label max-w-full">{wine.region}</span>}
          {(grape || wine.price) && (
            <span className="flex max-w-full flex-wrap items-baseline gap-x-3 gap-y-0.5">
              {grape && <span className="wine-label max-w-full">{grape}</span>}
              {wine.price && <span className="wine-label font-medium tabular-nums">{wine.price}</span>}
            </span>
          )}
        </p>
      )}
    </div>
  );
}
