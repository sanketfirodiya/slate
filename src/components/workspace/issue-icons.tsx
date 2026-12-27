import {
  CircleAlertIcon,
  CircleCheckIcon,
  CircleDashedIcon,
  CircleDotIcon,
  CircleIcon,
  MinusIcon,
  SignalHighIcon,
  SignalLowIcon,
  SignalMediumIcon,
  type LucideIcon,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import type { Label, LabelColor, Priority, Status } from "@/lib/domain/types";
import { cn } from "@/lib/utils";

// The icons are decorative: always show or announce the name as well.

const STATUS_ICONS: Record<Status, [LucideIcon, string]> = {
  backlog: [CircleDashedIcon, "text-muted-foreground"],
  todo: [CircleIcon, "text-muted-foreground"],
  in_progress: [CircleDotIcon, "text-in-progress"],
  done: [CircleCheckIcon, "text-link"],
};

const PRIORITY_ICONS: Record<Priority, [LucideIcon, string]> = {
  none: [MinusIcon, "text-muted-foreground"],
  low: [SignalLowIcon, "text-muted-foreground"],
  medium: [SignalMediumIcon, "text-muted-foreground"],
  high: [SignalHighIcon, "text-foreground"],
  urgent: [CircleAlertIcon, "text-urgent"],
};

const LABEL_DOTS: Record<LabelColor, string> = {
  "muted-foreground": "bg-muted-foreground",
  link: "bg-link",
  destructive: "bg-destructive",
  "in-progress": "bg-in-progress",
  urgent: "bg-urgent",
};

export function StatusIcon({ status }: { status: Status }) {
  const [Icon, color] = STATUS_ICONS[status];
  return <Icon aria-hidden="true" className={cn("size-4 shrink-0", color)} />;
}

export function PriorityIcon({ priority }: { priority: Priority }) {
  const [Icon, color] = PRIORITY_ICONS[priority];
  return <Icon aria-hidden="true" className={cn("size-4 shrink-0", color)} />;
}

export function LabelBadge({ label }: { label: Label }) {
  return (
    <Badge
      variant="outline"
      title={label.name}
      className="max-w-32 min-w-0 shrink bg-background"
    >
      <span
        aria-hidden="true"
        className={cn("size-2 shrink-0 rounded-full", LABEL_DOTS[label.color])}
      />
      <span className="truncate">{label.name}</span>
    </Badge>
  );
}
