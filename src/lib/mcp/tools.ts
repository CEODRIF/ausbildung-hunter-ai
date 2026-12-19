import "server-only";

import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  checkFeature,
  completeFeatureOp,
  releaseFeatureOp,
  reserveFeatureOp,
} from "@/lib/billing/entitlement-service";
import { getEntitlements } from "@/lib/billing/entitlements";
import {
  getOpportunityDetails,
  resolveOpportunityCached,
  searchOpportunities,
} from "@/lib/opportunities/search";
import { parseSearchRouteParams } from "@/lib/opportunities/search-route-params";
import {
  listSavedOpportunities,
  removeSavedOpportunity,
  saveOpportunityFromKey,
  updateSavedOpportunityNotes,
} from "@/lib/opportunities/saved";
import { buildQuickAddPayload } from "@/lib/auto-bewerb/ad-preprocess";
import {
  addAutoBewerbCompanyFromOpportunity,
  cancelAutoBewerbBatch,
  createAutoBewerbBatch,
  createAutoBewerbCompany,
  deleteAutoBewerbCompaniesBatch,
  getAutoBewerbCompany,
  getAutoBewerbEmailSettings,
  getAutoBewerbLiveSendStatus,
  getAutoBewerbProfile,
  getAutoBewerbProfilePhotoRef,
  getAutoBewerbWorkspace,
  saveAutoBewerbDocument,
  saveAutoBewerbEmailSettings,
  updateAutoBewerbCompany,
  upsertManualAutoBewerbProfile,
  type AutoBewerbScheduleInput,
} from "@/lib/auto-bewerb/engine";
import {
  AUTO_BEWERB_COMPANY_LIMIT,
  AUTO_BEWERB_EMAIL_DEFAULT_BODY,
  AUTO_BEWERB_EMAIL_DEFAULT_SUBJECT,
  autoBewerbLetterSchema,
  isValidEmail,
  resolveAutoBewerbRecipient,
  type AdExtract,
} from "@/lib/auto-bewerb/schema";
import {
  createEmptyManualProfile,
  validateManualProfile,
} from "@/lib/auto-bewerb/manual-profile";
import { mergeTailoredCvDocument } from "@/lib/auto-bewerb/tailored-cv";
import { collectAddableSkillTerms } from "@/lib/auto-bewerb/cv-verification";
import { enforceSafeUserPacingMode } from "@/lib/auto-bewerb/deliverability";
import { scheduleAutoBewerbBackgroundDrain } from "@/lib/auto-bewerb/background-drain";
import { verifyRecipientsDeliverability } from "@/lib/auto-bewerb/mx-check";
import { importCandidateProfileToCv, resolveCvTemplateId } from "@/lib/templates/cv";
import { formatProfileForPrompt } from "@/lib/templates/cover-letter";
import { sanitizeEmailHtml } from "@/lib/application-drafts";
import { checkRateLimit } from "@/lib/rate-limit";
import { hasMcpScope, type AuthenticatedMcpUser, type McpScope } from "./tokens";

export interface McpToolDefinition {
  name: string;
  title: string;
  description: string;
  scope: McpScope;
  annotations: {
    readOnlyHint: boolean;
    destructiveHint: boolean;
    idempotentHint: boolean;
    openWorldHint?: boolean;
  };
  inputSchema: Record<string, unknown>;
}

export interface McpToolCallResult {
  content: Array<{ type: "text"; text: string }>;
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
}

export interface McpResourceDefinition {
  uri: string;
  name: string;
  description: string;
  mimeType: string;
}

export interface McpPromptDefinition {
  name: string;
  description: string;
  arguments?: Array<{ name: string; description: string; required?: boolean }>;
}

function okResult(data: Record<string, unknown>, summary?: string): McpToolCallResult {
  const text = summary ? `${summary}\n\n${JSON.stringify(data, null, 2)}` : JSON.stringify(data, null, 2);
  return {
    content: [{ type: "text", text }],
    structuredContent: data,
  };
}

function errResult(code: string, message: string, details?: Record<string, unknown>): McpToolCallResult {
  const payload = { ok: false, code, message, ...(details ?? {}) };
  return {
    content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
    structuredContent: payload,
    isError: true,
  };
}

function plainOrHtmlToSanitizedHtml(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return "";
  if (/<[a-z][\s\/>]/i.test(trimmed)) {
    return sanitizeEmailHtml(trimmed);
  }
  const esc = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const html = trimmed
    .split(/\n{2,}/)
    .map((p) => `<p>${esc(p.trim()).replace(/\n/g, "<br>")}</p>`)
    .filter(Boolean)
    .join("\n");
  return sanitizeEmailHtml(html);
}

export const MCP_TOOLS: readonly McpToolDefinition[] = [
  {
    name: "get_account_overview",
    title: "Get Account Overview & Quotas",
    description:
      "Returns the signed-in user's account details, active plan, remaining daily quotas, connected email accounts (Gmail/Outlook), and quick counts of saved opportunities and Auto-Bewerb companies.",
    scope: "read",
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "get_candidate_profile",
    title: "Get Candidate CV Profile",
    description:
      "Reads the user's saved German candidate CV profile (from Bewerbung Scanner / Auto-Bewerb Step 1) together with a completeness check showing any missing mandatory fields.",
    scope: "read",
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "update_candidate_profile",
    title: "Update Candidate CV Profile",
    description:
      "Updates fields of the user's German candidate CV profile (personal details, target role, summary, experience, education, skills, languages) and syncs them directly into Auto-Bewerb Step 1.",
    scope: "write",
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    inputSchema: {
      type: "object",
      properties: {
        full_name: { type: "string", description: "Full name of the applicant." },
        professional_title: { type: "string", description: "Target role / Ausbildungsberuf." },
        gender: { type: "string", enum: ["male", "female"], description: "Applicant gender for German grammar." },
        email: { type: "string", description: "Contact email address." },
        phone: { type: "string", description: "Contact phone number." },
        location: { type: "string", description: "Current city/country (e.g. Casablanca, Marokko or Berlin)." },
        nationality: { type: "string", description: "Nationality." },
        date_of_birth: { type: "string", description: "Date of birth (e.g. 15.04.2002)." },
        driving_license: { type: "string", description: "Driving license class (e.g. Klasse B or Kein Führerschein)." },
        goal: { type: "string", enum: ["ausbildung", "arbeit", "praktikum"] },
        summary: { type: "string", description: "Short German professional profile summary." },
        technical_skills: { type: "array", items: { type: "string" } },
        soft_skills: { type: "array", items: { type: "string" } },
        languages: {
          type: "array",
          items: {
            type: "object",
            properties: {
              language: { type: "string" },
              level: { type: "string" },
            },
            required: ["language"],
          },
        },
        education: {
          type: "array",
          items: {
            type: "object",
            properties: {
              degree: { type: "string" },
              school: { type: "string" },
              field_of_study: { type: "string" },
              location: { type: "string" },
              start_date: { type: "string" },
              graduation_year: { type: "string" },
            },
          },
        },
        experience: {
          type: "array",
          items: {
            type: "object",
            properties: {
              job_title: { type: "string" },
              company: { type: "string" },
              location: { type: "string" },
              start_date: { type: "string" },
              end_date: { type: "string" },
              responsibilities: { type: "array", items: { type: "string" } },
            },
            required: ["job_title"],
          },
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "search_opportunities",
    title: "Search German Ausbildung & Job Offers",
    description:
      "Searches real German Ausbildung, Arbeit, and Praktikum offers via AusbildungsWeg's live multi-source engine (Bundesagentur für Arbeit + German portals), returning verified listings, contact emails when available, and match scores. Consumes 1 daily opportunity_search unit.",
    scope: "read",
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    inputSchema: {
      type: "object",
      properties: {
        goal: {
          type: "string",
          enum: ["ausbildung", "arbeit", "praktikum"],
          description: "Offer category (default: ausbildung).",
        },
        keyword: { type: "string", description: "Occupation, job title, or keyword (e.g. Pflegefachmann, Fachinformatiker)." },
        location: { type: "string", description: "City or postal code in Germany (e.g. Berlin, München)." },
        radius: { type: "integer", minimum: 5, maximum: 200, description: "Search radius in km around location." },
        emailOnly: { type: "boolean", description: "When true, filter to offers that expose a verified application email." },
        sort: { type: "string", enum: ["relevance", "newest", "oldest", "salary", "distance", "match"] },
        match: { type: "boolean", description: "Compute personalized match scores against the user's CV profile." },
        page: { type: "integer", minimum: 1, maximum: 50 },
        pageSize: { type: "integer", minimum: 1, maximum: 25 },
      },
      additionalProperties: false,
    },
  },
  {
    name: "get_opportunity_details",
    title: "Get Opportunity Details",
    description:
      "Fetches full details (description, requirements, application email, company info, deadline, and match score) for a specific opportunityKey returned by search_opportunities.",
    scope: "read",
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    inputSchema: {
      type: "object",
      properties: {
        opportunityKey: { type: "string", minLength: 3, maxLength: 200 },
      },
      required: ["opportunityKey"],
      additionalProperties: false,
    },
  },
  {
    name: "list_saved_opportunities",
    title: "List Saved Opportunities",
    description: "Lists all opportunities saved in the user's account, including notes and match snapshots.",
    scope: "read",
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "save_opportunity",
    title: "Save Opportunity",
    description: "Saves an opportunity by its opportunityKey into the user's Saved Opportunities list (enforces plan capacity).",
    scope: "write",
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    inputSchema: {
      type: "object",
      properties: {
        opportunityKey: { type: "string", minLength: 3, maxLength: 200 },
        notes: { type: "string", maxLength: 500 },
      },
      required: ["opportunityKey"],
      additionalProperties: false,
    },
  },
  {
    name: "update_saved_opportunity_notes",
    title: "Update Saved Opportunity Notes",
    description: "Updates the personal notes attached to a saved opportunity.",
    scope: "write",
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    inputSchema: {
      type: "object",
      properties: {
        opportunityKey: { type: "string", minLength: 3, maxLength: 200 },
        notes: { type: "string", maxLength: 500 },
      },
      required: ["opportunityKey", "notes"],
      additionalProperties: false,
    },
  },
  {
    name: "remove_saved_opportunity",
    title: "Remove Saved Opportunity",
    description: "Removes an opportunity from the user's Saved Opportunities list.",
    scope: "write",
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    inputSchema: {
      type: "object",
      properties: {
        opportunityKey: { type: "string", minLength: 3, maxLength: 200 },
      },
      required: ["opportunityKey"],
      additionalProperties: false,
    },
  },
  {
    name: "get_auto_bewerb_workspace",
    title: "Get Auto-Bewerb Workspace",
    description:
      "Returns the full state of the user's Auto-Bewerb application center: profile readiness, capacity (reserved/100), active companies with CV/letter/recipient status, supporting documents library, Step 6 email settings, connected email accounts, and live send stats.",
    scope: "read",
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "add_company_from_opportunity",
    title: "Add Opportunity to Auto-Bewerb",
    description:
      "Imports a real opportunity (by opportunityKey) directly into Auto-Bewerb Step 2. Enforces the email-only rule, deduplication, and 100-company global cap.",
    scope: "write",
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    inputSchema: {
      type: "object",
      properties: {
        opportunityKey: { type: "string", minLength: 3, maxLength: 200 },
      },
      required: ["opportunityKey"],
      additionalProperties: false,
    },
  },
  {
    name: "add_company_manual",
    title: "Add Company Manually to Auto-Bewerb",
    description:
      "Adds a target company directly into Auto-Bewerb Step 2 with its company name, job title, verified application email, and optional contact person, location, start date, deadline, or full job ad text.",
    scope: "write",
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    inputSchema: {
      type: "object",
      properties: {
        company: { type: "string", minLength: 2, maxLength: 160 },
        jobTitle: { type: "string", minLength: 2, maxLength: 200 },
        applicationEmail: { type: "string", description: "Valid recipient email address." },
        location: { type: "string", maxLength: 160 },
        contactPerson: { type: "string", maxLength: 120 },
        startDate: { type: "string", maxLength: 80 },
        applicationDeadline: { type: "string", maxLength: 80 },
        adText: { type: "string", maxLength: 20000, description: "Optional full job advertisement text." },
      },
      required: ["company", "jobTitle", "applicationEmail"],
      additionalProperties: false,
    },
  },
  {
    name: "update_company",
    title: "Update Company in Auto-Bewerb",
    description:
      "Updates an unlocked company's name, job title, recipient email, contact person, location, or deadline in Auto-Bewerb Step 2.",
    scope: "write",
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    inputSchema: {
      type: "object",
      properties: {
        companyId: { type: "string", minLength: 4, maxLength: 80 },
        company: { type: "string", maxLength: 160 },
        jobTitle: { type: "string", maxLength: 200 },
        applicationEmail: { type: "string", maxLength: 320 },
        contactPerson: { type: "string", maxLength: 120 },
        location: { type: "string", maxLength: 160 },
        applicationDeadline: { type: "string", maxLength: 80 },
      },
      required: ["companyId"],
      additionalProperties: false,
    },
  },
  {
    name: "delete_companies",
    title: "Delete Companies from Auto-Bewerb",
    description:
      "Deletes one or more unlocked companies from Auto-Bewerb Step 2. Scheduled or currently sending companies are automatically protected.",
    scope: "write",
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    inputSchema: {
      type: "object",
      properties: {
        companyIds: {
          type: "array",
          items: { type: "string", minLength: 4, maxLength: 80 },
          minItems: 1,
          maxItems: 100,
        },
      },
      required: ["companyIds"],
      additionalProperties: false,
    },
  },
  {
    name: "save_tailored_cv",
    title: "Save Tailored German CV for a Company (Step 4)",
    description:
      "Creates and saves a tailored, PDF-ready German Lebenslauf (Step 4) for a specific company in Auto-Bewerb. Uses the user's verified Step 1 CV profile + uploaded photo as the authoritative base, and safely grounds the tailored German summary (PROFIL), ordered skills, and interests so no fabricated facts enter the CV.",
    scope: "write",
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    inputSchema: {
      type: "object",
      properties: {
        companyId: { type: "string", minLength: 4, maxLength: 80 },
        summary: { type: "string", minLength: 20, maxLength: 1000, description: "Tailored German PROFIL paragraph grounded in the user's real profile." },
        skills: { type: "array", items: { type: "string" }, description: "Relevance-ordered skills grounded in the user's profile." },
        interests: { type: "array", items: { type: "string" }, description: "Optional interests/hobbies." },
        templateId: {
          type: "string",
          enum: ["classic-serif", "executive-slate", "band-serif", "navy-photo", "band-photo", "mint-modern"],
        },
        applicationMode: { type: "string", enum: ["ausbildung", "arbeit"] },
      },
      required: ["companyId", "summary"],
      additionalProperties: false,
    },
  },
  {
    name: "save_cover_letter",
    title: "Save German Cover Letter for a Company (Step 5)",
    description:
      "Saves a tailored German DIN 5008 cover letter (Anschreiben, Step 5) for a specific company in Auto-Bewerb. Provide the full German letter body (greeting, paragraphs, closing, and applicant name line) ready for PDF rendering and email attachment.",
    scope: "write",
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    inputSchema: {
      type: "object",
      properties: {
        companyId: { type: "string", minLength: 4, maxLength: 80 },
        text: { type: "string", minLength: 20, maxLength: 16000, description: "Full German cover letter text (greeting -> body -> closing -> signature name)." },
        tone: { type: "string", enum: ["professional", "formal", "engaged"] },
      },
      required: ["companyId", "text"],
      additionalProperties: false,
    },
  },
  {
    name: "configure_email_settings",
    title: "Configure Step 6 Global Email Template & Sending Account",
    description:
      "Updates the global Auto-Bewerb Step 6 email settings (subject, body with optional {{company_name}}/{{greeting}}/{{candidate_name}}/{{position}} tokens, connected Gmail/Outlook accountId, and CV/cover letter attachment flags).",
    scope: "write",
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    inputSchema: {
      type: "object",
      properties: {
        subject: { type: "string", minLength: 1, maxLength: 200 },
        body: { type: "string", minLength: 1, maxLength: 6000, description: "Plain text or safe HTML email body." },
        accountId: { type: "string", maxLength: 64, description: "Connected email account ID from get_account_overview / get_auto_bewerb_workspace." },
        attachCv: { type: "boolean" },
        attachLetter: { type: "boolean" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "verify_recipients_mx",
    title: "Verify Company Recipient Emails (DNS MX Check)",
    description:
      "Checks selected Auto-Bewerb companies for recipient syntax, noreply traps, common domain typos, and live DNS MX mail-server records before sending.",
    scope: "read",
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    inputSchema: {
      type: "object",
      properties: {
        companyIds: {
          type: "array",
          items: { type: "string", minLength: 4, maxLength: 80 },
          minItems: 1,
          maxItems: 100,
        },
      },
      required: ["companyIds"],
      additionalProperties: false,
    },
  },
  {
    name: "send_or_schedule_applications",
    title: "Send or Schedule Applications (Step 7)",
    description:
      "Sends immediately or schedules a batch of ready companies in Auto-Bewerb Step 7 through the user's connected Gmail/Outlook account. Requires `send` scope on the MCP key, explicit `confirm: true` after verifying with the user, respects daily automation quota, and uses safe human pacing.",
    scope: "send",
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
    inputSchema: {
      type: "object",
      properties: {
        companyIds: {
          type: "array",
          items: { type: "string", minLength: 4, maxLength: 80 },
          minItems: 1,
          maxItems: 100,
        },
        confirm: {
          type: "boolean",
          description: "Must be true after explicit confirmation from the user to send real emails.",
        },
        bundleMode: {
          type: "string",
          enum: ["separate", "merged"],
          description: "Attach separate PDFs or one merged German Bewerbungsmappe PDF (default: separate).",
        },
        pacingMode: {
          type: "string",
          enum: ["human", "max_shield"],
          description: "Safe anti-spam pacing mode (human: 12-25s, max_shield: 35-75s).",
        },
        schedule: {
          type: "object",
          description: "Optional future schedule in a valid IANA timezone (e.g. Europe/Berlin). Omit to send now.",
          properties: {
            year: { type: "integer", minimum: 2025, maximum: 2035 },
            month: { type: "integer", minimum: 1, maximum: 12 },
            day: { type: "integer", minimum: 1, maximum: 31 },
            hour: { type: "integer", minimum: 0, maximum: 23 },
            minute: { type: "integer", minimum: 0, maximum: 59 },
            timezone: { type: "string", minLength: 3, maxLength: 64 },
          },
          required: ["year", "month", "day", "hour", "minute", "timezone"],
        },
      },
      required: ["companyIds", "confirm"],
      additionalProperties: false,
    },
  },
  {
    name: "cancel_scheduled_batch",
    title: "Cancel Scheduled Application Batch",
    description: "Cancels a pending scheduled sending batch before it begins dispatching.",
    scope: "write",
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    inputSchema: {
      type: "object",
      properties: {
        batchId: { type: "string", minLength: 4, maxLength: 80 },
      },
      required: ["batchId"],
      additionalProperties: false,
    },
  },
  {
    name: "get_send_status_and_history",
    title: "Get Live Sending Status & History",
    description:
      "Returns real-time Auto-Bewerb sending statistics (sentToday, processing, scheduled, failed), remaining workspace capacity, active company statuses, and recent send history.",
    scope: "read",
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
];

export const MCP_RESOURCES: readonly McpResourceDefinition[] = [
  {
    uri: "ausbildungsweg://account/overview",
    name: "Account Overview & Plan Quotas",
    description: "Current user account summary, active subscription plan, daily quotas, and connected email accounts.",
    mimeType: "application/json",
  },
  {
    uri: "ausbildungsweg://profile/cv",
    name: "Candidate CV Profile",
    description: "The user's verified German CV profile stored in Bewerbung Scanner / Auto-Bewerb Step 1.",
    mimeType: "application/json",
  },
  {
    uri: "ausbildungsweg://opportunities/saved",
    name: "Saved Opportunities",
    description: "All opportunities saved by the user with match data and personal notes.",
    mimeType: "application/json",
  },
  {
    uri: "ausbildungsweg://auto-bewerb/workspace",
    name: "Auto-Bewerb Application Workspace",
    description: "Active companies, document readiness (CV/cover letter), attachments, email template, and sending stats.",
    mimeType: "application/json",
  },
];

export const MCP_PROMPTS: readonly McpPromptDefinition[] = [
  {
    name: "search_and_shortlist_ausbildung",
    description: "Inspect the user's CV profile, search email-applicable German Ausbildung/Job offers, and recommend the top matches.",
    arguments: [
      { name: "location", description: "Target German city or region (optional)", required: false },
      { name: "keyword", description: "Occupation or keyword override (optional)", required: false },
    ],
  },
  {
    name: "prepare_complete_application",
    description: "Prepare a complete German application (tailored CV + DIN 5008 Anschreiben + MX check) for a company in Auto-Bewerb.",
    arguments: [
      { name: "companyId", description: "Target companyId in Auto-Bewerb", required: true },
    ],
  },
  {
    name: "daily_application_briefing",
    description: "Summarize the user's remaining daily quotas, saved offers, pending Auto-Bewerb companies, and sent history.",
    arguments: [],
  },
];

async function buildAccountOverview(auth: AuthenticatedMcpUser): Promise<Record<string, unknown>> {
  const [entitlements, searchQuota, sendQuota, cvQuota, letterQuota, workspace, saved] = await Promise.all([
    getEntitlements(auth.userId),
    checkFeature(auth.userId, "opportunity_search"),
    checkFeature(auth.userId, "automation"),
    checkFeature(auth.userId, "resume_ai"),
    checkFeature(auth.userId, "cover_letter"),
    getAutoBewerbWorkspace(auth.userId),
    listSavedOpportunities(auth.userId).catch(() => []),
  ]);

  return {
    user: {
      email: auth.email,
      fullName: auth.fullName,
      tokenName: auth.tokenName,
      scopes: auth.scopes,
    },
    plan: {
      planId: entitlements.planId,
      planLabel: entitlements.planLabel,
      emailsPerDay: entitlements.emailsPerDay,
      status: entitlements.subscription?.status ?? "active",
      quotas: {
        opportunity_search: { allowed: searchQuota.allowed, remaining: searchQuota.remaining, limit: searchQuota.limit },
        automation: { allowed: sendQuota.allowed, remaining: sendQuota.remaining, limit: sendQuota.limit },
        resume_ai: { allowed: cvQuota.allowed, remaining: cvQuota.remaining, limit: cvQuota.limit },
        cover_letter: { allowed: letterQuota.allowed, remaining: letterQuota.remaining, limit: letterQuota.limit },
      },
    },
    connectedEmailAccounts: workspace.emailAccounts.map((a) => ({
      id: a.id,
      provider: a.provider,
      email: a.email,
      isActive: a.is_active,
      requiresReconnect: a.requires_reconnect,
    })),
    summary: {
      hasCandidateProfile: Boolean(workspace.profile?.extracted),
      hasProfilePhoto: Boolean(workspace.photo),
      savedOpportunitiesCount: saved.length,
      activeCompaniesCount: workspace.companies.length,
      capacity: workspace.capacity,
      attachmentsCount: workspace.attachments.length,
      sendStats: workspace.sendStats,
    },
  };
}

function summarizeWorkspace(ws: Awaited<ReturnType<typeof getAutoBewerbWorkspace>>): Record<string, unknown> {
  return {
    ready: ws.ready,
    setupIssue: ws.setupIssue,
    candidateName: ws.candidateName,
    hasProfile: Boolean(ws.profile?.extracted),
    hasPhoto: Boolean(ws.photo),
    capacity: ws.capacity,
    companies: ws.companies.map((c) => ({
      id: c.company.id,
      company: c.company.company || c.company.ad_extracted?.company || "",
      jobTitle: c.company.ad_extracted?.jobTitle || c.company.ad_extracted?.occupation || "",
      location: c.company.ad_extracted?.location || "",
      recipientEmail: resolveAutoBewerbRecipient("", c.company.recipient_email, c.company.ad_extracted),
      contactPerson: c.company.ad_extracted?.contactPerson || "",
      deadline: c.company.ad_extracted?.applicationDeadline || "",
      status: c.company.status,
      hasCv: Boolean(c.cv),
      cvVersion: c.cvVersion,
      hasCoverLetter: Boolean(c.letter),
      letterVersion: c.letterVersion,
      scheduledAt: c.company.scheduled_at,
      sentAt: c.company.sent_at,
      lastFailureCode: c.company.last_failure_code,
    })),
    attachments: ws.attachments.map((a) => ({
      id: a.id,
      displayName: a.display_name,
      category: a.doc_category,
      mimeType: a.mime_type,
      sizeBytes: a.size_bytes,
    })),
    emailSettings: ws.emailSettings,
    emailAccounts: ws.emailAccounts.map((a) => ({
      id: a.id,
      provider: a.provider,
      email: a.email,
      isActive: a.is_active,
      requiresReconnect: a.requires_reconnect,
    })),
    sendStats: ws.sendStats,
    recentHistoryCount: ws.sendHistory?.length ?? 0,
  };
}

export async function readMcpResource(
  uri: string,
  auth: AuthenticatedMcpUser,
): Promise<{ ok: true; text: string; mimeType: string } | { ok: false; code: string; message: string }> {
  if (!hasMcpScope(auth.scopes, "read")) {
    return { ok: false, code: "insufficient_scope", message: "Token lacks 'read' scope." };
  }
  switch (uri) {
    case "ausbildungsweg://account/overview": {
      const data = await buildAccountOverview(auth);
      return { ok: true, text: JSON.stringify(data, null, 2), mimeType: "application/json" };
    }
    case "ausbildungsweg://profile/cv": {
      const row = await getAutoBewerbProfile(auth.userId);
      const validation = row?.extracted ? validateManualProfile(row.extracted) : null;
      return {
        ok: true,
        text: JSON.stringify(
          {
            hasProfile: Boolean(row?.extracted),
            updatedAt: row?.analyzed_at ?? null,
            validation,
            profile: row?.extracted ?? null,
          },
          null,
          2,
        ),
        mimeType: "application/json",
      };
    }
    case "ausbildungsweg://opportunities/saved": {
      const saved = await listSavedOpportunities(auth.userId);
      return {
        ok: true,
        text: JSON.stringify({ count: saved.length, saved }, null, 2),
        mimeType: "application/json",
      };
    }
    case "ausbildungsweg://auto-bewerb/workspace": {
      const ws = await getAutoBewerbWorkspace(auth.userId);
      return {
        ok: true,
        text: JSON.stringify(summarizeWorkspace(ws), null, 2),
        mimeType: "application/json",
      };
    }
    default:
      return { ok: false, code: "resource_not_found", message: `Unknown resource URI: ${uri}` };
  }
}

export function getMcpPrompt(
  name: string,
  args: Record<string, string | undefined>,
): { ok: true; description: string; messages: Array<{ role: "user"; content: { type: "text"; text: string } }> } | { ok: false; message: string } {
  switch (name) {
    case "search_and_shortlist_ausbildung":
      return {
        ok: true,
        description: "Find and shortlist email-applicable German opportunities matched to the user's CV.",
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text: [
                "1. Call `get_candidate_profile` to inspect my German CV profile and target profession.",
                `2. Call \`search_opportunities\` with \`emailOnly: true\`, \`match: true\`${args.keyword ? `, \`keyword: "${args.keyword}"\`` : ""}${args.location ? `, \`location: "${args.location}"\`` : ""}.`,
                "3. Present the top 5 matches with company name, role, city, application email, and why they fit me.",
                "4. Ask me which ones I want to save or add directly to Auto-Bewerb.",
              ].join("\n"),
            },
          },
        ],
      };
    case "prepare_complete_application":
      return {
        ok: true,
        description: "Prepare a complete German application package for a company in Auto-Bewerb.",
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text: [
                `Prepare a complete German application for companyId "${args.companyId ?? "<companyId>"}":`,
                "1. Call `get_candidate_profile` and `get_auto_bewerb_workspace` to verify my facts and the company details.",
                "2. Draft a truthful German PROFIL summary & prioritized skills grounded strictly in my profile, then save via `save_tailored_cv`.",
                "3. Draft a DIN 5008 German Anschreiben specifically tailored to the company, then save via `save_cover_letter`.",
                "4. Run `verify_recipients_mx` on the company and summarize readiness so I can decide whether to send or schedule.",
              ].join("\n"),
            },
          },
        ],
      };
    case "daily_application_briefing":
      return {
        ok: true,
        description: "Daily overview of quotas, saved offers, and Auto-Bewerb progress.",
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text: "Call `get_account_overview` and `get_send_status_and_history`, then give me a concise briefing of my remaining daily quotas, pending applications, and today's sent results.",
            },
          },
        ],
      };
    default:
      return { ok: false, message: `Unknown prompt: ${name}` };
  }
}

// ---------------------------------------------------------------------------
// Tool Execution (strictly scoped to `auth.userId` + scope + quota checks)
// ---------------------------------------------------------------------------

export async function executeMcpTool(
  toolName: string,
  rawArgs: unknown,
  auth: AuthenticatedMcpUser,
): Promise<McpToolCallResult> {
  const def = MCP_TOOLS.find((t) => t.name === toolName);
  if (!def) {
    return errResult("unknown_tool", `Unknown tool: ${toolName}`);
  }
  if (!hasMcpScope(auth.scopes, def.scope)) {
    return errResult(
      "insufficient_scope",
      `This MCP key does not have '${def.scope}' permission. Create a key with '${def.scope}' scope at /settings/profile#mcp.`,
    );
  }

  const args = (rawArgs && typeof rawArgs === "object" ? rawArgs : {}) as Record<string, unknown>;

  try {
    switch (toolName) {
      case "get_account_overview": {
        const overview = await buildAccountOverview(auth);
        return okResult(overview);
      }

      case "get_candidate_profile": {
        const row = await getAutoBewerbProfile(auth.userId);
        const validation = row?.extracted ? validateManualProfile(row.extracted) : null;
        return okResult({
          hasProfile: Boolean(row?.extracted),
          updatedAt: row?.analyzed_at ?? null,
          validation,
          profile: row?.extracted ?? null,
        });
      }

      case "update_candidate_profile": {
        const schema = z
          .object({
            full_name: z.string().trim().max(160).optional(),
            professional_title: z.string().trim().max(160).optional(),
            gender: z.enum(["male", "female"]).optional(),
            email: z.string().trim().max(320).optional(),
            phone: z.string().trim().max(60).optional(),
            location: z.string().trim().max(160).optional(),
            nationality: z.string().trim().max(120).optional(),
            date_of_birth: z.string().trim().max(60).optional(),
            driving_license: z.string().trim().max(80).optional(),
            goal: z.enum(["ausbildung", "arbeit", "praktikum"]).optional(),
            summary: z.string().trim().max(2000).optional(),
            technical_skills: z.array(z.string().trim().min(1).max(100)).max(50).optional(),
            soft_skills: z.array(z.string().trim().min(1).max(100)).max(50).optional(),
            languages: z
              .array(
                z.object({
                  language: z.string().trim().min(1).max(60),
                  level: z.string().trim().max(40).optional(),
                }),
              )
              .max(15)
              .optional(),
            education: z
              .array(
                z.object({
                  degree: z.string().trim().max(160).optional(),
                  school: z.string().trim().max(160).optional(),
                  field_of_study: z.string().trim().max(160).optional(),
                  location: z.string().trim().max(120).optional(),
                  start_date: z.string().trim().max(40).optional(),
                  graduation_year: z.string().trim().max(40).optional(),
                }),
              )
              .max(15)
              .optional(),
            experience: z
              .array(
                z.object({
                  job_title: z.string().trim().min(1).max(160),
                  company: z.string().trim().max(160).optional(),
                  location: z.string().trim().max(120).optional(),
                  start_date: z.string().trim().max(40).optional(),
                  end_date: z.string().trim().max(40).optional(),
                  responsibilities: z.array(z.string().trim().min(1).max(300)).max(12).optional(),
                }),
              )
              .max(20)
              .optional(),
          })
          .strict();
        const parsed = schema.safeParse(args);
        if (!parsed.success) {
          return errResult("invalid_arguments", parsed.error.issues.map((i) => i.message).join("; "));
        }
        const p = parsed.data;
        if (p.email && !isValidEmail(p.email)) {
          return errResult("invalid_email", "Invalid email format.");
        }

        const existing = await getAutoBewerbProfile(auth.userId);
        const base = existing?.extracted
          ? structuredClone(existing.extracted)
          : createEmptyManualProfile();

        if (p.full_name !== undefined) base.candidate.full_name = p.full_name;
        if (p.gender !== undefined) base.candidate.gender = p.gender;
        if (p.email !== undefined) base.candidate.contact.email = p.email;
        if (p.phone !== undefined) base.candidate.contact.phone = p.phone;
        if (p.location !== undefined) {
          base.candidate.location = p.location;
          base.candidate.current_location = p.location;
        }
        if (p.nationality !== undefined) base.candidate.nationality = p.nationality;
        if (p.date_of_birth !== undefined) base.candidate.date_of_birth = p.date_of_birth;
        if (p.driving_license !== undefined) base.candidate.driving_license = p.driving_license;
        if (p.goal !== undefined) {
          const normalizedGoal = p.goal === "arbeit" ? "arbeit" : "ausbildung";
          base.goal = normalizedGoal;
          base.preferences.target = normalizedGoal;
        }
        if (p.summary !== undefined) base.summary = p.summary;
        if (p.professional_title !== undefined) {
          base.target_roles = [
            { role: p.professional_title, reason: "user_provided", source: "user_provided" },
          ];
          base.preferences.preferred_job_titles = [p.professional_title];
        }
        if (p.technical_skills !== undefined) base.skills.technical = p.technical_skills;
        if (p.soft_skills !== undefined) base.skills.soft = p.soft_skills;
        if (p.languages !== undefined) {
          base.languages = p.languages.map((l) => ({
            language: l.language,
            level: l.level ?? null,
            level_is_inferred: false,
            source: "user_provided",
          }));
        }
        if (p.education !== undefined) {
          base.education = p.education.map((ed) => ({
            school: ed.school ?? null,
            university: null,
            degree: ed.degree ?? null,
            field_of_study: ed.field_of_study ?? null,
            location: ed.location ?? null,
            start_date: ed.start_date ?? null,
            graduation_year: ed.graduation_year ?? null,
            description: null,
            education_level: null,
            source: "user_provided",
          }));
        }
        if (p.experience !== undefined) {
          base.experience = p.experience.map((ex) => ({
            job_title: ex.job_title,
            company: ex.company ?? null,
            location: ex.location ?? null,
            responsibilities: ex.responsibilities ?? [],
            start_date: ex.start_date ?? null,
            end_date: ex.end_date ?? null,
            type: "employment",
            source: "user_provided",
          }));
        }

        const saved = await upsertManualAutoBewerbProfile(auth.userId, base);
        if (!saved.ok) {
          return errResult(saved.code ?? "save_failed", saved.message ?? "Could not update profile.");
        }
        const validation = validateManualProfile(base);
        return okResult({ ok: true, validation, profile: base }, "Candidate profile updated.");
      }

      case "search_opportunities": {
        const schema = z
          .object({
            goal: z.enum(["ausbildung", "arbeit", "praktikum"]).default("ausbildung"),
            keyword: z.string().trim().max(120).optional(),
            location: z.string().trim().max(120).optional(),
            radius: z.number().int().min(5).max(200).optional(),
            emailOnly: z.boolean().optional(),
            sort: z.enum(["relevance", "newest", "oldest", "salary", "distance", "match"]).optional(),
            match: z.boolean().optional(),
            page: z.number().int().min(1).max(50).optional(),
            pageSize: z.number().int().min(1).max(25).optional(),
          })
          .strict();
        const parsed = schema.safeParse(args);
        if (!parsed.success) {
          return errResult("invalid_arguments", parsed.error.issues.map((i) => i.message).join("; "));
        }

        const limited = await checkRateLimit("opportunity_search", auth.userId);
        if (!limited.allowed) {
          return errResult("rate_limited", "Opportunity search rate limit reached. Try again shortly.");
        }

        const sp = new URLSearchParams();
        sp.set("goal", parsed.data.goal);
        if (parsed.data.keyword) sp.set("q", parsed.data.keyword);
        if (parsed.data.location) sp.set("location", parsed.data.location);
        if (parsed.data.radius) sp.set("radius", String(parsed.data.radius));
        if (parsed.data.emailOnly) sp.set("email", "only");
        if (parsed.data.sort) sp.set("sort", parsed.data.sort);
        if (parsed.data.match) sp.set("match", "true");
        sp.set("page", String(parsed.data.page ?? 1));
        sp.set("pageSize", String(parsed.data.pageSize ?? 12));

        const params = parseSearchRouteParams(sp);
        const runId = crypto.randomUUID();
        const reserved = await reserveFeatureOp(auth.userId, "opportunity_search", runId);
        if (reserved.outcome === "quota_exhausted") {
          return errResult("quota_exhausted", "Daily opportunity search quota reached (resets UTC).");
        }
        if (reserved.outcome === "feature_disabled") {
          return errResult("feature_disabled", "Opportunity search is not available on this plan.");
        }
        if (reserved.outcome === "error") {
          return errResult("quota_unavailable", reserved.message ?? "Quota service unavailable.");
        }

        try {
          const res = await searchOpportunities(
            params,
            { userId: auth.userId },
            { enrichContact: true, onlyWithEmail: Boolean(parsed.data.emailOnly) },
          );
          await completeFeatureOp(auth.userId, "opportunity_search", runId);
          return okResult({
            total: res.total,
            page: res.page,
            pageSize: params.pageSize,
            matchAvailable: res.match_available,
            count: res.results.length,
            results: res.results.map((o) => ({
              opportunityKey: o.id,
              title: o.title,
              company: o.company_name,
              location: o.location,
              goal: o.goal,
              contactEmail: o.contact?.email ?? o.enrichment?.email ?? null,
              postedAt: o.posted_at,
              startDate: o.valid_from,
              applicationDeadline: o.application_deadline ?? null,
              sourceUrl: o.source_url,
              matchScore: o.match?.score ?? null,
            })),
          });
        } catch (err) {
          await releaseFeatureOp(auth.userId, "opportunity_search", runId).catch(() => undefined);
          return errResult(
            "search_failed",
            err instanceof Error ? err.message : "Opportunity search failed.",
          );
        }
      }

      case "get_opportunity_details": {
        const schema = z.object({ opportunityKey: z.string().trim().min(3).max(200) }).strict();
        const parsed = schema.safeParse(args);
        if (!parsed.success) return errResult("invalid_arguments", "Valid opportunityKey is required.");
        const details = await getOpportunityDetails(parsed.data.opportunityKey, { userId: auth.userId });
        return okResult({
          matchAvailable: details.match_available,
          opportunity: details.opportunity,
        });
      }

      case "list_saved_opportunities": {
        const saved = await listSavedOpportunities(auth.userId);
        return okResult({ count: saved.length, saved });
      }

      case "save_opportunity": {
        const schema = z
          .object({
            opportunityKey: z.string().trim().min(3).max(200),
            notes: z.string().trim().max(500).optional(),
          })
          .strict();
        const parsed = schema.safeParse(args);
        if (!parsed.success) return errResult("invalid_arguments", "Valid opportunityKey is required.");
        const limited = await checkRateLimit("opportunity_save", auth.userId);
        if (!limited.allowed) return errResult("rate_limited", "Too many save requests. Slow down.");
        const saved = await saveOpportunityFromKey(
          auth.userId,
          parsed.data.opportunityKey,
          parsed.data.notes,
        );
        return okResult({ ok: true, saved }, "Opportunity saved.");
      }

      case "update_saved_opportunity_notes": {
        const schema = z
          .object({
            opportunityKey: z.string().trim().min(3).max(200),
            notes: z.string().trim().max(500),
          })
          .strict();
        const parsed = schema.safeParse(args);
        if (!parsed.success) return errResult("invalid_arguments", "Invalid opportunityKey or notes.");
        await updateSavedOpportunityNotes(auth.userId, parsed.data.opportunityKey, parsed.data.notes);
        return okResult({ ok: true }, "Saved opportunity notes updated.");
      }

      case "remove_saved_opportunity": {
        const schema = z.object({ opportunityKey: z.string().trim().min(3).max(200) }).strict();
        const parsed = schema.safeParse(args);
        if (!parsed.success) return errResult("invalid_arguments", "Valid opportunityKey is required.");
        await removeSavedOpportunity(auth.userId, parsed.data.opportunityKey);
        return okResult({ ok: true }, "Saved opportunity removed.");
      }

      case "get_auto_bewerb_workspace": {
        const ws = await getAutoBewerbWorkspace(auth.userId);
        return okResult(summarizeWorkspace(ws));
      }

      case "add_company_from_opportunity": {
        const schema = z.object({ opportunityKey: z.string().trim().min(3).max(200) }).strict();
        const parsed = schema.safeParse(args);
        if (!parsed.success) return errResult("invalid_arguments", "Valid opportunityKey is required.");
        const limited = await checkRateLimit("opportunity_save", auth.userId);
        if (!limited.allowed) return errResult("rate_limited", "Too many import requests.");
        const opp = await resolveOpportunityCached(parsed.data.opportunityKey);
        const res = await addAutoBewerbCompanyFromOpportunity(auth.userId, opp);
        if (!res.ok) {
          return errResult(res.code ?? "add_failed", res.message ?? "Could not add opportunity.");
        }
        if (!res.value) {
          return errResult("add_failed", "Could not add opportunity.");
        }
        return okResult(
          {
            ok: true,
            companyId: res.value.id,
            company: res.value.company,
            recipientEmail: resolveAutoBewerbRecipient("", res.value.recipient_email, res.value.ad_extracted),
            status: res.value.status,
          },
          "Opportunity added to Auto-Bewerb.",
        );
      }

      case "add_company_manual": {
        const schema = z
          .object({
            company: z.string().trim().min(2).max(160),
            jobTitle: z.string().trim().min(2).max(200),
            applicationEmail: z.string().trim().max(320),
            location: z.string().trim().max(160).optional(),
            contactPerson: z.string().trim().max(120).optional(),
            startDate: z.string().trim().max(80).optional(),
            applicationDeadline: z.string().trim().max(80).optional(),
            adText: z.string().trim().max(20_000).optional(),
          })
          .strict();
        const parsed = schema.safeParse(args);
        if (!parsed.success) {
          return errResult("invalid_arguments", parsed.error.issues.map((i) => i.message).join("; "));
        }
        if (!isValidEmail(parsed.data.applicationEmail)) {
          return errResult("invalid_email", "applicationEmail must be a valid email address.");
        }
        const quick = buildQuickAddPayload({
          company: parsed.data.company,
          jobTitle: parsed.data.jobTitle,
          applicationEmail: parsed.data.applicationEmail,
          location: parsed.data.location,
          contactPerson: parsed.data.contactPerson,
          startDate: parsed.data.startDate,
        });
        if (parsed.data.applicationDeadline) {
          quick.extract.applicationDeadline = parsed.data.applicationDeadline;
        }
        const adRaw =
          parsed.data.adText && parsed.data.adText.length >= 40
            ? parsed.data.adText
            : quick.adRaw;
        const res = await createAutoBewerbCompany(auth.userId, {
          adRaw,
          company: quick.extract.company,
          extract: quick.extract,
          analysis: null,
        });
        if (!res.ok) {
          return errResult(res.code ?? "add_failed", res.message ?? "Could not add company.");
        }
        if (!res.value) {
          return errResult("add_failed", "Could not add company.");
        }
        return okResult(
          {
            ok: true,
            companyId: res.value.id,
            company: res.value.company,
            jobTitle: quick.extract.jobTitle,
            recipientEmail: quick.extract.applicationEmail,
          },
          "Company added to Auto-Bewerb.",
        );
      }

      case "update_company": {
        const schema = z
          .object({
            companyId: z.string().trim().min(4).max(80),
            company: z.string().trim().min(1).max(160).optional(),
            jobTitle: z.string().trim().min(1).max(200).optional(),
            applicationEmail: z.string().trim().max(320).optional(),
            contactPerson: z.string().trim().max(120).optional(),
            location: z.string().trim().max(160).optional(),
            applicationDeadline: z.string().trim().max(80).optional(),
          })
          .strict();
        const parsed = schema.safeParse(args);
        if (!parsed.success) {
          return errResult("invalid_arguments", parsed.error.issues.map((i) => i.message).join("; "));
        }
        if (parsed.data.applicationEmail && !isValidEmail(parsed.data.applicationEmail)) {
          return errResult("invalid_email", "Invalid applicationEmail format.");
        }
        const existing = await getAutoBewerbCompany(auth.userId, parsed.data.companyId);
        if (!existing) {
          return errResult("not_found", "Company not found.");
        }
        const currentExtract: AdExtract = existing.company.ad_extracted ?? {
          jobTitle: "",
          occupation: "",
          company: existing.company.company ?? "",
          companyAddress: "",
          location: "",
          startDate: "",
          applicationDeadline: "",
          requiredQualifications: [],
          preferredQualifications: [],
          technicalSkills: [],
          softSkills: [],
          languageRequirements: [],
          educationRequirement: "",
          responsibilities: [],
          requestedDocuments: [],
          applicationMethod: "",
          contactPerson: "",
          applicationEmail: existing.company.recipient_email ?? "",
          companyNotes: [],
          missingOrAmbiguous: [],
        };
        const nextExtract: AdExtract = {
          ...currentExtract,
          company: parsed.data.company ?? currentExtract.company,
          jobTitle: parsed.data.jobTitle ?? currentExtract.jobTitle,
          applicationEmail: parsed.data.applicationEmail ?? currentExtract.applicationEmail,
          contactPerson: parsed.data.contactPerson ?? currentExtract.contactPerson,
          location: parsed.data.location ?? currentExtract.location,
          applicationDeadline: parsed.data.applicationDeadline ?? currentExtract.applicationDeadline,
        };
        const res = await updateAutoBewerbCompany(auth.userId, parsed.data.companyId, {
          company: parsed.data.company ?? undefined,
          ad_extracted: nextExtract,
        });
        if (!res.ok) {
          return errResult(res.code ?? "update_failed", res.message ?? "Could not update company.");
        }
        return okResult({ ok: true, companyId: parsed.data.companyId }, "Company updated.");
      }

      case "delete_companies": {
        const schema = z
          .object({
            companyIds: z.array(z.string().trim().min(4).max(80)).min(1).max(AUTO_BEWERB_COMPANY_LIMIT),
          })
          .strict();
        const parsed = schema.safeParse(args);
        if (!parsed.success) return errResult("invalid_arguments", "Provide 1..100 companyIds.");
        const res = await deleteAutoBewerbCompaniesBatch(auth.userId, parsed.data.companyIds);
        if (!res.ok) {
          return errResult(res.code ?? "delete_failed", res.message ?? "Could not delete companies.");
        }
        if (!res.value) {
          return errResult("delete_failed", "Could not delete companies.");
        }
        return okResult({ ok: true, ...res.value }, "Delete operation completed.");
      }

      case "save_tailored_cv": {
        const schema = z
          .object({
            companyId: z.string().trim().min(4).max(80),
            summary: z.string().trim().min(20).max(1000),
            skills: z.array(z.string().trim().min(1).max(100)).max(40).optional(),
            interests: z.array(z.string().trim().min(1).max(100)).max(20).optional(),
            templateId: z
              .enum(["classic-serif", "executive-slate", "band-serif", "navy-photo", "band-photo", "mint-modern"])
              .optional(),
            applicationMode: z.enum(["ausbildung", "arbeit"]).optional(),
          })
          .strict();
        const parsed = schema.safeParse(args);
        if (!parsed.success) {
          return errResult("invalid_arguments", parsed.error.issues.map((i) => i.message).join("; "));
        }
        const [profileRow, companyView, photoRef] = await Promise.all([
          getAutoBewerbProfile(auth.userId),
          getAutoBewerbCompany(auth.userId, parsed.data.companyId),
          getAutoBewerbProfilePhotoRef(auth.userId),
        ]);
        if (!profileRow?.extracted) {
          return errResult(
            "profile_required",
            "Candidate CV profile is empty. Update it first via `update_candidate_profile` or /bewerbung-scanner.",
          );
        }
        if (!companyView) {
          return errResult("not_found", "Company not found.");
        }

        const originalCv = importCandidateProfileToCv(profileRow.extracted);
        originalCv.templateId = resolveCvTemplateId(parsed.data.templateId ?? originalCv.templateId);
        originalCv.personal.photo = photoRef ?? originalCv.personal.photo ?? null;

        const candidatePayload = {
          ...originalCv,
          summary: parsed.data.summary,
          skills: parsed.data.skills ?? originalCv.skills,
          interests: parsed.data.interests ?? originalCv.interests,
        };
        const ex = companyView.company.ad_extracted;
        const merged = mergeTailoredCvDocument({
          original: originalCv,
          generated: candidatePayload,
          profileText: formatProfileForPrompt(profileRow.extracted),
          ad: ex
            ? {
                skillTerms: collectAddableSkillTerms(ex),
                summaryContext: {
                  jobTitle: ex.jobTitle,
                  occupation: ex.occupation,
                  company: ex.company || companyView.company.company || "",
                  location: ex.location,
                  startDate: ex.startDate,
                  applicationMode: parsed.data.applicationMode ?? "ausbildung",
                },
              }
            : undefined,
        });
        if (!merged) {
          return errResult("invalid_document", "Could not build valid tailored CV document.");
        }
        merged.personal.photo = photoRef ?? merged.personal.photo ?? null;

        const saved = await saveAutoBewerbDocument(auth.userId, parsed.data.companyId, "cv", merged);
        if (!saved.ok) {
          return errResult(saved.code ?? "save_failed", saved.message ?? "Could not save CV.");
        }
        if (!saved.value) {
          return errResult("save_failed", "Could not save CV.");
        }
        return okResult(
          {
            ok: true,
            companyId: parsed.data.companyId,
            version: saved.value.version,
            summary: merged.summary,
            skillsCount: merged.skills.length,
          },
          "Tailored CV saved and grounded against verified profile facts.",
        );
      }

      case "save_cover_letter": {
        const schema = z
          .object({
            companyId: z.string().trim().min(4).max(80),
            text: z.string().trim().min(20).max(16_000),
            tone: z.enum(["professional", "formal", "engaged"]).default("professional"),
          })
          .strict();
        const parsed = schema.safeParse(args);
        if (!parsed.success) {
          return errResult("invalid_arguments", parsed.error.issues.map((i) => i.message).join("; "));
        }
        const letter = autoBewerbLetterSchema.parse({
          text: parsed.data.text,
          tone: parsed.data.tone,
        });
        const saved = await saveAutoBewerbDocument(
          auth.userId,
          parsed.data.companyId,
          "cover_letter",
          letter,
        );
        if (!saved.ok) {
          return errResult(saved.code ?? "save_failed", saved.message ?? "Could not save cover letter.");
        }
        if (!saved.value) {
          return errResult("save_failed", "Could not save cover letter.");
        }
        return okResult(
          {
            ok: true,
            companyId: parsed.data.companyId,
            version: saved.value.version,
            tone: letter.tone,
          },
          "Cover letter saved.",
        );
      }

      case "configure_email_settings": {
        const schema = z
          .object({
            subject: z.string().trim().min(1).max(200).optional(),
            body: z.string().trim().min(1).max(6000).optional(),
            accountId: z.string().trim().max(64).optional(),
            attachCv: z.boolean().optional(),
            attachLetter: z.boolean().optional(),
          })
          .strict();
        const parsed = schema.safeParse(args);
        if (!parsed.success) {
          return errResult("invalid_arguments", parsed.error.issues.map((i) => i.message).join("; "));
        }
        const current = await getAutoBewerbEmailSettings(auth.userId);
        const nextBody =
          parsed.data.body !== undefined
            ? plainOrHtmlToSanitizedHtml(parsed.data.body)
            : current?.body || plainOrHtmlToSanitizedHtml(AUTO_BEWERB_EMAIL_DEFAULT_BODY);
        const nextSettings = {
          body: nextBody,
          recipient: "",
          subject: parsed.data.subject ?? current?.subject ?? AUTO_BEWERB_EMAIL_DEFAULT_SUBJECT,
          accountId: parsed.data.accountId ?? current?.accountId ?? "",
          attachCv: parsed.data.attachCv ?? current?.attachCv ?? true,
          attachLetter: parsed.data.attachLetter ?? current?.attachLetter ?? true,
        };
        const saved = await saveAutoBewerbEmailSettings(auth.userId, nextSettings);
        if (!saved.ok) {
          return errResult(saved.code ?? "save_failed", saved.message ?? "Could not save email settings.");
        }
        return okResult({ ok: true, emailSettings: nextSettings }, "Global Step 6 email settings saved.");
      }

      case "verify_recipients_mx": {
        const schema = z
          .object({
            companyIds: z.array(z.string().trim().min(4).max(80)).min(1).max(AUTO_BEWERB_COMPANY_LIMIT),
          })
          .strict();
        const parsed = schema.safeParse(args);
        if (!parsed.success) return errResult("invalid_arguments", "Provide 1..100 companyIds.");
        const admin = createAdminClient();
        const { data, error } = await admin
          .from("auto_bewerb_companies")
          .select("id, recipient_email, ad_extracted")
          .eq("user_id", auth.userId)
          .in("id", parsed.data.companyIds);
        if (error) return errResult("storage_error", "Could not read companies for MX check.");
        const rows = (data ?? []) as Array<{
          id: string;
          recipient_email: string | null;
          ad_extracted: AdExtract | null;
        }>;
        const targets = rows.map((row) => ({
          companyId: row.id,
          email: resolveAutoBewerbRecipient("", row.recipient_email, row.ad_extracted),
        }));
        const results = await verifyRecipientsDeliverability(targets);
        return okResult({ checked: results.length, results });
      }

      case "send_or_schedule_applications": {
        const schema = z
          .object({
            companyIds: z.array(z.string().trim().min(4).max(80)).min(1).max(AUTO_BEWERB_COMPANY_LIMIT),
            confirm: z.boolean(),
            bundleMode: z.enum(["separate", "merged"]).default("separate"),
            pacingMode: z.enum(["human", "max_shield"]).default("human"),
            schedule: z
              .object({
                year: z.number().int().min(2025).max(2035),
                month: z.number().int().min(1).max(12),
                day: z.number().int().min(1).max(31),
                hour: z.number().int().min(0).max(23),
                minute: z.number().int().min(0).max(59),
                timezone: z.string().trim().min(3).max(64),
              })
              .optional(),
          })
          .strict();
        const parsed = schema.safeParse(args);
        if (!parsed.success) {
          return errResult("invalid_arguments", parsed.error.issues.map((i) => i.message).join("; "));
        }
        if (!parsed.data.confirm) {
          return errResult(
            "confirmation_required",
            "Refused to send without `confirm: true`. Ask the user to explicitly confirm recipients and attachments first.",
          );
        }

        const limited = await checkRateLimit("auto_bewerb_send", auth.userId);
        if (!limited.allowed) {
          return errResult("rate_limited", "Send rate limit reached. Try again in a moment.");
        }

        const ent = await checkFeature(auth.userId, "automation");
        if (!ent.allowed) {
          return errResult(
            ent.reason === "quota_exhausted" ? "quota_exhausted" : "feature_disabled",
            "Daily automation sending quota reached or unavailable on your current plan.",
          );
        }
        if (ent.remaining !== null && parsed.data.companyIds.length > ent.remaining) {
          return errResult(
            "quota_exhausted",
            `Requested ${parsed.data.companyIds.length} sends, but only ${ent.remaining} remain today.`,
          );
        }

        const reservedRunIds: string[] = [];
        if (ent.limit !== null) {
          for (let i = 0; i < parsed.data.companyIds.length; i += 1) {
            const runId = crypto.randomUUID();
            const r = await reserveFeatureOp(auth.userId, "automation", runId);
            if (r.outcome === "reserved") {
              reservedRunIds.push(runId);
            } else if (r.outcome !== "unmetered" && r.outcome !== "already_reserved") {
              await Promise.all(
                reservedRunIds.map((id) =>
                  releaseFeatureOp(auth.userId, "automation", id).catch(() => undefined),
                ),
              );
              return errResult(r.outcome, "Daily automation quota exhausted.");
            }
          }
        }

        const schedule: AutoBewerbScheduleInput | null = parsed.data.schedule
          ? {
              timeZone: parsed.data.schedule.timezone,
              year: parsed.data.schedule.year,
              month: parsed.data.schedule.month,
              day: parsed.data.schedule.day,
              hour: parsed.data.schedule.hour,
              minute: parsed.data.schedule.minute,
            }
          : null;
        const res = await createAutoBewerbBatch(auth.userId, {
          companyIds: parsed.data.companyIds,
          schedule,
          pacingMode: enforceSafeUserPacingMode(parsed.data.pacingMode),
          bundleMode: parsed.data.bundleMode,
        });

        if (res.ok) {
          const acceptedCount = (res.items ?? []).filter((it) => it.ok).length;
          if (reservedRunIds.length > 0) {
            await Promise.all([
              ...reservedRunIds.slice(0, acceptedCount).map((id) => completeFeatureOp(auth.userId, "automation", id)),
              ...reservedRunIds
                .slice(acceptedCount)
                .map((id) => releaseFeatureOp(auth.userId, "automation", id).catch(() => undefined)),
            ]);
          }
          const hasRemainingQueued =
            res.status === "sending" &&
            (res.items ?? []).some((item) => item.ok && item.dispatchStatus !== "sent");
          if (hasRemainingQueued) {
            scheduleAutoBewerbBackgroundDrain({ hop: 0 });
          }
          return okResult(
            {
              ok: true,
              batchId: res.batchId,
              batchNo: res.batchNo,
              status: res.status,
              scheduledAt: res.scheduledAt ?? null,
              items: res.items ?? [],
              errors: res.errors ?? [],
            },
            schedule ? "Application batch scheduled." : "Application batch started.",
          );
        }

        if (reservedRunIds.length > 0) {
          await Promise.all(
            reservedRunIds.map((id) =>
              releaseFeatureOp(auth.userId, "automation", id).catch(() => undefined),
            ),
          );
        }
        return errResult(res.code ?? "batch_failed", res.message ?? "Could not create batch.", {
          errors: res.errors ?? [],
        });
      }

      case "cancel_scheduled_batch": {
        const schema = z.object({ batchId: z.string().trim().min(4).max(80) }).strict();
        const parsed = schema.safeParse(args);
        if (!parsed.success) return errResult("invalid_arguments", "Valid batchId is required.");
        const res = await cancelAutoBewerbBatch(auth.userId, parsed.data.batchId);
        if (!res.ok) {
          return errResult(res.code ?? "cancel_failed", res.message ?? "Could not cancel batch.");
        }
        return okResult({ ok: true, batchId: parsed.data.batchId }, "Scheduled batch cancelled.");
      }

      case "get_send_status_and_history": {
        const status = await getAutoBewerbLiveSendStatus(auth.userId);
        return okResult(status as unknown as Record<string, unknown>);
      }

      default:
        return errResult("unknown_tool", `Unknown tool: ${toolName}`);
    }
  } catch (err) {
    return errResult(
      "tool_execution_error",
      err instanceof Error ? err.message : "Tool execution failed.",
    );
  }
}
