import { notFound } from "next/navigation";
import { MockV2WorkoutExperience } from "@/components/workout/mock-v2-workout-experience";

export default function V2MockWorkoutPage() {
  if (process.env.NODE_ENV !== "development" || process.env.V2_MOCK_WORKOUT !== "1") notFound();
  return <MockV2WorkoutExperience />;
}
