import { Card } from "@/components/ui/card";

export type WeeklyWorkoutStatus =
  "completed" | "in-progress" | "scheduled" | "missed" | "rest" | "rescheduled";

export type WeeklyWorkout = {
  id: string;
  dayOfWeek: number;
  name: string;
  status: WeeklyWorkoutStatus;
  rescheduledNames?: string[];
};

type MuscleSummary = { name: string; directSets: number };

const statusLabel: Record<WeeklyWorkoutStatus, string> = {
  completed: "Completed",
  "in-progress": "In progress",
  scheduled: "Scheduled",
  missed: "Missed",
  rest: "Rest",
  rescheduled: "Rescheduled",
};

const statusStyle: Record<WeeklyWorkoutStatus, string> = {
  completed: "border-lime-300/25 bg-lime-300/10 text-lime-200",
  "in-progress": "border-sky-300/25 bg-sky-300/10 text-sky-100",
  scheduled: "border-white/10 bg-white/[0.04] text-zinc-300",
  missed: "border-orange-300/25 bg-orange-300/[0.09] text-orange-100",
  rest: "border-white/[0.06] bg-black/10 text-zinc-600",
  rescheduled: "border-sky-300/25 bg-sky-300/10 text-sky-100",
};

const dayLabel = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function WeeklyTrainingOverview({
  workouts,
  plannedWorkouts,
  completedWorkouts,
  directSets,
  loggedVolume,
}: {
  workouts: WeeklyWorkout[];
  plannedWorkouts: number;
  completedWorkouts: number;
  directSets: MuscleSummary[];
  loggedVolume: number;
}) {
  const completion = plannedWorkouts
    ? Math.round((completedWorkouts / plannedWorkouts) * 100)
    : 0;

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-bold tracking-[0.14em] text-zinc-500">
            THIS WEEK
          </p>
          <h2 className="mt-1 text-lg font-semibold">Training overview</h2>
        </div>
        <div className="text-right">
          <p className="text-xl font-semibold text-white">
            {completedWorkouts}{" "}
            <span className="text-zinc-500">/ {plannedWorkouts}</span>
          </p>
          <p className="text-xs text-zinc-500">
            workouts completed · {completion}%
          </p>
        </div>
      </div>
      <div className="mt-5 grid grid-cols-7 gap-1.5 sm:gap-2">
        {workouts
          .slice()
          .sort((a, b) => a.dayOfWeek - b.dayOfWeek)
          .map((workout) => (
            <div
              key={workout.id}
              className={`min-w-0 rounded-xl border px-1.5 py-2 text-center sm:px-2 ${statusStyle[workout.status]}`}
              title={`${dayLabel[workout.dayOfWeek]} — ${workout.name}: ${statusLabel[workout.status]}`}
            >
              <p className="text-[10px] font-bold uppercase tracking-wide opacity-70">
                {dayLabel[workout.dayOfWeek]}
              </p>
              <span className="mt-1 block truncate text-[11px] font-medium sm:text-xs">
                {workout.status === "rest"
                  ? "Rest"
                  : workout.status === "completed"
                    ? "Done"
                    : workout.status === "in-progress"
                      ? "Now"
                      : workout.status === "missed"
                        ? "Missed"
                        : workout.status === "rescheduled"
                          ? "Moved"
                          : "Plan"}
              </span>
            </div>
          ))}
      </div>
      <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-zinc-500">
        <span>
          <i className="mr-1 inline-block h-1.5 w-1.5 rounded-full bg-lime-300" />
          Completed
        </span>
        <span>
          <i className="mr-1 inline-block h-1.5 w-1.5 rounded-full bg-sky-300" />
          In progress
        </span>
        <span>
          <i className="mr-1 inline-block h-1.5 w-1.5 rounded-full bg-orange-200" />
          Missed
        </span>
        <span>
          <i className="mr-1 inline-block h-1.5 w-1.5 rounded-full bg-sky-200" />
          Rescheduled
        </span>
        <span>Scheduled workouts remain available on their calendar day.</span>
      </div>
      {workouts.some((workout) => workout.rescheduledNames?.length) ? (
        <div className="mt-3 space-y-1 text-xs text-sky-100">
          {workouts
            .filter((workout) => workout.rescheduledNames?.length)
            .map((workout) => (
              <p key={workout.id}>
                {dayLabel[workout.dayOfWeek]} · Rescheduled{" "}
                {workout.rescheduledNames!.join(", ")} completed.
              </p>
            ))}
        </div>
      ) : null}
      <div className="mt-5 border-t border-white/[0.07] pt-4">
        <div className="flex items-baseline justify-between gap-3">
          <p className="text-xs font-bold tracking-[0.12em] text-zinc-500">
            DIRECT SETS
          </p>
          {loggedVolume > 0 ? (
            <p className="text-xs text-zinc-500">
              {Math.round(loggedVolume).toLocaleString()} kg logged volume
            </p>
          ) : null}
        </div>
        {directSets.length ? (
          <div className="mt-3 flex flex-wrap gap-2">
            {directSets.map((muscle) => (
              <span
                key={muscle.name}
                className="rounded-lg border border-white/[0.08] bg-black/10 px-2.5 py-1.5 text-xs text-zinc-300"
              >
                <span className="font-semibold text-white">{muscle.name}</span>{" "}
                · {muscle.directSets} {muscle.directSets === 1 ? "set" : "sets"}
              </span>
            ))}
          </div>
        ) : (
          <p className="mt-3 text-sm text-zinc-500">
            Complete and log a workout this week to see direct muscle sets.
          </p>
        )}
      </div>
    </Card>
  );
}
