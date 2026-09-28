export type LoggedSet = {
  id?: string;
  workout_exercise_id: string;
  set_number: number;
  weight: number;
  reps: number;
  rir_actual: number | null;
};

export type PreviousSet = {
  set_number: number;
  weight: number;
  reps: number;
  rir_actual: number | null;
};

export type WorkoutExercise = {
  id: string;
  order_index: number;
  target_sets: number;
  rep_min: number;
  rep_max: number;
  rir_target: string | null;
  rest_seconds: number;
  intensity_technique: "LP" | "DS" | "RP" | null;
  intensity_note: string | null;
  notes: string | null;
  superset_group: string | null;
  progression_increment: number;
  default_working_weight: number | null;
  is_active: boolean;
  exercises: { name: string; category: string } | null;
};

export type WorkoutSession = { id: string; started_at: string; completed_at?: string | null };
export type SaveResult = { success: boolean; message?: string };
