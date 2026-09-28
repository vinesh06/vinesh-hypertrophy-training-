/** Regenerate with `supabase gen types typescript` after linking a project. */
export type IntensityTechnique = "LP" | "DS" | "RP";

export type Program = { id: string; user_id: string; name: string; duration_weeks: number; created_at: string };
export type WorkoutExercise = {
  id: string; workout_day_id: string; exercise_id: string; order_index: number;
  target_sets: number; rep_min: number; rep_max: number; rir_target: string | null;
  rest_seconds: number; intensity_technique: IntensityTechnique | null;
  progression_increment: number; default_working_weight: number | null;
};
