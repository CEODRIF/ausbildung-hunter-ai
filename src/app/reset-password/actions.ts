"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@/lib/auth-recovery";

const schema = z
  .object({
    password: z
      .string()
      .min(PASSWORD_MIN_LENGTH, "Use at least 8 characters.")
      .max(PASSWORD_MAX_LENGTH, "Password must be 128 characters or fewer."),
    confirmPassword: z.string().min(1, "Enter your password."),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords do not match.",
    path: ["confirmPassword"],
  });

export async function updatePassword(
  _previousState: { error?: string; success?: string },
  formData: FormData,
) {
  const parsed = schema.safeParse({
    password: formData.get("password"),
    confirmPassword: formData.get("confirmPassword"),
  });

  if (!parsed.success) {
    return {
      error:
        parsed.error.issues[0]?.message ?? "Check your details and try again.",
    };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return {
      error:
        "Your password reset session has expired. Please request a new reset link.",
    };
  }

  const { error } = await supabase.auth.updateUser({
    password: parsed.data.password,
  });

  if (error) {
    const lower = error.message.toLowerCase();
    if (
      lower.includes("same") ||
      lower.includes("different from the old password")
    ) {
      return {
        error:
          "Choose a new password that is different from your current password.",
      };
    }
    return {
      error: "Check your details and try again.",
    };
  }

  redirect("/dashboard?password_updated=1");
}
