"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Copy,
  ExternalLink,
  KeyRound,
  Loader2,
  Shield,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import type { McpScope, McpTokenRecord } from "@/lib/mcp/tokens";

type PermissionPreset = "full" | "prepare" | "readonly";
type AppId = "claude" | "chatgpt" | "cursor" | "vscode" | "antigravity";

const PRESET_SCOPES: Record<PermissionPreset, McpScope[]> = {
  full: ["read", "write", "send"],
  prepare: ["read", "write"],
  readonly: ["read"],
};

function toBase64Utf8(text: string): string {
  try {
    const bytes = new TextEncoder().encode(text);
    let bin = "";
    bytes.forEach((b) => {
      bin += String.fromCharCode(b);
    });
    return btoa(bin);
  } catch {
    return "";
  }
}

// ---------------------------------------------------------------------------
// Authentic Official Brand Logos (exact vector marks, zero external requests)
// ---------------------------------------------------------------------------

function BrandLogo({ id }: { id: AppId }) {
  switch (id) {
    case "claude":
      return (
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#D97757]/12">
          <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden="true">
            <path
              fill="#D97757"
              d="m4.714 15.956 4.718-2.648.079-.23-.08-.128h-.23l-.79-.048-2.695-.073-2.337-.097-2.265-.122-.57-.121-.535-.704.055-.353.48-.321.685.06 1.518.104 2.277.157 1.651.098 2.447.255h.389l.054-.158-.133-.097-.103-.098-2.356-1.596-2.55-1.688-1.336-.972-.722-.491L2 6.223l-.158-1.008.656-.722.88.06.224.061.893.686 1.906 1.476 2.49 1.833.364.304.146-.104.018-.072-.164-.274-1.354-2.446-1.445-2.49-.644-1.032-.17-.619a3 3 0 0 1-.103-.729L6.287.133 6.7 0l.995.134.42.364.619 1.415L9.735 4.14l1.555 3.03.455.898.243.832.09.255h.159V9.01l.127-1.706.237-2.095.23-2.695.08-.76.376-.91.747-.492.583.28.48.685-.067.444-.286 1.851-.558 2.903-.365 1.942h.213l.243-.242.983-1.306 1.652-2.064.728-.82.85-.904.547-.431h1.032l.759 1.129-.34 1.166-1.063 1.347-.88 1.142-1.263 1.7-.79 1.36.074.11.188-.02 2.853-.606 1.542-.28 1.84-.315.832.388.09.395-.327.807-1.967.486-2.307.462-3.436.813-.043.03.049.061 1.548.146.662.036h1.62l3.018.225.79.522.473.638-.08.485-1.213.62-1.64-.389-3.825-.91-1.31-.329h-.183v.11l1.093 1.068 2.003 1.81 2.508 2.33.127.578-.321.455-.34-.049-2.204-1.657-.85-.747-1.925-1.62h-.127v.17l.443.649 2.343 3.521.122 1.08-.17.353-.607.213-.668-.122-1.372-1.924-1.415-2.168-1.141-1.943-.14.08-.674 7.254-.316.37-.728.28-.607-.461-.322-.747.322-1.476.388-1.924.316-1.53.285-1.9.17-.632-.012-.042-.14.018-1.432 1.967-2.18 2.945-1.724 1.845-.413.164-.716-.37.066-.662.401-.589 2.386-3.036 1.439-1.882.929-1.086-.006-.158h-.055L4.138 18.56l-1.13.146-.485-.456.06-.746.231-.243 1.907-1.312Z"
            />
          </svg>
        </span>
      );
    case "chatgpt":
      return (
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#10A37F]/12 text-[#10A37F]">
          <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden="true">
            <path
              fill="currentColor"
              d="M22.282 9.821a6 6 0 0 0-.516-4.91 6.05 6.05 0 0 0-6.51-2.9A6.065 6.065 0 0 0 4.981 4.18a6 6 0 0 0-3.998 2.9 6.05 6.05 0 0 0 .743 7.097 5.98 5.98 0 0 0 .51 4.911 6.05 6.05 0 0 0 6.515 2.9A6 6 0 0 0 13.26 24a6.06 6.06 0 0 0 5.772-4.206 6 6 0 0 0 3.997-2.9 6.06 6.06 0 0 0-.747-7.073M13.26 22.43a4.48 4.48 0 0 1-2.876-1.04l.141-.081 4.779-2.758a.8.8 0 0 0 .392-.681v-6.737l2.02 1.168a.07.07 0 0 1 .038.052v5.583a4.504 4.504 0 0 1-4.494 4.494M3.6 18.304a4.47 4.47 0 0 1-.535-3.014l.142.085 4.783 2.759a.77.77 0 0 0 .78 0l5.843-3.369v2.332a.08.08 0 0 1-.033.062L9.74 19.95a4.5 4.5 0 0 1-6.14-1.646M2.34 7.896a4.5 4.5 0 0 1 2.366-1.973V11.6a.77.77 0 0 0 .388.677l5.815 3.354-2.02 1.168a.08.08 0 0 1-.071 0l-4.83-2.786A4.504 4.504 0 0 1 2.34 7.872zm16.597 3.855-5.833-3.387L15.119 7.2a.08.08 0 0 1 .071 0l4.83 2.791a4.494 4.494 0 0 1-.676 8.105v-5.678a.79.79 0 0 0-.407-.667m2.01-3.023-.141-.085-4.774-2.782a.78.78 0 0 0-.785 0L9.409 9.23V6.897a.07.07 0 0 1 .028-.061l4.83-2.787a4.5 4.5 0 0 1 6.68 4.66zm-12.64 4.135-2.02-1.164a.08.08 0 0 1-.038-.057V6.075a4.5 4.5 0 0 1 7.375-3.453l-.142.08L8.704 5.46a.8.8 0 0 0-.393.681zm1.097-2.365 2.602-1.5 2.607 1.5v2.999l-2.597 1.5-2.607-1.5Z"
            />
          </svg>
        </span>
      );
    case "cursor":
      return (
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-ink/8 text-ink">
          <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden="true">
            <path
              fill="currentColor"
              d="M11.503.131 1.891 5.678a.84.84 0 0 0-.42.726v11.188c0 .3.162.575.42.724l9.609 5.55a1 1 0 0 0 .998 0l9.61-5.55a.84.84 0 0 0 .42-.724V6.404a.84.84 0 0 0-.42-.726L12.497.131a1.01 1.01 0 0 0-.996 0M2.657 6.338h18.55c.263 0 .43.287.297.515L12.23 22.918c-.062.107-.229.064-.229-.06V12.335a.59.59 0 0 0-.295-.51l-9.11-5.257c-.109-.063-.064-.23.061-.23"
            />
          </svg>
        </span>
      );
    case "vscode":
      return (
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#007ACC]/12">
          <svg viewBox="0 0 256 254" className="h-5 w-5" aria-hidden="true">
            <defs>
              <mask id="aw-vscode-mask" fill="#fff">
                <path d="M180.828 252.605a15.87 15.87 0 0 0 12.65-.486l52.501-25.262a15.94 15.94 0 0 0 9.025-14.364V41.197a15.94 15.94 0 0 0-9.025-14.363l-52.5-25.263a15.88 15.88 0 0 0-18.115 3.084L74.857 96.35l-43.78-33.232a10.614 10.614 0 0 0-13.56.603L3.476 76.494c-4.63 4.211-4.635 11.495-.012 15.713l37.967 34.638-37.967 34.637c-4.623 4.219-4.618 11.502.012 15.714l14.041 12.772a10.614 10.614 0 0 0 13.56.604l43.78-33.233 100.507 91.695a15.85 15.85 0 0 0 5.464 3.571m10.464-183.649-76.262 57.889 76.262 57.888z" />
              </mask>
            </defs>
            <g mask="url(#aw-vscode-mask)">
              <path
                fill="#0065A9"
                d="M246.135 26.873 193.593 1.575a15.885 15.885 0 0 0-18.123 3.08L3.466 161.482c-4.626 4.219-4.62 11.502.012 15.714l14.05 12.772a10.625 10.625 0 0 0 13.569.604L238.229 33.436c6.949-5.271 16.93-.315 16.93 8.407v-.61a15.94 15.94 0 0 0-9.024-14.36"
              />
              <path
                fill="#007ACC"
                d="m246.135 226.816-52.542 25.298a15.89 15.89 0 0 1-18.123-3.08L3.466 92.207c-4.626-4.218-4.62-11.502.012-15.713l14.05-12.773a10.625 10.625 0 0 1 13.569-.603l207.132 157.135c6.949 5.271 16.93.315 16.93-8.408v.611a15.94 15.94 0 0 1-9.024 14.36"
              />
              <path
                fill="#1F9CF0"
                d="M193.428 252.134a15.89 15.89 0 0 1-18.125-3.083c5.881 5.88 15.938 1.715 15.938-6.603V11.273c0-8.318-10.057-12.483-15.938-6.602a15.89 15.89 0 0 1 18.125-3.084l52.533 25.263a15.94 15.94 0 0 1 9.03 14.363V212.51c0 6.125-3.51 11.709-9.03 14.363z"
              />
            </g>
          </svg>
        </span>
      );
    case "antigravity":
      return (
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#4285F4]/12">
          <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden="true">
            <defs>
              <linearGradient id="aw-gemini-grad" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#1C7DFF" />
                <stop offset="55%" stopColor="#8E75B2" />
                <stop offset="100%" stopColor="#D96570" />
              </linearGradient>
            </defs>
            <path
              fill="url(#aw-gemini-grad)"
              d="M11.04 19.32Q12 21.51 12 24q0-2.49.93-4.68.96-2.19 2.58-3.81t3.81-2.55Q21.51 12 24 12q-2.49 0-4.68-.93a12.3 12.3 0 0 1-3.81-2.58 12.3 12.3 0 0 1-2.58-3.81Q12 2.49 12 0q0 2.49-.96 4.68-.93 2.19-2.55 3.81a12.3 12.3 0 0 1-3.81 2.58Q2.49 12 0 12q2.49 0 4.68.96 2.19.93 3.81 2.55t2.55 3.81"
            />
          </svg>
        </span>
      );
  }
}

const COPY = {
  ar: {
    urlLabel: "رابط السيرفر (MCP)",
    copy: "نسخ",
    copied: "تم النسخ ✓",
    keysToggle: "المفاتيح والتطبيقات المرتبطة",
    createKey: "إنشاء مفتاح",
    creating: "جارٍ الإنشاء...",
    permFull: "تحكم كامل",
    permPrepare: "بدون إرسال",
    permReadonly: "قراءة فقط",
    keyReady: "تم إنشاء مفتاحك وتحديث الروابط تلقائياً — احفظه الآن:",
    copyKey: "نسخ المفتاح",
    copyJson: "نسخ JSON",
    loadingKeys: "جارٍ التحميل...",
    noKeys: "لا توجد مفاتيح نشطة بعد.",
    revoke: "إلغاء",
    lastUsed: "آخر استخدام",
    never: "لم يُستخدم بعد",
    schemaPending: "شغّل ملف 20261228000000_mcp_api_tokens.sql في Supabase لتفعيل المفاتيح.",
    needKeyHint: "للتثبيت المباشر، أنشئ مفتاحاً أولاً بنقرة واحدة:",
    scopeRead: "قراءة",
    scopeWrite: "تعديل",
    scopeSend: "إرسال",
    defaultKeyName: "تطبيق الذكاء الاصطناعي",
    apps: {
      claude: {
        name: "Claude",
        badge: "OAuth تلقائي",
        hint: "انسخ رابط السيرفر بالأعلى، ثم اضغط «فتح Claude» وألصقه في Add custom connector واضغط Connect.",
        cta: "فتح Claude",
      },
      chatgpt: {
        name: "ChatGPT",
        badge: "OAuth تلقائي",
        hint: "انسخ رابط السيرفر بالأعلى، ثم افتح ChatGPT → Apps & Connectors → Create وألصق الرابط واضغط Connect.",
        cta: "فتح ChatGPT",
      },
      cursor: {
        name: "Cursor",
        badge: "تثبيت بنقرة",
        hint: "اضغط للتثبيت التلقائي مباشرة داخل Cursor.",
        cta: "تثبيت في Cursor",
      },
      vscode: {
        name: "VS Code",
        badge: "تثبيت بنقرة",
        hint: "اضغط لإضافة السيرفر مباشرة إلى VS Code / Copilot.",
        cta: "تثبيت في VS Code",
      },
      antigravity: {
        name: "Gemini / Antigravity",
        badge: "JSON جاهز",
        hint: "انسخ كود الإعداد الجاهز وألصقه في إعدادات MCP.",
        cta: "نسخ إعداد MCP",
      },
    },
  },
  de: {
    urlLabel: "Server-URL (MCP)",
    copy: "Kopieren",
    copied: "Kopiert ✓",
    keysToggle: "Verbundene Schlüssel & Apps",
    createKey: "Schlüssel erstellen",
    creating: "Wird erstellt...",
    permFull: "Volle Rechte",
    permPrepare: "Ohne Versand",
    permReadonly: "Nur Lesen",
    keyReady: "Schlüssel bereit & automatisch eingefügt — jetzt sichern:",
    copyKey: "Schlüssel kopieren",
    copyJson: "JSON kopieren",
    loadingKeys: "Wird geladen...",
    noKeys: "Noch keine aktiven Schlüssel.",
    revoke: "Widerrufen",
    lastUsed: "Zuletzt genutzt",
    never: "Noch nie",
    schemaPending: "Führe 20261228000000_mcp_api_tokens.sql in Supabase aus.",
    needKeyHint: "Für die 1-Klick-Installation zuerst einen Schlüssel erstellen:",
    scopeRead: "Lesen",
    scopeWrite: "Bearbeiten",
    scopeSend: "Senden",
    defaultKeyName: "Meine KI-App",
    apps: {
      claude: {
        name: "Claude",
        badge: "Auto-OAuth",
        hint: "Server-URL oben kopieren, «Claude öffnen» klicken → Add custom connector → URL einfügen & Connect.",
        cta: "Claude öffnen",
      },
      chatgpt: {
        name: "ChatGPT",
        badge: "Auto-OAuth",
        hint: "Server-URL oben kopieren, ChatGPT → Apps & Connectors → Create öffnen & Connect klicken.",
        cta: "ChatGPT öffnen",
      },
      cursor: {
        name: "Cursor",
        badge: "1-Klick",
        hint: "Direkt mit einem Klick in Cursor installieren.",
        cta: "In Cursor installieren",
      },
      vscode: {
        name: "VS Code",
        badge: "1-Klick",
        hint: "Direkt zu VS Code / Copilot MCP hinzufügen.",
        cta: "In VS Code installieren",
      },
      antigravity: {
        name: "Gemini / Antigravity",
        badge: "JSON",
        hint: "Fertige MCP-Konfiguration kopieren und einfügen.",
        cta: "MCP-Config kopieren",
      },
    },
  },
  en: {
    urlLabel: "Server URL (MCP)",
    copy: "Copy",
    copied: "Copied ✓",
    keysToggle: "Connected Keys & Apps",
    createKey: "Create Key",
    creating: "Creating...",
    permFull: "Full Control",
    permPrepare: "No Sending",
    permReadonly: "Read Only",
    keyReady: "Your key is ready & auto-filled — copy it now:",
    copyKey: "Copy Key",
    copyJson: "Copy JSON",
    loadingKeys: "Loading...",
    noKeys: "No active keys yet.",
    revoke: "Revoke",
    lastUsed: "Last used",
    never: "Never",
    schemaPending: "Run 20261228000000_mcp_api_tokens.sql in Supabase to enable keys.",
    needKeyHint: "Create a personal key first in 1 click:",
    scopeRead: "Read",
    scopeWrite: "Write",
    scopeSend: "Send",
    defaultKeyName: "My AI App",
    apps: {
      claude: {
        name: "Claude",
        badge: "Auto OAuth",
        hint: "Copy the URL above, click «Open Claude» → Add custom connector → paste & click Connect.",
        cta: "Open Claude",
      },
      chatgpt: {
        name: "ChatGPT",
        badge: "Auto OAuth",
        hint: "Copy the URL above, open ChatGPT → Apps & Connectors → Create, paste & click Connect.",
        cta: "Open ChatGPT",
      },
      cursor: {
        name: "Cursor",
        badge: "1-Click",
        hint: "Install directly inside Cursor in one click.",
        cta: "Install in Cursor",
      },
      vscode: {
        name: "VS Code",
        badge: "1-Click",
        hint: "Add directly to VS Code / GitHub Copilot MCP.",
        cta: "Install in VS Code",
      },
      antigravity: {
        name: "Gemini / Antigravity",
        badge: "JSON",
        hint: "Copy the ready MCP JSON and paste into your MCP settings.",
        cta: "Copy MCP Config",
      },
    },
  },
  fr: {
    urlLabel: "URL du serveur (MCP)",
    copy: "Copier",
    copied: "Copié ✓",
    keysToggle: "Clés et applications connectées",
    createKey: "Créer une clé",
    creating: "Création...",
    permFull: "Complet",
    permPrepare: "Sans envoi",
    permReadonly: "Lecture seule",
    keyReady: "Clé prête et insérée automatiquement — copiez-la maintenant :",
    copyKey: "Copier la clé",
    copyJson: "Copier JSON",
    loadingKeys: "Chargement...",
    noKeys: "Aucune clé active.",
    revoke: "Révoquer",
    lastUsed: "Dernière utilisation",
    never: "Jamais",
    schemaPending: "Exécutez 20261228000000_mcp_api_tokens.sql dans Supabase.",
    needKeyHint: "Créez d'abord une clé en un clic :",
    scopeRead: "Lecture",
    scopeWrite: "Écriture",
    scopeSend: "Envoi",
    defaultKeyName: "Mon application IA",
    apps: {
      claude: {
        name: "Claude",
        badge: "OAuth auto",
        hint: "Copiez l'URL ci-dessus, cliquez sur «Ouvrir Claude» → Add custom connector → collez et cliquez sur Connect.",
        cta: "Ouvrir Claude",
      },
      chatgpt: {
        name: "ChatGPT",
        badge: "OAuth auto",
        hint: "Copiez l'URL ci-dessus, ouvrez ChatGPT → Apps & Connectors → Create et cliquez sur Connect.",
        cta: "Ouvrir ChatGPT",
      },
      cursor: {
        name: "Cursor",
        badge: "1 clic",
        hint: "Installation directe en un clic dans Cursor.",
        cta: "Installer dans Cursor",
      },
      vscode: {
        name: "VS Code",
        badge: "1 clic",
        hint: "Ajouter directement à VS Code / Copilot MCP.",
        cta: "Installer dans VS Code",
      },
      antigravity: {
        name: "Gemini / Antigravity",
        badge: "JSON",
        hint: "Copiez la configuration MCP prête à coller.",
        cta: "Copier config MCP",
      },
    },
  },
} as const;

const APPS: AppId[] = ["claude", "chatgpt", "cursor", "vscode", "antigravity"];

/**
 * Ultra-simple, real-logo AI/MCP connection card embedded inside /settings/profile.
 * Zero extra Supabase queries on initial page load — tokens load lazily only when
 * the user opens the keys drawer or creates a key.
 */
export function ProfileMcpCard({ mcpEndpoint }: { mcpEndpoint: string }) {
  const { lang } = useI18n();
  const c = COPY[lang] ?? COPY.en;
  const locale = { de: "de-DE", en: "en-GB", fr: "fr-FR", ar: "ar-EG" }[lang] ?? "en-GB";

  const [selectedApp, setSelectedApp] = useState<AppId>("claude");
  const [keysOpen, setKeysOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [loadingTokens, setLoadingTokens] = useState(false);
  const [tokens, setTokens] = useState<McpTokenRecord[]>([]);
  const [schemaPending, setSchemaPending] = useState(false);

  const [preset, setPreset] = useState<PermissionPreset>("full");
  const [creating, setCreating] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [freshToken, setFreshToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const loadTokens = useCallback(async () => {
    if (loaded || loadingTokens) return;
    setLoadingTokens(true);
    try {
      const res = await fetch("/api/settings/mcp-tokens", { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as {
          tokens?: McpTokenRecord[];
          schemaPending?: boolean;
        };
        setTokens(Array.isArray(data.tokens) ? data.tokens : []);
        setSchemaPending(Boolean(data.schemaPending));
        setLoaded(true);
      }
    } catch {
      /* ignore transient fetch error */
    } finally {
      setLoadingTokens(false);
    }
  }, [loaded, loadingTokens]);

  useEffect(() => {
    const syncHash = () => {
      if (window.location.hash === "#mcp") {
        setKeysOpen(true);
        void loadTokens();
      }
    };
    const timer = window.setTimeout(syncHash, 0);
    window.addEventListener("hashchange", syncHash);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("hashchange", syncHash);
    };
  }, [loadTokens]);

  const toggleKeys = () => {
    setKeysOpen((prev) => {
      const next = !prev;
      if (next && !loaded) void loadTokens();
      return next;
    });
  };

  const tokenValue = freshToken ?? "aw_mcp_YOUR_KEY";

  const copyText = async (id: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
    } catch {
      /* clipboard unavailable */
    }
  };

  const handleGenerate = async (customLabel?: string) => {
    setCreating(true);
    setError(null);
    try {
      const label = customLabel ?? `${c.apps[selectedApp].name}`;
      const res = await fetch("/api/settings/mcp-tokens", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: label,
          scopes: PRESET_SCOPES[preset],
          expiresInDays: null,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        token?: McpTokenRecord;
        rawToken?: string;
      };
      if (!res.ok || !data.token || !data.rawToken) {
        setError(data.error ?? "Could not create MCP key.");
        return;
      }
      setTokens((prev) => [data.token!, ...prev]);
      setLoaded(true);
      setFreshToken(data.rawToken);
    } catch {
      setError("Network error while creating key.");
    } finally {
      setCreating(false);
    }
  };

  const handleRevoke = async (tokenId: string) => {
    setRevokingId(tokenId);
    setError(null);
    try {
      const res = await fetch("/api/settings/mcp-tokens", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tokenId }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setError(data.error ?? "Could not revoke key.");
        return;
      }
      setTokens((prev) => prev.filter((item) => item.id !== tokenId));
    } catch {
      setError("Network error while revoking key.");
    } finally {
      setRevokingId(null);
    }
  };

  const jsonConfig = useMemo(
    () =>
      JSON.stringify(
        {
          mcpServers: {
            ausbildungsweg: {
              url: mcpEndpoint,
              headers: { Authorization: `Bearer ${tokenValue}` },
            },
          },
        },
        null,
        2,
      ),
    [mcpEndpoint, tokenValue],
  );

  const cursorDeepLink = useMemo(() => {
    const cfg = JSON.stringify({
      url: mcpEndpoint,
      headers: { Authorization: `Bearer ${tokenValue}` },
    });
    return `cursor://anysphere.cursor-deeplink/mcp/install?name=ausbildungsweg&config=${encodeURIComponent(toBase64Utf8(cfg))}`;
  }, [mcpEndpoint, tokenValue]);

  const vscodeDeepLink = useMemo(() => {
    const cfg = JSON.stringify({
      name: "ausbildungsweg",
      type: "http",
      url: mcpEndpoint,
      headers: { Authorization: `Bearer ${tokenValue}` },
    });
    return `vscode:mcp/install?${encodeURIComponent(cfg)}`;
  }, [mcpEndpoint, tokenValue]);

  const app = c.apps[selectedApp];
  const needsManualKey =
    selectedApp === "cursor" || selectedApp === "vscode" || selectedApp === "antigravity";

  const appHref =
    selectedApp === "claude"
      ? "https://claude.ai/settings/connectors"
      : selectedApp === "chatgpt"
        ? "https://chatgpt.com/#settings/Connectors"
        : selectedApp === "cursor"
          ? cursorDeepLink
          : selectedApp === "vscode"
            ? vscodeDeepLink
            : null;

  const fmtDate = (iso: string | null) =>
    iso ? new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(new Date(iso)) : c.never;
  const scopeLabel = (s: McpScope) =>
    s === "send" ? c.scopeSend : s === "write" ? c.scopeWrite : c.scopeRead;

  return (
    <div className="space-y-4">
      {/* 1. Single clean Server URL copy bar */}
      <div
        dir="ltr"
        className="flex items-center justify-between gap-2 rounded-2xl border border-line bg-surface-2/40 px-3.5 py-2.5"
      >
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-faint">
            {c.urlLabel}
          </p>
          <code className="block truncate font-mono text-xs font-semibold text-ink sm:text-sm">
            {mcpEndpoint}
          </code>
        </div>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => void copyText("url", mcpEndpoint)}
          className="shrink-0"
        >
          {copiedId === "url" ? <Check size={14} /> : <Copy size={14} />}
          {copiedId === "url" ? c.copied : c.copy}
        </Button>
      </div>

      {/* 2. Real-logo app selector (5 clean tiles) */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
        {APPS.map((id) => {
          const item = c.apps[id];
          const active = selectedApp === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setSelectedApp(id)}
              className={`flex flex-col items-center gap-2 rounded-2xl border px-3 py-3 text-center transition-all ${
                active
                  ? "border-accent bg-accent-soft/30 ring-1 ring-accent/25"
                  : "border-line bg-surface-2/25 hover:border-line-strong hover:bg-surface-2/55"
              }`}
            >
              <BrandLogo id={id} />
              <div className="min-w-0">
                <p className="truncate text-xs font-bold text-ink">{item.name}</p>
                <p className="truncate text-[10px] text-muted">{item.badge}</p>
              </div>
            </button>
          );
        })}
      </div>

      {/* 3. Single compact action bar for the selected app */}
      <div className="flex flex-col gap-3 rounded-2xl border border-line bg-surface-2/30 p-3.5 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs leading-5 text-ink-soft">
          {needsManualKey && !freshToken ? c.needKeyHint : app.hint}
        </p>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {needsManualKey && !freshToken ? (
            <Button
              variant="primary"
              size="sm"
              disabled={creating || schemaPending}
              onClick={() => void handleGenerate(app.name)}
            >
              <KeyRound size={14} />
              {creating ? c.creating : c.createKey}
            </Button>
          ) : appHref ? (
            <a
              href={appHref}
              target={selectedApp === "claude" || selectedApp === "chatgpt" ? "_blank" : undefined}
              rel={
                selectedApp === "claude" || selectedApp === "chatgpt"
                  ? "noopener noreferrer"
                  : undefined
              }
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl bg-accent px-4 text-xs font-bold text-white shadow-sm transition-opacity hover:opacity-95"
            >
              <span>{app.cta}</span>
              <ExternalLink size={13} />
            </a>
          ) : (
            <Button
              variant="primary"
              size="sm"
              onClick={() => void copyText("json-cfg", jsonConfig)}
            >
              {copiedId === "json-cfg" ? <Check size={14} /> : <Copy size={14} />}
              {copiedId === "json-cfg" ? c.copied : app.cta}
            </Button>
          )}
        </div>
      </div>

      {/* Fresh key confirmation (shown only immediately after creating a key) */}
      {freshToken && (
        <div className="rounded-2xl border border-success/35 bg-success-soft/25 p-3">
          <p className="text-xs font-bold text-success">{c.keyReady}</p>
          <div className="mt-2 flex flex-wrap items-center gap-2 rounded-xl border border-success/30 bg-surface px-3 py-2">
            <code dir="ltr" className="min-w-0 flex-1 break-all font-mono text-xs font-bold text-ink">
              {freshToken}
            </code>
            <Button variant="secondary" size="sm" onClick={() => void copyText("fresh-key", freshToken)}>
              {copiedId === "fresh-key" ? <Check size={13} /> : <Copy size={13} />}
              {copiedId === "fresh-key" ? c.copied : c.copyKey}
            </Button>
          </div>
        </div>
      )}

      {error && (
        <p className="rounded-xl border border-danger/30 bg-danger-soft/40 px-3 py-2 text-xs font-semibold text-danger">
          {error}
        </p>
      )}

      {/* 4. Collapsible Keys & Connected Apps drawer (lazy-loaded on click) */}
      <div className="rounded-2xl border border-line bg-surface">
        <button
          type="button"
          onClick={toggleKeys}
          className="flex w-full items-center justify-between gap-2 px-4 py-3 text-start text-xs font-bold text-ink-soft transition-colors hover:text-ink"
        >
          <span className="flex items-center gap-2">
            <Shield size={14} className="text-accent" />
            <span>{c.keysToggle}</span>
            {loaded && (
              <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[10px] font-bold tabular-nums text-muted">
                {tokens.length} / 5
              </span>
            )}
          </span>
          <ChevronDown
            size={15}
            className={`shrink-0 transition-transform duration-150 ${keysOpen ? "rotate-180" : ""}`}
          />
        </button>

        {keysOpen && (
          <div className="space-y-3 border-t border-line px-4 py-3.5">
            {schemaPending && (
              <p className="flex items-center gap-2 rounded-xl bg-warning-soft/50 px-3 py-2 text-xs text-warning">
                <AlertTriangle size={14} className="shrink-0" />
                <span>{c.schemaPending}</span>
              </p>
            )}

            {/* Compact permission pills + Create Key button */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    ["full", c.permFull],
                    ["prepare", c.permPrepare],
                    ["readonly", c.permReadonly],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setPreset(key)}
                    className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                      preset === key
                        ? "border-accent bg-accent-soft/60 text-accent"
                        : "border-line bg-surface-2/40 text-muted hover:text-ink"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <Button
                variant="secondary"
                size="sm"
                disabled={creating || schemaPending || tokens.length >= 5}
                onClick={() => void handleGenerate()}
              >
                <KeyRound size={13} />
                {creating ? c.creating : c.createKey}
              </Button>
            </div>

            {loadingTokens ? (
              <p className="flex items-center gap-2 py-1 text-xs text-muted">
                <Loader2 size={13} className="animate-spin" />
                {c.loadingKeys}
              </p>
            ) : tokens.length === 0 ? (
              <p className="py-1 text-xs text-muted">{c.noKeys}</p>
            ) : (
              <ul className="divide-y divide-line">
                {tokens.map((tok) => (
                  <li
                    key={tok.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-bold text-ink">{tok.name}</span>
                        <code
                          dir="ltr"
                          className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[11px] text-muted"
                        >
                          {tok.token_prefix}…
                        </code>
                      </div>
                      <p className="mt-0.5 text-[11px] text-muted">
                        {c.lastUsed}: {fmtDate(tok.last_used_at)}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {tok.scopes.map((sc) => (
                        <span
                          key={sc}
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            sc === "send"
                              ? "bg-warning-soft text-warning"
                              : sc === "write"
                                ? "bg-accent-soft text-accent"
                                : "bg-surface-2 text-ink-soft"
                          }`}
                        >
                          {scopeLabel(sc)}
                        </span>
                      ))}
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={revokingId === tok.id}
                        onClick={() => void handleRevoke(tok.id)}
                        className="text-danger hover:bg-danger-soft"
                      >
                        <Trash2 size={13} />
                        {revokingId === tok.id ? "…" : c.revoke}
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
