import "server-only";

/**
 * Low-load AI key router for lightweight Step 6 email drafting.
 *
 * Offloads email generation away from the heavily-loaded primary `AI_API_KEY`
 * (which powers Step 2 Ad Analysis, Step 4 CV Tailoring, and Step 5 Cover
 * Letters) onto the secondary Gemini keys that carry minimal/zero load:
 *   1. GEMINI_GROUNDING_API_KEY (idle)
 *   2. GEMINI_SMART_INPUT_API_KEY (idle)
 *   3. GEMINI_API_KEY (light load)
 *
 * Returns `null` when no secondary Gemini keys are configured (so the caller
 * falls back seamlessly to the primary `provider()`). Never leaks key values.
 */

const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
const DEFAULT_IDLE_MODELS = ["gemini-2.5-flash", "gemini-2.0-flash"] as const;

/** Collect idle/least-loaded Gemini API keys in priority order (deduplicated). */
export function resolveIdleEmailAiKeys(): string[] {
  const candidates = [
    process.env.GEMINI_GROUNDING_API_KEY,
    process.env.GEMINI_SMART_INPUT_API_KEY,
    process.env.GEMINI_API_KEY,
  ];
  const keys: string[] = [];
  for (const raw of candidates) {
    const trimmed = raw?.trim();
    if (trimmed && !keys.includes(trimmed)) {
      keys.push(trimmed);
    }
  }
  return keys;
}

export async function generateEmailJsonWithIdleKeys(input: {
  systemPrompt: string;
  userPrompt: string;
  maxTokens: number;
  temperature: number;
  timeoutMs?: number;
}): Promise<{ text: string; keySlot: number; model: string } | null> {
  const keys = resolveIdleEmailAiKeys();
  if (keys.length === 0) return null;

  const configuredModel = process.env.MATCH_GEMINI_MODEL?.trim();
  const models = configuredModel
    ? Array.from(new Set([configuredModel, ...DEFAULT_IDLE_MODELS]))
    : [...DEFAULT_IDLE_MODELS];

  const timeoutMs = input.timeoutMs ?? 15_000;

  for (let k = 0; k < keys.length; k += 1) {
    const apiKey = keys[k];
    for (const model of models) {
      try {
        const res = await fetch(
          `${GEMINI_API_BASE}/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            cache: "no-store",
            signal: AbortSignal.timeout(timeoutMs),
            body: JSON.stringify({
              systemInstruction: {
                parts: [{ text: input.systemPrompt }],
              },
              contents: [{ role: "user", parts: [{ text: input.userPrompt }] }],
              generationConfig: {
                temperature: input.temperature,
                maxOutputTokens: input.maxTokens,
                responseMimeType: "application/json",
              },
            }),
          },
        );
        if (!res.ok) {
          // 404/400 on a specific model → try next model; 429/401/403/5xx → rotate key
          if (res.status === 404) continue;
          break;
        }
        const json = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const text = json.candidates?.[0]?.content?.parts
          ?.map((p) => p.text ?? "")
          .join("")
          .trim();
        if (text) {
          return { text, keySlot: k + 1, model };
        }
      } catch {
        // Timeout or transient network failure — try next idle key cleanly.
        break;
      }
    }
  }

  return null;
}
