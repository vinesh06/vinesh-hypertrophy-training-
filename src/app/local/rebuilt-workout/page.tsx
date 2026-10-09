import { notFound } from "next/navigation";
import { RebuiltWorkoutLocalDemo } from "@/components/workout/rebuilt-workout-local-demo";

export default function LocalRebuiltWorkoutPage() {
  // This fixture exists only while 0010 is unapplied. Production responds 404.
  if (process.env.NODE_ENV === "production") notFound();
  return <main className="min-h-screen bg-[#090b0f] px-4 py-8 text-white sm:px-6"><RebuiltWorkoutLocalDemo /></main>;
}
