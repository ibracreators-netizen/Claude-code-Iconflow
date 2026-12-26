"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BTN_LIGHT } from "@/components/marketing/kit";

/** « Réessayer » : relit la page sans perdre ce qui est affiché ou saisi. */
export function RetryButton({ className }: { className?: string }) {
  const router = useRouter(), [pending, start] = React.useTransition();
  return <Button type="button" variant="outline" className={className ?? BTN_LIGHT} loading={pending} onClick={() => start(() => router.refresh())}>{pending ? null : <RotateCw />}Réessayer</Button>;
}
