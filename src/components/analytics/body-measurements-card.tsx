"use client";

import { FormEvent, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { createClient } from "@/lib/supabase/client";
import { ProgressChart } from "./progress-chart";

const measurementFields = [
  { key: "waist", label: "Waist" },
  { key: "chest", label: "Chest" },
  { key: "shoulders", label: "Shoulders" },
  { key: "arm", label: "Arm" },
  { key: "thigh", label: "Thigh" },
  { key: "calf", label: "Calf" },
] as const;

type MeasurementKey = (typeof measurementFields)[number]["key"];
type MeasurementLog = { recorded_at: string } & Partial<
  Record<MeasurementKey, number | null>
>;
type MeasurementForm = Record<MeasurementKey, string>;

const emptyForm = (): MeasurementForm => ({
  waist: "",
  chest: "",
  shoulders: "",
  arm: "",
  thigh: "",
  calf: "",
});
const dateLabel = (value: string) =>
  new Intl.DateTimeFormat("en", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(new Date(value));

export function BodyMeasurementsCard({
  initialLogs,
}: {
  initialLogs: MeasurementLog[];
}) {
  const [logs, setLogs] = useState(initialLogs);
  const [values, setValues] = useState<MeasurementForm>(emptyForm);
  const [date, setDate] = useState("");
  const [selected, setSelected] = useState<MeasurementKey>("waist");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedField = measurementFields.find(
    (field) => field.key === selected,
  )!;
  const trendLogs = useMemo(
    () =>
      logs.filter(
        (log) => log[selected] !== null && log[selected] !== undefined,
      ),
    [logs, selected],
  );
  const latest = trendLogs.at(-1);
  const previous = trendLogs.length > 1 ? trendLogs.at(-2) : null;
  const latestValue = latest?.[selected];
  const previousValue = previous?.[selected];
  const change =
    typeof latestValue === "number" && typeof previousValue === "number"
      ? latestValue - previousValue
      : null;
  const points = trendLogs.map((log) => ({
    label: new Intl.DateTimeFormat("en", {
      month: "short",
      day: "numeric",
    }).format(new Date(log.recorded_at)),
    value: Number(log[selected]),
  }));

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const measurement = Object.fromEntries(
      measurementFields.map(({ key }) => {
        const raw = values[key].trim();
        if (!raw) return [key, null];
        const value = Number(raw);
        return [
          key,
          Number.isFinite(value) && value > 0 && value < 300
            ? value
            : Number.NaN,
        ];
      }),
    ) as Record<MeasurementKey, number | null>;

    if (
      Object.values(measurement).some(
        (value) => typeof value === "number" && !Number.isFinite(value),
      )
    )
      return setError("Enter measurements between 0 and 300 cm.");
    if (!Object.values(measurement).some((value) => value !== null))
      return setError("Add at least one measurement.");

    setSaving(true);
    setError(null);
    const supabase = createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();
    if (userError || !user) {
      setSaving(false);
      return setError("Your session has expired. Please log in again.");
    }

    const recordedAt = date
      ? new Date(`${date}T12:00:00`).toISOString()
      : new Date().toISOString();
    const { data, error: insertError } = await supabase
      .from("body_measurement_logs")
      .insert({ user_id: user.id, recorded_at: recordedAt, ...measurement })
      .select("recorded_at, waist, chest, shoulders, arm, thigh, calf")
      .single();
    setSaving(false);
    if (insertError)
      return setError("Could not save measurements. Please try again.");
    setLogs((current) =>
      [...current, data as MeasurementLog].sort(
        (a, b) =>
          new Date(a.recorded_at).getTime() - new Date(b.recorded_at).getTime(),
      ),
    );
    setValues(emptyForm());
    setDate("");
  }

  return (
    <Card className="lg:col-span-2">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold tracking-wide text-zinc-500">
            BODY MEASUREMENTS
          </p>
          <h2 className="mt-1 text-lg font-semibold">Circumference trends</h2>
          <p className="mt-1 text-sm text-zinc-500">
            Log centimetres alongside bodyweight for objective physique
            tracking.
          </p>
        </div>
        {typeof latestValue === "number" ? (
          <div className="text-right">
            <p className="text-xl font-semibold">{latestValue.toFixed(1)} cm</p>
            <p
              className={
                change === null
                  ? "text-xs text-zinc-500"
                  : change >= 0
                    ? "text-xs text-lime-300"
                    : "text-xs text-orange-200"
              }
            >
              {change === null
                ? `Latest ${selectedField.label.toLowerCase()}`
                : `${change >= 0 ? "+" : ""}${change.toFixed(1)} cm vs previous`}
            </p>
          </div>
        ) : null}
      </div>
      <div className="mt-5 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">
        {measurementFields.map((field) => (
          <button
            key={field.key}
            type="button"
            onClick={() => setSelected(field.key)}
            className={`shrink-0 rounded-lg border px-3 py-2 text-xs font-medium transition ${selected === field.key ? "border-lime-300/30 bg-lime-300/10 text-lime-100" : "border-white/[0.08] text-zinc-400 hover:text-white"}`}
          >
            {field.label}
          </button>
        ))}
      </div>
      <div className="mt-4">
        {points.length ? (
          <ProgressChart
            points={points}
            unit="cm"
            label={`${selectedField.label} measurement trend`}
          />
        ) : (
          <p className="flex min-h-40 items-center justify-center text-sm text-zinc-500">
            No {selectedField.label.toLowerCase()} measurements yet.
          </p>
        )}
      </div>
      <form onSubmit={save} className="mt-5 border-t border-white/[0.07] pt-5">
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs font-bold tracking-[0.12em] text-zinc-500">
            ADD CHECK-IN
          </p>
          <input
            aria-label="Measurement date"
            value={date}
            onChange={(event) => setDate(event.target.value)}
            type="date"
            className="h-9 rounded-lg border border-white/10 bg-black/20 px-2 text-xs text-white outline-none focus:border-lime-300/60"
          />
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
          {measurementFields.map((field) => (
            <label key={field.key} className="min-w-0">
              <span className="mb-1 block text-xs text-zinc-500">
                {field.label} (cm)
              </span>
              <input
                aria-label={`${field.label} in centimetres`}
                value={values[field.key]}
                onChange={(event) =>
                  setValues((current) => ({
                    ...current,
                    [field.key]: event.target.value,
                  }))
                }
                inputMode="decimal"
                type="number"
                min="0.1"
                max="299.9"
                step="0.1"
                placeholder="—"
                className="h-11 w-full min-w-0 rounded-xl border border-white/10 bg-black/20 px-3 text-sm text-white outline-none focus:border-lime-300/60"
              />
            </label>
          ))}
        </div>
        <div className="mt-3 flex items-center justify-between gap-3">
          <p className="text-xs text-zinc-500">
            Only enter the areas you measured today.
          </p>
          <Button type="submit" loading={saving}>
            Save
          </Button>
        </div>
        {error ? (
          <p role="alert" className="mt-2 text-xs text-red-300">
            {error}
          </p>
        ) : null}
      </form>
      {logs.length ? (
        <div className="mt-5 border-t border-white/[0.07] pt-4">
          <p className="text-xs font-bold tracking-[0.12em] text-zinc-500">
            RECENT CHECK-INS
          </p>
          <div className="mt-3 space-y-2">
            {logs
              .slice(-5)
              .reverse()
              .map((log) => {
                const entries = measurementFields
                  .filter((field) => typeof log[field.key] === "number")
                  .map(
                    (field) =>
                      `${field.label} ${Number(log[field.key]).toFixed(1)} cm`,
                  );
                return (
                  <div
                    key={`${log.recorded_at}-${entries.join("-")}`}
                    className="flex flex-col gap-1 rounded-xl border border-white/[0.06] bg-black/10 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <span className="text-xs text-zinc-500">
                      {dateLabel(log.recorded_at)}
                    </span>
                    <span className="text-xs text-zinc-300">
                      {entries.join(" · ")}
                    </span>
                  </div>
                );
              })}
          </div>
        </div>
      ) : null}
    </Card>
  );
}
