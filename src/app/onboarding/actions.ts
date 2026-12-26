"use server";

import { redirect } from "next/navigation";
import { isSessionProfileActive } from "@/lib/auth";
import { activateTrial } from "@/lib/billing/trial";
import { createClient } from "@/lib/supabase/server";

export async function saveGoal(
  _previousState: { error?: string },
  formData: FormData,
) {
  const goal = String(formData.get("goal") ?? "");
  if (goal !== "ausbildung" && goal !== "arbeit")
    return { error: "Choose Ausbildung or Arbeit to continue." };
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !(await isSessionProfileActive(supabase, user.id)))
    return { error: "Your session expired. Please sign in again." };
  const { error } = await supabase
    .from("profiles")
    .update({ selected_goal: goal })
    .eq("id", user.id);
  if (error)
    return { error: "We could not save your choice. Please try again." };
  // Automatically activate Free unlimited for new users (idempotent; never
  // downgrades an admin-assigned or paid plan).
  await activateTrial(user.id).catch(() => undefined);
  redirect("/dashboard");
}
