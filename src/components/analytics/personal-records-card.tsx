import { Card } from "@/components/ui/card";
import { formatBestSet, type PersonalRecord } from "@/lib/rebuilt-progress-logic.mjs";
import { shortDate } from "@/lib/training-calendar";

const visibleRecords = 6;

function RecordRow({ record }: { record: PersonalRecord }) {
  return (
    <li className="flex items-center justify-between gap-3 border-t border-white/[0.07] pt-3">
      <div>
        <p className="text-sm font-medium text-white">{record.name}</p>
        <p className="mt-1 text-xs text-zinc-500">{formatBestSet(record.set)} · {shortDate(record.date)}</p>
      </div>
      {record.unit === "external_load_kg" ? <p className="text-right text-sm font-semibold text-lime-200">{record.value.toFixed(1)}<span className="ml-1 text-xs font-normal text-zinc-500">e1RM</span></p> : null}
    </li>
  );
}

export function PersonalRecordsCard({ records }: { records: PersonalRecord[] }) {
  const rest = records.slice(visibleRecords);
  return (
    <Card>
      <p className="text-xs font-semibold tracking-wide text-zinc-500">PERSONAL RECORDS</p>
      <h2 className="mt-1 text-lg font-semibold">Newest first</h2>
      {records.length ? <ul className="mt-4 space-y-3">{records.slice(0, visibleRecords).map((record) => <RecordRow key={record.exerciseId} record={record} />)}</ul> : <p className="mt-5 text-sm text-zinc-500">Your first PR will appear here.</p>}
      {rest.length ? <details className="mt-3"><summary className="cursor-pointer text-sm font-medium text-zinc-400 hover:text-white">Show {rest.length} more</summary><ul className="mt-3 space-y-3">{rest.map((record) => <RecordRow key={record.exerciseId} record={record} />)}</ul></details> : null}
    </Card>
  );
}
