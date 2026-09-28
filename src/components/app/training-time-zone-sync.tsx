"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { persistTrainingTimeZone } from "@/lib/training-calendar";

export function TrainingTimeZoneSync() {
  const router = useRouter();

  useEffect(() => {
    if (persistTrainingTimeZone()) router.refresh();
  }, [router]);

  return null;
}
