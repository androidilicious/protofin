import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva("inline-flex items-center gap-1.5 rounded-sm border px-2 py-0.5 text-xs font-medium leading-5", {
  variants: {
    tone: {
      neutral: "border-line bg-sunken text-soft",
      hold: "border-hold/40 bg-hold/10 text-hold",
      review: "border-review/50 bg-review/10 text-review",
      escalate: "border-escalate/50 bg-escalate/10 text-escalate",
      good: "border-good/40 bg-good/10 text-good",
      accent: "border-accent/40 bg-accent/10 text-accent",
    },
  },
  defaultVariants: { tone: "neutral" },
});

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement>, VariantProps<typeof badgeVariants> {}

export function Badge({ className, tone, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ tone }), className)} {...props} />;
}
