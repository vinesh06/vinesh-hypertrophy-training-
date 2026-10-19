"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { RebuiltWorkoutEngine } from "./rebuilt-workout-engine";
import { MockV2WorkoutAdapter } from "@/lib/mock-v2-workout-adapter";
import { v2PreviewSlotPlans } from "@/lib/v2-programme-preview";

const weekdayLabels = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function MockV2WorkoutExperience() {
  const [adapter] = useState(() => new MockV2WorkoutAdapter());
  const [weekday, setWeekday] = useState(1);
  const [activeSlotId, setActiveSlotId] = useState<string | null>(null);
  const [engineEpoch, setEngineEpoch] = useState(0);
  const [message, setMessage] = useState<string | null>(null);
  const plan = v2PreviewSlotPlans.find((item) => item.slot.weekday === weekday) || null;
  const session = plan && activeSlotId === plan.slot.id ? adapter.sessionFor(plan.slot.id) : null;

  function startOrResume() {
    if (!plan) return;
    adapter.startOrResume(plan);
    setActiveSlotId(plan.slot.id);
    setEngineEpoch((value) => value + 1);
    setMessage("Mock session is stored only in this page’s memory.");
  }

  function selectWeekday(value: number) {
    setWeekday(value);
    setActiveSlotId(null);
    setMessage(null);
  }

  function reset() {
    adapter.reset();
    setActiveSlotId(null);
    setEngineEpoch((value) => value + 1);
    setMessage("All mock sessions and logs were cleared from page memory.");
  }

  return (
    <main className="mx-auto max-w-3xl space-y-5 pb-10">
      <Card className="border-amber-300/25 bg-amber-300/[0.07]">
        <p className="text-xs font-bold tracking-[0.15em] text-amber-100">LOCAL MOCK WORKOUT · NO SUPABASE</p>
        <p className="mt-2 text-sm leading-6 text-zinc-200">This is an in-memory test harness for the real workout engine. It does not authenticate, contact a network service, or create programme, session, set, preference, or history records.</p>
      </Card>

      <Card>
        <label className="block text-[10px] font-bold tracking-[0.14em] text-zinc-500">
          TEST WEEKDAY
          <select aria-label="Mock workout weekday" value={weekday} onChange={(event) => selectWeekday(Number(event.target.value))} className="mt-1 h-11 w-full rounded-xl border border-white/10 bg-black/20 px-3 text-sm text-white outline-none focus:border-lime-300/60">
            {weekdayLabels.map((label, value) => <option key={label} value={value}>{label}</option>)}
          </select>
        </label>
        {plan ? <div className="mt-4"><p className="text-sm font-semibold text-white">{weekdayLabels[weekday]} — {plan.slot.name}</p><p className="mt-1 text-sm text-zinc-400">{plan.slot.trainingIntent}</p><Button className="mt-3 w-full" onClick={startOrResume}>Start or resume mock {plan.slot.name}</Button></div> : <p className="mt-4 text-sm text-zinc-400">Rest day in the canonical V2 schedule. Select a training day to exercise the mock workout engine.</p>}
        <div className="mt-3 flex flex-wrap gap-2"><Button variant="secondary" onClick={() => setEngineEpoch((value) => value + 1)} disabled={!session}>Reload mock session</Button><Button variant="ghost" onClick={reset}>Reset all mock state</Button></div>
        {message ? <p role="status" className="mt-3 text-sm text-amber-100">{message}</p> : null}
      </Card>

      {session ? <RebuiltWorkoutEngine
        key={`${session.id}:${engineEpoch}`}
        title={`${plan?.slot.name || "Training"} · Mock`}
        exercises={session.exercises}
        initialLogs={session.logs}
        previousWorkingSets={{}}
        onSaveSet={async (sessionExerciseId, draft) => adapter.saveSet(sessionExerciseId, draft)}
        onSelectAlternative={async (sessionExerciseId, alternative) => adapter.substitute(sessionExerciseId, alternative)}
        onCompleteSession={async () => adapter.complete(session.id)}
      /> : null}
    </main>
  );
}
