"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/states";
import { ProgressBar } from "@/components/ui/progress-bar";
import { RestTimer } from "./rest-timer";
import { WorkoutComplete } from "./workout-complete";
import { WorkoutExerciseCard } from "./workout-exercise-card";
import type {
  LoggedSet,
  PreviousSet,
  SaveResult,
  WorkoutExercise,
  WorkoutSession,
} from "./types";
import { createClient } from "@/lib/supabase/client";

type PreviousMap = Record<string, PreviousSet[]>;
export function WorkoutEngine({
  programName,
  weekNumber,
  workoutDayId,
  workoutName,
  scheduledDayLabel,
  exercises,
  initialSession,
  initialLogs,
  previous,
  rescheduled = false,
}: {
  programName: string;
  weekNumber: number;
  workoutDayId: string;
  workoutName: string;
  scheduledDayLabel: string;
  exercises: WorkoutExercise[];
  initialSession: WorkoutSession | null;
  initialLogs: LoggedSet[];
  previous: PreviousMap;
  rescheduled?: boolean;
}) {
  const router = useRouter();
  const [session, setSession] = useState<WorkoutSession | null>(initialSession);
  const [logs, setLogs] = useState<LoggedSet[]>(initialLogs);
  const [timer, setTimer] = useState<{ label: string; seconds: number } | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const totalSets = exercises.reduce(
    (total, exercise) => total + exercise.target_sets,
    0,
  );
  const completedExercises = useMemo(
    () =>
      exercises.filter(
        (exercise) =>
          logs.filter((set) => set.workout_exercise_id === exercise.id)
            .length >= exercise.target_sets,
      ).length,
    [exercises, logs],
  );
  const allComplete =
    exercises.length > 0 && completedExercises === exercises.length;
  async function startOrResume() {
    setError(null);
    setStarting(true);
    try {
      const { data, error: sessionError } = await createClient().rpc(
        "start_or_resume_workout",
        { p_workout_day_id: workoutDayId, p_week_number: weekNumber },
      );
      if (sessionError) throw sessionError;
      const item = Array.isArray(data) ? data[0] : data;
      if (!item?.id) throw new Error("Could not create your workout session.");
      setSession({ id: item.id, started_at: item.started_at });
    } catch {
      setError(
        "Workout could not be started. Check your connection and try again.",
      );
    } finally {
      setStarting(false);
    }
  }
  async function saveSet(
    exerciseId: string,
    setNumber: number,
    value: { weight: number; reps: number; rir: number | null },
  ): Promise<SaveResult> {
    if (!session)
      return {
        success: false,
        message: "Start your workout before logging sets.",
      };
    setError(null);
    try {
      const { data, error: saveError } = await createClient()
        .from("set_logs")
        .upsert(
          {
            workout_session_id: session.id,
            workout_exercise_id: exerciseId,
            set_number: setNumber,
            weight: value.weight,
            reps: value.reps,
            rir_actual: value.rir,
          },
          { onConflict: "workout_session_id,workout_exercise_id,set_number" },
        )
        .select("id, workout_exercise_id, set_number, weight, reps, rir_actual")
        .single();
      if (saveError) throw saveError;
      const saved = data as LoggedSet;
      setLogs((current) => [
        ...current.filter(
          (set) =>
            !(
              set.workout_exercise_id === exerciseId &&
              set.set_number === setNumber
            ),
        ),
        saved,
      ]);
      const exercise = exercises.find((item) => item.id === exerciseId);
      if (exercise)
        setTimer({
          label: exercise.exercises?.name || "Rest",
          seconds: exercise.rest_seconds,
        });
      return { success: true };
    } catch {
      return {
        success: false,
        message:
          "Set could not be saved. Your entries are still here — retry when connected.",
      };
    }
  }
  async function finish() {
    if (!session || !allComplete) return;
    setFinishing(true);
    setError(null);
    const { error: finishError } = await createClient()
      .from("workout_sessions")
      .update({ completed_at: new Date().toISOString() })
      .eq("id", session.id);
    setFinishing(false);
    if (finishError)
      return setError(
        "Workout completion could not be saved. Please try again.",
      );
    setSession({ ...session, completed_at: new Date().toISOString() });
    setTimer(null);
  }
  if (session?.completed_at)
    return (
      <WorkoutComplete
        session={session}
        workoutName={workoutName}
        exercises={exercises}
        logs={logs}
        onReturn={() => router.push("/app")}
      />
    );
  if (!exercises.length)
    return (
      <EmptyState
        title="No exercises found"
        description="This workout day has no prescribed exercises yet."
      />
    );
  return (
    <div className="mx-auto max-w-3xl space-y-5 pb-10">
      <Card className="sticky top-3 z-20 border-white/[0.12] bg-[#11151b]/95 p-4 backdrop-blur">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[10px] font-bold tracking-[0.17em] text-lime-300">
              WEEK {weekNumber} · {programName.toUpperCase()}
            </p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight">
              {workoutName}
            </h1>
            <p className="mt-1 text-sm text-zinc-500">
              {rescheduled
                ? `Training today · originally scheduled ${scheduledDayLabel}`
                : scheduledDayLabel}
              {" · "}
              {exercises.length} exercises · {completedExercises}/{exercises.length} complete
            </p>
            {rescheduled ? (
              <p className="mt-2 text-xs font-semibold tracking-wide text-sky-100">
                RESCHEDULED · PROGRAMME IDENTITY PRESERVED
              </p>
            ) : null}
          </div>
          {session ? (
            <span className="rounded-full border border-lime-300/15 bg-lime-300/10 px-2.5 py-1 text-[10px] font-bold text-lime-200">
              IN PROGRESS
            </span>
          ) : null}
        </div>
        <div className="mt-4">
          <ProgressBar
            value={(logs.length / totalSets) * 100}
            label={logs.length + " / " + totalSets + " working sets"}
          />
        </div>
        {!session ? (
          <Button
            loading={starting}
            onClick={startOrResume}
            className="mt-4 w-full"
          >
            Start Workout
          </Button>
        ) : null}
      </Card>
      {error ? (
        <p
          role="alert"
          className="rounded-xl border border-red-400/20 bg-red-400/10 px-3 py-3 text-sm text-red-200"
        >
          {error}
        </p>
      ) : null}
      {exercises.map((exercise) => (
        <WorkoutExerciseCard
          key={exercise.id}
          exercise={exercise}
          loggedSets={logs.filter(
            (set) => set.workout_exercise_id === exercise.id,
          )}
          previousSets={previous[exercise.id]}
          sessionActive={Boolean(session)}
          onSaveSet={saveSet}
        />
      ))}
      <Card className="text-center">
        <p className="text-xs font-bold tracking-[0.15em] text-zinc-500">
          WORKOUT PROGRESS
        </p>
        <p className="mt-2 text-xl font-semibold">
          {completedExercises} / {exercises.length} exercises complete
        </p>
        {allComplete ? (
          <Button
            loading={finishing}
            onClick={finish}
            className="mt-4 w-full sm:w-auto"
          >
            Finish Workout
          </Button>
        ) : (
          <p className="mt-2 text-sm text-zinc-500">
            Complete every prescribed set to finish this workout.
          </p>
        )}
      </Card>
      {timer ? (
        <RestTimer
          key={timer.label + timer.seconds + logs.length}
          timer={timer}
          onClear={() => setTimer(null)}
        />
      ) : null}
    </div>
  );
}
