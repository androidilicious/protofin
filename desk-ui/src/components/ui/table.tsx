import * as React from "react";
import { cn } from "@/lib/utils";

export const Table = ({ className, ...props }: React.TableHTMLAttributes<HTMLTableElement>) => (
  <div className="-mx-5 overflow-x-auto sm:-mx-6">
    <table className={cn("w-full min-w-[560px] border-collapse text-sm", className)} {...props} />
  </div>
);
export const Th = ({ className, ...props }: React.ThHTMLAttributes<HTMLTableCellElement>) => (
  <th scope="col" className={cn("border-b border-line px-5 py-2 text-left text-xs font-medium text-faint first:pl-5 last:pr-5 sm:first:pl-6 sm:last:pr-6", className)} {...props} />
);
export const Td = ({ className, ...props }: React.TdHTMLAttributes<HTMLTableCellElement>) => (
  <td className={cn("border-b border-line/70 px-5 py-2.5 align-top first:pl-5 last:pr-5 sm:first:pl-6 sm:last:pr-6", className)} {...props} />
);
