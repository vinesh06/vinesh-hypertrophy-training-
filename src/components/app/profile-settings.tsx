"use client";

import Link from "next/link";
import { FormEvent, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { createClient } from "@/lib/supabase/client";

export type AthleteProfile = {
  display_name: string | null;
  date_of_birth: string | null;
  sex: string | null;
  height_cm: number | null;
  training_experience: string | null;
  primary_goal: string | null;
  training_days_per_week: number | null;
};

const selectClass = "mt-2 h-12 w-full rounded-xl border border-white/10 bg-black/20 px-3 text-white outline-none transition focus:border-lime-300/60 focus:ring-2 focus:ring-lime-300/10";

function ageFromDateOfBirth(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) return null;
  const today = new Date();
  let age = today.getFullYear() - year;
  if (today.getMonth() + 1 < month || (today.getMonth() + 1 === month && today.getDate() < day)) age -= 1;
  return age >= 0 && age < 130 ? age : null;
}

function dateIsInFuture(value: string) {
  const today = new Date();
  const todayKey = [today.getFullYear(), String(today.getMonth() + 1).padStart(2, "0"), String(today.getDate()).padStart(2, "0")].join("-");
  return value > todayKey;
}

function localTodayKey() {
  const today = new Date();
  return [today.getFullYear(), String(today.getMonth() + 1).padStart(2, "0"), String(today.getDate()).padStart(2, "0")].join("-");
}

export function ProfileSettings({ userId, profile, email, currentWeight, currentWeightRecordedAt }: { userId: string; profile: AthleteProfile; email: string; currentWeight: number | null; currentWeightRecordedAt: string | null }) {
  const router = useRouter();
  const [name, setName] = useState(profile.display_name || "");
  const [dateOfBirth, setDateOfBirth] = useState(profile.date_of_birth || "");
  const [sex, setSex] = useState(profile.sex || "");
  const [heightCm, setHeightCm] = useState(profile.height_cm ? String(profile.height_cm) : "");
  const [experience, setExperience] = useState(profile.training_experience || "");
  const [goal, setGoal] = useState(profile.primary_goal || "hypertrophy");
  const [trainingDays, setTrainingDays] = useState(profile.training_days_per_week ? String(profile.training_days_per_week) : "");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const age = useMemo(() => ageFromDateOfBirth(dateOfBirth), [dateOfBirth]);
  const bmi = useMemo(() => {
    const height = Number(heightCm);
    if (!currentWeight || !Number.isFinite(height) || height <= 0) return null;
    return currentWeight / (height / 100) ** 2;
  }, [currentWeight, heightCm]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const displayName = name.trim();
    const height = heightCm.trim() ? Number(heightCm) : null;
    const days = trainingDays ? Number(trainingDays) : null;
    if (!displayName || displayName.length > 80) return setMessage("Use a display name between 1 and 80 characters.");
    if (dateOfBirth && dateIsInFuture(dateOfBirth)) return setMessage("Date of birth cannot be in the future.");
    if (dateOfBirth && age === null) return setMessage("Enter a valid date of birth.");
    if (height !== null && (!Number.isFinite(height) || height < 80 || height > 272)) return setMessage("Enter a height between 80 and 272 cm.");
    if (days !== null && (!Number.isInteger(days) || days < 1 || days > 7)) return setMessage("Choose between 1 and 7 typical training days.");
    setSaving(true); setMessage(null);
    const { error } = await createClient().from("profiles").update({ display_name: displayName, date_of_birth: dateOfBirth || null, sex: sex || null, height_cm: height, training_experience: experience || null, primary_goal: goal || null, training_days_per_week: days }).eq("id", userId);
    setSaving(false);
    if (error) return setMessage("Could not save your athlete profile. Please try again.");
    setMessage("Athlete profile saved."); router.refresh();
  }

  async function signOut() { await createClient().auth.signOut(); router.replace("/login"); router.refresh(); }

  return <form onSubmit={save} className="space-y-5">
    <Card><p className="text-xs font-bold tracking-[0.14em] text-lime-300">ATHLETE</p><h2 className="mt-1 text-lg font-semibold">Your baseline</h2><div className="mt-5 grid gap-4 sm:grid-cols-2"><Input label="Display name" value={name} onChange={(event) => setName(event.target.value)} maxLength={80} required /><label className="block"><span className="text-sm font-medium text-zinc-300">Date of birth</span><input value={dateOfBirth} onChange={(event) => setDateOfBirth(event.target.value)} type="date" max={localTodayKey()} className={selectClass} /><span className="mt-2 block text-xs text-zinc-500">{age === null ? "Used to calculate your age." : `${age} years old`}</span></label><label className="block"><span className="text-sm font-medium text-zinc-300">Sex</span><select value={sex} onChange={(event) => setSex(event.target.value)} className={selectClass}><option value="">Prefer not to specify</option><option value="male">Male</option><option value="female">Female</option><option value="prefer_not_to_say">Prefer not to say</option></select></label></div></Card>
    <Card><p className="text-xs font-bold tracking-[0.14em] text-lime-300">PHYSICAL</p><h2 className="mt-1 text-lg font-semibold">Current markers</h2><div className="mt-5 grid gap-4 sm:grid-cols-3"><Input label="Height (cm)" value={heightCm} onChange={(event) => setHeightCm(event.target.value)} inputMode="decimal" type="number" min="80" max="272" step="0.1" placeholder="e.g. 178" /><div><p className="text-sm font-medium text-zinc-300">Current bodyweight</p><p className="mt-2 flex h-12 items-center rounded-xl border border-white/10 bg-black/20 px-3 text-sm text-white">{currentWeight === null ? "No check-in yet" : `${currentWeight.toFixed(1)} kg`}</p><Link href="/app/progress" className="mt-2 inline-block text-xs font-medium text-lime-200 hover:text-lime-100">{currentWeightRecordedAt ? "View weight history →" : "Log bodyweight →"}</Link></div><div><p className="text-sm font-medium text-zinc-300">BMI</p><p className="mt-2 flex h-12 items-center rounded-xl border border-white/10 bg-black/20 px-3 text-sm text-white">{bmi === null ? "Add height and weight" : bmi.toFixed(1)}</p><p className="mt-2 text-xs leading-5 text-zinc-500">A general metric, not a measure of body composition or performance.</p></div></div></Card>
    <Card><p className="text-xs font-bold tracking-[0.14em] text-lime-300">TRAINING</p><h2 className="mt-1 text-lg font-semibold">How you train</h2><div className="mt-5 grid gap-4 sm:grid-cols-3"><label className="block"><span className="text-sm font-medium text-zinc-300">Experience</span><select value={experience} onChange={(event) => setExperience(event.target.value)} className={selectClass}><option value="">Select experience</option><option value="beginner">Beginner</option><option value="intermediate">Intermediate</option><option value="advanced">Advanced</option></select></label><label className="block"><span className="text-sm font-medium text-zinc-300">Primary goal</span><select value={goal} onChange={(event) => setGoal(event.target.value)} className={selectClass}><option value="hypertrophy">Hypertrophy</option><option value="strength">Strength</option><option value="fat_loss">Fat loss</option><option value="recomposition">Recomposition</option><option value="general_fitness">General fitness</option></select></label><label className="block"><span className="text-sm font-medium text-zinc-300">Typical training days</span><select value={trainingDays} onChange={(event) => setTrainingDays(event.target.value)} className={selectClass}><option value="">Select days</option>{[1, 2, 3, 4, 5, 6, 7].map((day) => <option key={day} value={day}>{day} {day === 1 ? "day" : "days"} / week</option>)}</select></label></div></Card>
    {message ? <p role="status" className="px-1 text-sm text-zinc-300">{message}</p> : null}<Button type="submit" loading={saving} className="w-full sm:w-auto">Save athlete profile</Button>
    <Card><p className="text-xs font-bold tracking-[0.14em] text-zinc-500">ACCOUNT</p><p className="mt-3 text-sm font-medium text-zinc-300">Email</p><p className="mt-1 break-all text-sm text-zinc-500">{email}</p><Button variant="danger" type="button" onClick={signOut} className="mt-5">Log out</Button></Card>
  </form>;
}
