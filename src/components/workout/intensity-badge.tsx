import { Badge } from "@/components/ui/badge";
const labels = { LP: "Lengthened Partials", DS: "Drop Set", RP: "Rest-Pause" };
export function IntensityBadge({ technique, note }: { technique: "LP" | "DS" | "RP"; note?: string | null }) {
  return <Badge className="mt-3 border-orange-300/15 bg-orange-300/10 text-orange-200">INTENSITY · {labels[technique]}{note ? " — " + note : ""}</Badge>;
}
