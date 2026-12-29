"use client";
import * as React from "react";
import { Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";

/** La lecture du jour écrite par Claude. Longue, elle se déplie : rien n'est coupé sans le dire. */
export function ReadText({ body, by }: { body: string; by: string | null }) {
  const [open, setOpen] = React.useState(false), long = body.length > 240;
  return (
    <div>
      {by ? <p className="mb-1.5 inline-flex items-center gap-1.5 text-[13px] font-medium text-white/60"><Sparkles className="size-3.5" aria-hidden />Lu par {by}</p> : null}
      <p className={cn("whitespace-pre-line text-[17px] font-medium leading-[1.45] text-white lg:text-[18px]", long && !open && "line-clamp-5")}>{body}</p>
      {long ? <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="-mb-2 inline-flex min-h-10 items-center text-[14px] font-semibold text-white/80 underline underline-offset-4 hover:text-white">{open ? "Réduire" : "Lire la suite"}</button> : null}
    </div>
  );
}
