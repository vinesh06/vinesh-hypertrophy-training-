import { PageHeader } from "@/components/ui/page-header";
import { createClient } from "@/lib/supabase/server";
import { ProfileSettings } from "@/components/app/profile-settings";
import type { AthleteProfile } from "@/components/app/profile-settings";

export default async function ProfilePage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const [{ data: profile }, { data: latestWeight }] = await Promise.all([
    supabase
      .from("profiles")
      .select("display_name, date_of_birth, sex, height_cm, training_experience, primary_goal, training_days_per_week")
      .eq("id", user.id)
      .maybeSingle(),
    supabase
      .from("bodyweight_logs")
      .select("weight, recorded_at")
      .order("recorded_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  const athlete = (profile || {
    display_name: null,
    date_of_birth: null,
    sex: null,
    height_cm: null,
    training_experience: null,
    primary_goal: null,
    training_days_per_week: null,
  }) as AthleteProfile;

  return (
    <div className="mx-auto max-w-3xl space-y-7">
      <PageHeader
        eyebrow="ATHLETE PROFILE"
        title={athlete.display_name ? athlete.display_name : "Your athlete profile"}
        description="Your personal baseline, current bodyweight, and training context."
      />
      <ProfileSettings
        userId={user.id}
        profile={athlete}
        email={user.email || ""}
        currentWeight={latestWeight ? Number(latestWeight.weight) : null}
        currentWeightRecordedAt={latestWeight?.recorded_at || null}
      />
    </div>
  );
}
