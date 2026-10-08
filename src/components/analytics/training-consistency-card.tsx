import { Card } from "@/components/ui/card";

export type ConsistencyWeek = {
  label: string;
  completed: number;
  scheduled: number;
};

export function TrainingConsistencyCard({
  completed,
  scheduled,
  weeks,
}: {
  completed: number;
  scheduled: number;
  weeks: ConsistencyWeek[];
}) {
  const percentage = scheduled ? Math.round((completed / scheduled) * 100) : 0;

  return (
    <Card>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold tracking-wide text-zinc-500">
            TRAINING CONSISTENCY
          </p>
          <h2 className="mt-1 text-lg font-semibold">Completed sessions</h2>
        </div>
        <p className="text-right text-xl font-semibold text-lime-200">
          {percentage}%
        </p>
      </div>
      <p className="mt-2 text-sm text-zinc-400">
        {completed} completed / {scheduled} scheduled workouts since your programme began.
      </p>
      {weeks.length ? (
        <div className="mt-5 flex items-end gap-2" aria-label="Recent weekly training completion">
          {weeks.map((week) => {
            const rate = week.scheduled ? Math.min(100, (week.completed / week.scheduled) * 100) : 0;
            return <div key={week.label} className="flex min-w-0 flex-1 flex-col gap-2 text-center"><div className="flex h-20 items-end rounded-lg bg-black/20 px-1"><div className="w-full rounded-md bg-lime-300/75" style={{ height: `${Math.max(week.completed ? 14 : 0, rate)}%` }} title={`${week.label}: ${week.completed}/${week.scheduled} completed`} /></div><span className="truncate text-[10px] text-zinc-500">{week.label}</span></div>;
          })}
        </div>
      ) : <p className="mt-5 text-sm text-zinc-500">Completed sessions will appear here as you train.</p>}
      <p className="mt-4 text-xs leading-5 text-zinc-500">Based on completed sessions and programme days that have already occurred. No streak scoring.</p>
    </Card>
  );
}
