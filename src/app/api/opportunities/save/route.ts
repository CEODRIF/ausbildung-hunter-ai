import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUserAndProfile } from "@/lib/auth";
import {
  OpportunityCapacityError,
  OpportunityNotFoundError,
  OpportunityProviderError,
  listSavedOpportunities,
  removeSavedOpportunity,
  saveOpportunityFromKey,
  updateSavedOpportunityNotes,
} from "@/lib/opportunities/saved";
import { checkRateLimit, tooManyRequests } from "@/lib/rate-limit";

/**
 * Save contract: the client submits only the opportunity key (and optional
 * notes). All opportunity data is re-derived server-side from the source.
 * Extra fields sent by the client are stripped by the schema — company,
 * title, URL, salary, match score etc. are never trusted.
 */
const saveBodySchema = z
  .object({
    opportunityKey: z.string().min(3).max(200),
    notes: z.string().trim().max(500).nullish(),
  })
  .strict();

const notesBodySchema = z
  .object({
    opportunityKey: z.string().min(3).max(200),
    notes: z.string().trim().max(500),
  })
  .strict();

function errorResponse(error: unknown) {
  if (error instanceof OpportunityNotFoundError)
    return NextResponse.json({ error: error.message }, { status: 404 });
  if (error instanceof OpportunityCapacityError)
    return NextResponse.json(
      { error: error.message, code: "capacity_reached" },
      { status: 403 },
    );
  if (error instanceof OpportunityProviderError)
    return NextResponse.json({ error: error.message }, { status: 502 });
  return NextResponse.json(
    { error: "Request failed." },
    { status: 500 },
  );
}

async function activeSessionUser() {
  const { user, profile } = await getCurrentUserAndProfile();
  if (!user || !profile || profile.account_status !== "active") return null;
  return user;
}

export async function GET() {
  const user = await activeSessionUser();
  if (!user)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const saved = await listSavedOpportunities(user.id);
    return NextResponse.json({ saved });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  const user = await activeSessionUser();
  if (!user)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  // Every save re-resolves the offer from the shared BA upstream.
  const limited = await checkRateLimit("opportunity_save", user.id);
  if (!limited.allowed) return tooManyRequests(limited);
  let body;
  try {
    body = saveBodySchema.parse(await request.json());
  } catch {
    return NextResponse.json(
      { error: "Invalid save request." },
      { status: 400 },
    );
  }
  try {
    const saved = await saveOpportunityFromKey(
      user.id,
      body.opportunityKey,
      body.notes ?? undefined,
    );
    return NextResponse.json({ saved });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PATCH(request: Request) {
  const user = await activeSessionUser();
  if (!user)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  let body;
  try {
    body = notesBodySchema.parse(await request.json());
  } catch {
    return NextResponse.json(
      { error: "Invalid notes request." },
      { status: 400 },
    );
  }
  try {
    await updateSavedOpportunityNotes(user.id, body.opportunityKey, body.notes);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(request: Request) {
  const user = await activeSessionUser();
  if (!user)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  let body;
  try {
    body = z
      .object({ opportunityKey: z.string().min(3).max(200) })
      .strict()
      .parse(await request.json());
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  try {
    await removeSavedOpportunity(user.id, body.opportunityKey);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
