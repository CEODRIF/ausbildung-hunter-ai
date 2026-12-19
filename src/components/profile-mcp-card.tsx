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
  Plug,
  Shield,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import { Button, Input } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import type { McpScope, McpTokenRecord } from "@/lib/mcp/tokens";

type PermissionPreset = "full" | "prepare" | "readonly";
type AppId = "claude" | "chatgpt" | "cursor" | "vscode" | "antigravity" | "other";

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

function AppLogo({ id, size = "md" }: { id: AppId; size?: "sm" | "md" }) {
  const box = size === "sm" ? "h-8 w-8 rounded-xl" : "h-10 w-10 rounded-xl";
  const svg = size === "sm" ? "h-4 w-4" : "h-5 w-5";
  switch (id) {
    case "claude":
      return (
        <span className={`flex shrink-0 items-center justify-center bg-[#D97757]/15 text-[#D97757] ${box}`}>
          <svg viewBox="0 0 24 24" className={svg} fill="currentColor" aria-hidden="true">
            <path d="M12 2.2l1.85 6.3 5.95-2.85-3.45 5.6 5.95 2.75-6.55.9 1.65 6.4L12 17.55 6.6 21.3l1.65-6.4-6.55-.9 5.95-2.75-3.45-5.6 5.95 2.85L12 2.2z" />
          </svg>
        </span>
      );
    case "chatgpt":
      return (
        <span className={`flex shrink-0 items-center justify-center bg-[#10A37F]/15 text-[#10A37F] ${box}`}>
          <svg viewBox="0 0 24 24" className={svg} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 3.2a4.4 4.4 0 0 1 3.8 2.2 4.4 4.4 0 0 1 4.1 6.1 4.4 4.4 0 0 1-1.9 6 4.4 4.4 0 0 1-6 1.9 4.4 4.4 0 0 1-6-1.9 4.4 4.4 0 0 1-1.9-6 4.4 4.4 0 0 1 4.1-6.1A4.4 4.4 0 0 1 12 3.2Z" />
            <polygon points="12 8.2 15.3 10.1 15.3 13.9 12 15.8 8.7 13.9 8.7 10.1" />
          </svg>
        </span>
      );
    case "cursor":
      return (
        <span className={`flex shrink-0 items-center justify-center bg-ink/10 text-ink ${box}`}>
          <svg viewBox="0 0 24 24" className={svg} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 2.5 20.5 7.2v9.6L12 21.5 3.5 16.8V7.2L12 2.5Z" />
            <path d="M12 12 20.5 7.2M12 12v9.5M12 12 3.5 7.2" />
            <path d="M12 7.2 16.5 12 12 14.6" fill="currentColor" stroke="none" />
          </svg>
        </span>
      );
    case "vscode":
      return (
        <span className={`flex shrink-0 items-center justify-center bg-[#007ACC]/15 text-[#007ACC] ${box}`}>
          <svg viewBox="0 0 24 24" className={svg} fill="currentColor" aria-hidden="true">
            <path d="M17.6 2.6 9.9 9.7 5.2 6.2 3 7.3v9.4l2.2 1.1 4.7-3.5 7.7 7.1 3.4-1.6V4.2l-3.4-1.6Zm-.6 4.9v9l-5-4.5 5-4.5Z" />
          </svg>
        </span>
      );
    case "antigravity":
      return (
        <span className={`flex shrink-0 items-center justify-center bg-[#4285F4]/15 text-[#4285F4] ${box}`}>
          <svg viewBox="0 0 24 24" className={svg} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 3 4.5 20h3.3l1.6-3.8h5.2L16.2 20h3.3L12 3Z" />
            <path d="M10.4 13.4 12 9.4l1.6 4" />
          </svg>
        </span>
      );
    default:
      return (
        <span className={`flex shrink-0 items-center justify-center bg-accent-soft text-accent ${box}`}>
          <Plug size={size === "sm" ? 15 : 18} />
        </span>
      );
  }
}

const COPY = {
  ar: {
    collapsedSummary: "اربط حسابك مع Claude أو ChatGPT أو Cursor أو VS Code وتحكم ببحثك وتقديماتك مباشرة.",
    openPanel: "إعداد الربط",
    closePanel: "إخفاء",
    step1Badge: "الخطوة 1",
    step1Title: "اختر تطبيق الذكاء الاصطناعي",
    step1Desc: "في Claude وChatGPT يكفي لصق رابط السيرفر والضغط على Connect. للتطبيقات الأخرى أنشئ مفتاحاً بالأسفل.",
    step2Badge: "الخطوة 2 (اختياري لـ Cursor / VS Code / Antigravity)",
    step2Title: "إنشاء مفتاح ربط شخصي",
    step2Desc: "مفتاح مشفّر لحسابك فقط ويمكنك إلغاؤه في أي وقت.",
    quickGenerateBtn: "إنشاء مفتاح ربط",
    creating: "جارٍ الإنشاء...",
    advancedToggle: "تخصيص الاسم أو الصلاحيات",
    nameLabel: "اسم التطبيق أو الجهاز",
    namePlaceholder: "مثال: Cursor أو Claude Desktop",
    permLabel: "الصلاحيات",
    permFull: "تحكم كامل (مع الإرسال)",
    permPrepare: "تحضير فقط (بدون إرسال)",
    permReadonly: "قراءة فقط",
    expiryLabel: "الصلاحية",
    expNever: "بدون انتهاء",
    exp30: "30 يوماً",
    exp90: "90 يوماً",
    keyReadyTitle: "مفتاحك جاهز وتم إدراجه تلقائياً في الروابط!",
    keyReadyWarn: "احفظ نسخة منه الآن — لن يُعرض مرة أخرى بعد إغلاق الصفحة.",
    copyKey: "نسخ المفتاح",
    copyUrl: "نسخ رابط السيرفر",
    copyHeader: "نسخ Bearer",
    copyConfig: "نسخ JSON",
    copied: "تم النسخ ✓",
    apps: {
      claude: {
        name: "Claude",
        tag: "ربط تلقائي (OAuth)",
        desc: "الصق رابط السيرفر فقط في Claude Connectors وستفتح صفحة تسجيل الدخول والموافقة تلقائياً.",
        cta: "فتح Claude Connectors",
        steps: [
          "انسخ رابط السيرفر ثم افتح Claude Connectors → Add custom connector.",
          "الصق الرابط واضغط Connect لتسجيل الدخول والموافقة بنقرة واحدة.",
        ],
      },
      chatgpt: {
        name: "ChatGPT",
        tag: "ربط تلقائي (OAuth)",
        desc: "أضف AusbildungsWeg كـ MCP Connector في ChatGPT مع موافقة تلقائية.",
        cta: "فتح إعدادات ChatGPT",
        steps: [
          "انسخ رابط السيرفر ثم افتح ChatGPT → Apps & Connectors → Create.",
          "الصق الرابط واضغط Connect للموافقة تلقائياً (أو استخدم Bearer Token).",
        ],
      },
      cursor: {
        name: "Cursor",
        tag: "تثبيت بنقرة",
        desc: "تثبيت تلقائي مباشر داخل Cursor.",
        cta: "تثبيت في Cursor",
        steps: [
          "أنشئ مفتاحاً بالأسفل ثم اضغط «تثبيت في Cursor».",
          "وافق داخل Cursor وسيعمل فوراً مع حسابك.",
        ],
      },
      vscode: {
        name: "VS Code",
        tag: "تثبيت بنقرة",
        desc: "اربط VS Code / Copilot MCP بحسابك بنقرة واحدة.",
        cta: "تثبيت في VS Code",
        steps: [
          "أنشئ مفتاحاً بالأسفل ثم اضغط «تثبيت في VS Code».",
          "أكّد الإضافة داخل VS Code.",
        ],
      },
      antigravity: {
        name: "Antigravity",
        tag: "إعداد JSON جاهز",
        desc: "انسخ كود الإعداد الجاهز وألصقه في إعدادات MCP داخل Antigravity.",
        cta: "نسخ إعداد Antigravity",
        steps: [
          "أنشئ مفتاحاً بالأسفل ثم اضغط «نسخ إعداد Antigravity».",
          "ألصقه في إعدادات MCP Servers.",
        ],
      },
      other: {
        name: "تطبيق آخر",
        tag: "Streamable HTTP",
        desc: "يعمل مع Windsurf وClaude Code وGemini CLI وأي عميل MCP.",
        cta: "نسخ رابط السيرفر",
        steps: [
          "استخدم رابط السيرفر عبر بروتوكول Streamable HTTP.",
          "أضف ترويسة Authorization: Bearer + مفتاحك الخاص.",
        ],
      },
    },
    activeKeysTitle: "المفاتيح والتطبيقات المرتبطة بحسابك",
    loadingKeys: "جارٍ تحميل المفاتيح...",
    noKeys: "لا توجد مفاتيح نشطة بعد.",
    revoke: "إلغاء",
    revoking: "...",
    lastUsed: "آخر استخدام",
    never: "لم يُستخدم بعد",
    schemaPendingTitle: "بانتظار تشغيل ملف SQL في Supabase",
    schemaPendingBody: "شغّل ملف 20261228000000_mcp_api_tokens.sql في Supabase SQL Editor لتفعيل المفاتيح.",
    scopeRead: "قراءة",
    scopeWrite: "تعديل",
    scopeSend: "إرسال",
    defaultKeyName: "تطبيق الذكاء الاصطناعي",
  },
  de: {
    collapsedSummary: "Verbinde dein Konto mit Claude, ChatGPT, Cursor oder VS Code und steuere alles per KI.",
    openPanel: "Verbindung einrichten",
    closePanel: "Einklappen",
    step1Badge: "Schritt 1",
    step1Title: "KI-App auswählen",
    step1Desc: "Bei Claude & ChatGPT reicht die Server-URL (OAuth-Login öffnet automatisch). Für andere Apps unten einen Schlüssel erstellen.",
    step2Badge: "Schritt 2 (für Cursor / VS Code / Antigravity)",
    step2Title: "Persönlichen Schlüssel erstellen",
    step2Desc: "Verschlüsselter Schlüssel nur für dein Konto — jederzeit widerrufbar.",
    quickGenerateBtn: "Schlüssel erstellen",
    creating: "Wird erstellt...",
    advancedToggle: "Name oder Rechte anpassen",
    nameLabel: "Name der Verbindung",
    namePlaceholder: "z. B. Cursor oder Claude Desktop",
    permLabel: "Berechtigung",
    permFull: "Volle Kontrolle (inkl. Versand)",
    permPrepare: "Nur Vorbereitung (kein Versand)",
    permReadonly: "Nur Lesen",
    expiryLabel: "Gültigkeit",
    expNever: "Unbegrenzt",
    exp30: "30 Tage",
    exp90: "90 Tage",
    keyReadyTitle: "Schlüssel bereit — automatisch in alle Links eingesetzt!",
    keyReadyWarn: "Jetzt kopieren — wird nach dem Schließen nicht erneut angezeigt.",
    copyKey: "Schlüssel kopieren",
    copyUrl: "Server-URL kopieren",
    copyHeader: "Bearer kopieren",
    copyConfig: "JSON kopieren",
    copied: "Kopiert ✓",
    apps: {
      claude: {
        name: "Claude",
        tag: "1-Klick-Login (OAuth)",
        desc: "Server-URL in Claude Connectors einfügen — Login & Freigabe öffnen automatisch.",
        cta: "Claude Connectors öffnen",
        steps: [
          "Server-URL kopieren und Claude Connectors → Add custom connector öffnen.",
          "URL einfügen und «Connect» klicken.",
        ],
      },
      chatgpt: {
        name: "ChatGPT",
        tag: "1-Klick-Login (OAuth)",
        desc: "AusbildungsWeg als MCP-Connector in ChatGPT hinzufügen.",
        cta: "ChatGPT-Einstellungen öffnen",
        steps: [
          "Server-URL kopieren und ChatGPT → Apps & Connectors → Create öffnen.",
          "URL einfügen und «Connect» klicken (oder Bearer-Token nutzen).",
        ],
      },
      cursor: {
        name: "Cursor",
        tag: "1-Klick-Install",
        desc: "Direkte 1-Klick-Einrichtung in Cursor.",
        cta: "In Cursor installieren",
        steps: [
          "Unten Schlüssel erstellen und «In Cursor installieren» klicken.",
          "In Cursor bestätigen.",
        ],
      },
      vscode: {
        name: "VS Code",
        tag: "1-Klick-Install",
        desc: "VS Code / Copilot MCP direkt verbinden.",
        cta: "In VS Code installieren",
        steps: [
          "Unten Schlüssel erstellen und «In VS Code installieren» klicken.",
          "In VS Code bestätigen.",
        ],
      },
      antigravity: {
        name: "Antigravity",
        tag: "JSON-Config",
        desc: "Fertiges MCP-JSON kopieren und einfügen.",
        cta: "Antigravity-Config kopieren",
        steps: [
          "Unten Schlüssel erstellen und Config kopieren.",
          "In den MCP-Einstellungen einfügen.",
        ],
      },
      other: {
        name: "Andere App",
        tag: "Streamable HTTP",
        desc: "Kompatibel mit Windsurf, Claude Code, Gemini CLI und jedem MCP-Client.",
        cta: "Server-URL kopieren",
        steps: [
          "Server-URL als Streamable-HTTP-Endpunkt verwenden.",
          "Header Authorization: Bearer + Schlüssel setzen.",
        ],
      },
    },
    activeKeysTitle: "Verbundene Schlüssel & Apps",
    loadingKeys: "Schlüssel werden geladen...",
    noKeys: "Noch keine aktiven Schlüssel.",
    revoke: "Widerrufen",
    revoking: "...",
    lastUsed: "Zuletzt genutzt",
    never: "Noch nie",
    schemaPendingTitle: "Supabase SQL-Migration ausstehend",
    schemaPendingBody: "Führe 20261228000000_mcp_api_tokens.sql im Supabase SQL Editor aus.",
    scopeRead: "Lesen",
    scopeWrite: "Bearbeiten",
    scopeSend: "Senden",
    defaultKeyName: "Meine KI-App",
  },
  en: {
    collapsedSummary: "Connect your account to Claude, ChatGPT, Cursor, or VS Code to manage searches and applications via AI.",
    openPanel: "Set Up Connection",
    closePanel: "Hide",
    step1Badge: "Step 1",
    step1Title: "Pick Your AI App",
    step1Desc: "For Claude & ChatGPT, just paste the Server URL and click Connect (automatic OAuth). For other apps, create a key below.",
    step2Badge: "Step 2 (optional for Cursor / VS Code / Antigravity)",
    step2Title: "Create a Personal Access Key",
    step2Desc: "Encrypted key scoped only to your account — revoke anytime.",
    quickGenerateBtn: "Create Connection Key",
    creating: "Creating...",
    advancedToggle: "Customize name or permissions",
    nameLabel: "App or device name",
    namePlaceholder: "e.g. Cursor or Claude Desktop",
    permLabel: "Permissions",
    permFull: "Full Control (including send)",
    permPrepare: "Prepare Only (no sending)",
    permReadonly: "Read Only",
    expiryLabel: "Expiration",
    expNever: "Never",
    exp30: "30 days",
    exp90: "90 days",
    keyReadyTitle: "Your key is ready & auto-filled into all links!",
    keyReadyWarn: "Copy it now — it won't be shown again after you leave.",
    copyKey: "Copy Key",
    copyUrl: "Copy Server URL",
    copyHeader: "Copy Bearer",
    copyConfig: "Copy JSON",
    copied: "Copied ✓",
    apps: {
      claude: {
        name: "Claude",
        tag: "1-Click OAuth",
        desc: "Paste the Server URL in Claude Connectors — sign-in & approval opens automatically.",
        cta: "Open Claude Connectors",
        steps: [
          "Copy the Server URL, then open Claude Connectors → Add custom connector.",
          "Paste the URL and click Connect.",
        ],
      },
      chatgpt: {
        name: "ChatGPT",
        tag: "1-Click OAuth",
        desc: "Add AusbildungsWeg as an MCP Connector in ChatGPT with automatic OAuth.",
        cta: "Open ChatGPT Settings",
        steps: [
          "Copy the Server URL, then open ChatGPT → Apps & Connectors → Create.",
          "Paste the URL and click Connect (or use a Bearer token).",
        ],
      },
      cursor: {
        name: "Cursor",
        tag: "1-Click Install",
        desc: "Direct 1-click install inside Cursor.",
        cta: "Install in Cursor",
        steps: [
          "Create a key below, then click «Install in Cursor».",
          "Confirm inside Cursor.",
        ],
      },
      vscode: {
        name: "VS Code",
        tag: "1-Click Install",
        desc: "Connect VS Code / Copilot MCP in one click.",
        cta: "Install in VS Code",
        steps: [
          "Create a key below, then click «Install in VS Code».",
          "Confirm inside VS Code.",
        ],
      },
      antigravity: {
        name: "Antigravity",
        tag: "Ready JSON",
        desc: "Copy the pre-filled MCP JSON into Antigravity.",
        cta: "Copy Antigravity Config",
        steps: [
          "Create a key below, then click «Copy Antigravity Config».",
          "Paste into Antigravity MCP Servers settings.",
        ],
      },
      other: {
        name: "Other App",
        tag: "Streamable HTTP",
        desc: "Works with Windsurf, Claude Code, Gemini CLI, and any MCP client.",
        cta: "Copy Server URL",
        steps: [
          "Use the Server URL over Streamable HTTP.",
          "Pass header Authorization: Bearer + your key.",
        ],
      },
    },
    activeKeysTitle: "Connected Keys & Apps",
    loadingKeys: "Loading keys...",
    noKeys: "No active keys yet.",
    revoke: "Revoke",
    revoking: "...",
    lastUsed: "Last used",
    never: "Never",
    schemaPendingTitle: "Supabase SQL migration pending",
    schemaPendingBody: "Run 20261228000000_mcp_api_tokens.sql in Supabase SQL Editor.",
    scopeRead: "Read",
    scopeWrite: "Write",
    scopeSend: "Send",
    defaultKeyName: "My AI App",
  },
  fr: {
    collapsedSummary: "Connectez votre compte à Claude, ChatGPT, Cursor ou VS Code pour piloter vos candidatures par IA.",
    openPanel: "Configurer",
    closePanel: "Masquer",
    step1Badge: "Étape 1",
    step1Title: "Choisissez votre application IA",
    step1Desc: "Pour Claude et ChatGPT, collez simplement l'URL (OAuth automatique). Pour les autres outils, créez une clé ci-dessous.",
    step2Badge: "Étape 2 (optionnel pour Cursor / VS Code / Antigravity)",
    step2Title: "Créer une clé personnelle",
    step2Desc: "Clé chiffrée liée uniquement à votre compte — révocable à tout moment.",
    quickGenerateBtn: "Créer une clé",
    creating: "Création...",
    advancedToggle: "Personnaliser le nom ou les droits",
    nameLabel: "Nom de l'application",
    namePlaceholder: "ex. Cursor ou Claude Desktop",
    permLabel: "Autorisations",
    permFull: "Contrôle complet (avec envoi)",
    permPrepare: "Préparation seule (sans envoi)",
    permReadonly: "Lecture seule",
    expiryLabel: "Expiration",
    expNever: "Jamais",
    exp30: "30 jours",
    exp90: "90 jours",
    keyReadyTitle: "Votre clé est prête et insérée dans tous les liens !",
    keyReadyWarn: "Copiez-la maintenant — elle ne sera plus affichée ensuite.",
    copyKey: "Copier la clé",
    copyUrl: "Copier l'URL",
    copyHeader: "Copier Bearer",
    copyConfig: "Copier JSON",
    copied: "Copié ✓",
    apps: {
      claude: {
        name: "Claude",
        tag: "OAuth auto",
        desc: "Collez l'URL dans Claude Connectors — la page de connexion s'ouvre automatiquement.",
        cta: "Ouvrir Claude Connectors",
        steps: [
          "Copiez l'URL puis ouvrez Claude Connectors → Add custom connector.",
          "Collez l'URL et cliquez sur Connect.",
        ],
      },
      chatgpt: {
        name: "ChatGPT",
        tag: "OAuth auto",
        desc: "Ajoutez AusbildungsWeg comme connecteur MCP dans ChatGPT.",
        cta: "Ouvrir ChatGPT",
        steps: [
          "Copiez l'URL puis ouvrez ChatGPT → Apps & Connectors → Create.",
          "Collez l'URL et cliquez sur Connect (ou utilisez un Bearer Token).",
        ],
      },
      cursor: {
        name: "Cursor",
        tag: "1 clic",
        desc: "Installation directe en 1 clic dans Cursor.",
        cta: "Installer dans Cursor",
        steps: [
          "Créez une clé ci-dessous puis cliquez sur «Installer dans Cursor».",
          "Confirmez dans Cursor.",
        ],
      },
      vscode: {
        name: "VS Code",
        tag: "1 clic",
        desc: "Connectez VS Code / Copilot MCP en un clic.",
        cta: "Installer dans VS Code",
        steps: [
          "Créez une clé ci-dessous puis cliquez sur «Installer dans VS Code».",
          "Validez dans VS Code.",
        ],
      },
      antigravity: {
        name: "Antigravity",
        tag: "JSON prêt",
        desc: "Copiez le bloc JSON pré-rempli dans Antigravity.",
        cta: "Copier config Antigravity",
        steps: [
          "Créez une clé ci-dessous puis copiez la configuration.",
          "Collez-la dans les réglages MCP.",
        ],
      },
      other: {
        name: "Autre outil",
        tag: "Streamable HTTP",
        desc: "Compatible avec Windsurf, Claude Code, Gemini CLI et tout client MCP.",
        cta: "Copier l'URL",
        steps: [
          "Utilisez l'URL en mode Streamable HTTP.",
          "Ajoutez l'en-tête Authorization: Bearer + votre clé.",
        ],
      },
    },
    activeKeysTitle: "Clés et applications connectées",
    loadingKeys: "Chargement...",
    noKeys: "Aucune clé active pour le moment.",
    revoke: "Révoquer",
    revoking: "...",
    lastUsed: "Dernière utilisation",
    never: "Jamais",
    schemaPendingTitle: "Migration SQL Supabase en attente",
    schemaPendingBody: "Exécutez 20261228000000_mcp_api_tokens.sql dans Supabase SQL Editor.",
    scopeRead: "Lecture",
    scopeWrite: "Écriture",
    scopeSend: "Envoi",
    defaultKeyName: "Mon application IA",
  },
} as const;

const APP_ORDER: AppId[] = ["claude", "chatgpt", "cursor", "vscode", "antigravity", "other"];

/**
 * Lazy-loaded MCP AI connection section embedded inside /settings/profile.
 * Performs ZERO Supabase queries until the user opens it (or navigates to #mcp).
 */
export function ProfileMcpCard({ mcpEndpoint }: { mcpEndpoint: string }) {
  const { lang } = useI18n();
  const c = COPY[lang] ?? COPY.en;
  const locale = { de: "de-DE", en: "en-GB", fr: "fr-FR", ar: "ar-EG" }[lang] ?? "en-GB";

  const [expanded, setExpanded] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [loadingTokens, setLoadingTokens] = useState(false);
  const [tokens, setTokens] = useState<McpTokenRecord[]>([]);
  const [schemaPending, setSchemaPending] = useState(false);

  const [showAdvanced, setShowAdvanced] = useState(false);
  const [name, setName] = useState("");
  const [preset, setPreset] = useState<PermissionPreset>("full");
  const [expiry, setExpiry] = useState<"never" | "30" | "90">("never");
  const [creating, setCreating] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [freshToken, setFreshToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [selectedApp, setSelectedApp] = useState<AppId>("claude");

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
      /* ignore transient error — user can retry */
    } finally {
      setLoadingTokens(false);
    }
  }, [loaded, loadingTokens]);

  // Auto-open if user lands directly on /settings/profile#mcp
  useEffect(() => {
    const syncHash = () => {
      if (window.location.hash === "#mcp") {
        setExpanded(true);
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

  const toggleExpanded = () => {
    setExpanded((prev) => {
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

  const handleGenerate = async () => {
    setCreating(true);
    setError(null);
    try {
      const label = name.trim() || `${c.defaultKeyName} #${tokens.length + 1}`;
      const res = await fetch("/api/settings/mcp-tokens", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: label,
          scopes: PRESET_SCOPES[preset],
          expiresInDays: expiry === "never" ? null : Number(expiry),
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
      setFreshToken(data.rawToken);
      setName("");
      setShowAdvanced(false);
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
              headers: {
                Authorization: `Bearer ${tokenValue}`,
              },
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
    const b64 = toBase64Utf8(cfg);
    return `cursor://anysphere.cursor-deeplink/mcp/install?name=ausbildungsweg&config=${encodeURIComponent(b64)}`;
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

  const activeAppCopy = c.apps[selectedApp];
  const fmtDate = (iso: string | null) =>
    iso ? new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(new Date(iso)) : c.never;
  const scopeLabel = (s: McpScope) =>
    s === "send" ? c.scopeSend : s === "write" ? c.scopeWrite : c.scopeRead;

  const appHref = (id: AppId): string | null => {
    if (id === "claude") return "https://claude.ai/settings/connectors";
    if (id === "chatgpt") return "https://chatgpt.com/#settings/Connectors";
    if (id === "cursor") return cursorDeepLink;
    if (id === "vscode") return vscodeDeepLink;
    return null;
  };

  return (
    <div className="space-y-4">
      {/* Compact bar — always visible, zero DB queries until expanded */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-2">
          <p className="text-xs text-muted sm:text-sm">{c.collapsedSummary}</p>
          <div className="flex flex-wrap items-center gap-1.5">
            {(["claude", "chatgpt", "cursor", "vscode", "antigravity"] as const).map((id) => (
              <AppLogo key={id} id={id} size="sm" />
            ))}
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void copyText("quick-url", mcpEndpoint)}
          >
            {copiedId === "quick-url" ? <Check size={14} /> : <Copy size={14} />}
            {copiedId === "quick-url" ? c.copied : c.copyUrl}
          </Button>
          <Button variant="primary" size="sm" onClick={toggleExpanded}>
            <span>{expanded ? c.closePanel : c.openPanel}</span>
            <ChevronDown
              size={14}
              className={`transition-transform duration-150 ${expanded ? "rotate-180" : ""}`}
            />
          </Button>
        </div>
      </div>

      {expanded && (
        <div className="space-y-5 border-t border-line pt-5">
          {schemaPending && (
            <div className="flex items-start gap-3 rounded-2xl border border-warning/35 bg-warning-soft/50 p-3.5 text-xs text-warning">
              <AlertTriangle size={16} className="mt-0.5 shrink-0" />
              <div>
                <p className="font-bold">{c.schemaPendingTitle}</p>
                <p className="mt-0.5 text-ink-soft">{c.schemaPendingBody}</p>
              </div>
            </div>
          )}

          {/* STEP 1 — Pick Your AI App */}
          <div className="space-y-3">
            <div>
              <span className="inline-block rounded-full bg-accent-soft px-2.5 py-0.5 text-[11px] font-bold text-accent">
                {c.step1Badge}
              </span>
              <h3 className="mt-1 text-sm font-bold text-ink">{c.step1Title}</h3>
              <p className="mt-0.5 text-xs text-muted">{c.step1Desc}</p>
            </div>

            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {APP_ORDER.map((id) => {
                const app = c.apps[id];
                const active = selectedApp === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setSelectedApp(id)}
                    className={`flex items-center gap-3 rounded-xl border p-3 text-start transition-all ${
                      active
                        ? "border-accent bg-accent-soft/35 ring-1 ring-accent/25"
                        : "border-line bg-surface-2/30 hover:border-line-strong hover:bg-surface-2/60"
                    }`}
                  >
                    <AppLogo id={id} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-bold text-ink sm:text-sm">{app.name}</p>
                      <p className="truncate text-[11px] text-muted">{app.tag}</p>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Selected App Action Panel */}
            <div className="rounded-2xl border border-line bg-surface-2/30 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <AppLogo id={selectedApp} />
                  <div>
                    <h4 className="text-sm font-bold text-ink">{activeAppCopy.name}</h4>
                    <p className="text-xs text-muted">{activeAppCopy.desc}</p>
                  </div>
                </div>

                {appHref(selectedApp) ? (
                  <a
                    href={appHref(selectedApp)!}
                    target={selectedApp === "claude" || selectedApp === "chatgpt" ? "_blank" : undefined}
                    rel={selectedApp === "claude" || selectedApp === "chatgpt" ? "noopener noreferrer" : undefined}
                    className="inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-xl bg-accent px-3.5 text-xs font-bold text-white shadow-sm transition-opacity hover:opacity-95"
                  >
                    <span>{activeAppCopy.cta}</span>
                    <ExternalLink size={13} />
                  </a>
                ) : (
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() =>
                      void copyText(
                        `cta-${selectedApp}`,
                        selectedApp === "antigravity" ? jsonConfig : mcpEndpoint,
                      )
                    }
                  >
                    {copiedId === `cta-${selectedApp}` ? <Check size={13} /> : <Copy size={13} />}
                    {copiedId === `cta-${selectedApp}` ? c.copied : activeAppCopy.cta}
                  </Button>
                )}
              </div>

              <ol className="mt-3 space-y-1.5 text-xs text-ink-soft">
                {activeAppCopy.steps.map((stepText, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-accent/15 text-[10px] font-bold text-accent">
                      {idx + 1}
                    </span>
                    <span>{stepText}</span>
                  </li>
                ))}
              </ol>

              {/* Quick Copy Bar */}
              <div className="mt-3.5 grid gap-2 sm:grid-cols-2" dir="ltr">
                <div className="flex items-center justify-between gap-2 rounded-xl border border-line bg-surface px-3 py-2">
                  <div className="min-w-0">
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-faint">
                      Server URL
                    </p>
                    <code className="block truncate font-mono text-xs font-semibold text-ink">
                      {mcpEndpoint}
                    </code>
                  </div>
                  <Button variant="secondary" size="sm" onClick={() => void copyText("url", mcpEndpoint)}>
                    {copiedId === "url" ? <Check size={13} /> : <Copy size={13} />}
                    {copiedId === "url" ? c.copied : c.copyUrl}
                  </Button>
                </div>

                <div className="flex items-center justify-between gap-2 rounded-xl border border-line bg-surface px-3 py-2">
                  <div className="min-w-0">
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-faint">
                      Authorization
                    </p>
                    <code className="block truncate font-mono text-xs font-semibold text-ink">
                      Bearer {freshToken ? `${freshToken.slice(0, 14)}…` : "aw_mcp_YOUR_KEY"}
                    </code>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => void copyText("bearer", `Bearer ${tokenValue}`)}
                  >
                    {copiedId === "bearer" ? <Check size={13} /> : <Copy size={13} />}
                    {copiedId === "bearer" ? c.copied : c.copyHeader}
                  </Button>
                </div>
              </div>

              {(selectedApp === "cursor" ||
                selectedApp === "vscode" ||
                selectedApp === "antigravity" ||
                selectedApp === "other") && (
                <div className="mt-2.5 flex justify-end">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => void copyText("json-cfg", jsonConfig)}
                  >
                    {copiedId === "json-cfg" ? <Check size={13} /> : <Copy size={13} />}
                    {copiedId === "json-cfg" ? c.copied : c.copyConfig}
                  </Button>
                </div>
              )}
            </div>
          </div>

          {/* STEP 2 — Personal Access Key Generator */}
          <div className="rounded-2xl border border-line bg-surface-2/20 p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <span className="inline-block rounded-full bg-surface-2 px-2.5 py-0.5 text-[11px] font-bold text-muted">
                  {c.step2Badge}
                </span>
                <h3 className="mt-1 text-sm font-bold text-ink">{c.step2Title}</h3>
                <p className="mt-0.5 text-xs text-muted">{c.step2Desc}</p>
              </div>
              <Button
                variant="secondary"
                size="sm"
                disabled={creating || schemaPending || tokens.length >= 5}
                onClick={() => void handleGenerate()}
                className="w-full shrink-0 sm:w-auto"
              >
                <KeyRound size={14} />
                {creating ? c.creating : c.quickGenerateBtn}
              </Button>
            </div>

            <div className="mt-2.5">
              <button
                type="button"
                onClick={() => setShowAdvanced((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted transition-colors hover:text-accent"
              >
                <SlidersHorizontal size={12} />
                <span>{c.advancedToggle}</span>
                <ChevronDown
                  size={12}
                  className={`transition-transform duration-150 ${showAdvanced ? "rotate-180" : ""}`}
                />
              </button>

              {showAdvanced && (
                <div className="mt-3 space-y-3 rounded-xl border border-line bg-surface p-3.5">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Input
                      label={c.nameLabel}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder={c.namePlaceholder}
                      maxLength={80}
                    />
                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-ink-soft">
                        {c.expiryLabel}
                      </label>
                      <select
                        value={expiry}
                        onChange={(e) => setExpiry(e.target.value as "never" | "30" | "90")}
                        className="h-11 w-full rounded-xl border border-line-strong bg-surface px-3 text-sm font-medium text-ink outline-none focus:border-accent"
                      >
                        <option value="never">{c.expNever}</option>
                        <option value="30">{c.exp30}</option>
                        <option value="90">{c.exp90}</option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <p className="mb-1.5 text-xs font-semibold text-ink-soft">{c.permLabel}</p>
                    <div className="grid gap-2 sm:grid-cols-3">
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
                          className={`rounded-xl border px-3 py-2 text-start text-xs font-semibold transition-colors ${
                            preset === key
                              ? "border-accent bg-accent-soft/60 text-accent"
                              : "border-line bg-surface text-ink-soft hover:border-line-strong"
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {error && (
              <p className="mt-3 rounded-xl border border-danger/30 bg-danger-soft/50 px-3 py-2 text-xs font-semibold text-danger">
                {error}
              </p>
            )}

            {freshToken && (
              <div className="mt-3 rounded-xl border border-success/35 bg-success-soft/30 p-3">
                <p className="text-xs font-bold text-success">{c.keyReadyTitle}</p>
                <p className="mt-0.5 text-[11px] text-ink-soft">{c.keyReadyWarn}</p>
                <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-success/30 bg-surface px-3 py-2">
                  <code dir="ltr" className="min-w-0 flex-1 break-all font-mono text-xs font-bold text-ink">
                    {freshToken}
                  </code>
                  <Button variant="primary" size="sm" onClick={() => void copyText("fresh-key", freshToken)}>
                    {copiedId === "fresh-key" ? <Check size={13} /> : <Copy size={13} />}
                    {copiedId === "fresh-key" ? c.copied : c.copyKey}
                  </Button>
                </div>
              </div>
            )}
          </div>

          {/* Active Keys List */}
          <div className="rounded-2xl border border-line bg-surface p-4">
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-xs font-bold text-ink sm:text-sm">
                <Shield size={14} className="text-accent" />
                {c.activeKeysTitle}
              </h3>
              <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-bold tabular-nums text-muted">
                {tokens.length} / 5
              </span>
            </div>

            {loadingTokens ? (
              <p className="flex items-center gap-2 py-2 text-xs text-muted">
                <Loader2 size={13} className="animate-spin" />
                {c.loadingKeys}
              </p>
            ) : tokens.length === 0 ? (
              <p className="py-1.5 text-xs text-muted">{c.noKeys}</p>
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
                        {revokingId === tok.id ? c.revoking : c.revoke}
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
