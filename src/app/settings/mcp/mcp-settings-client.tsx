"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Copy,
  ExternalLink,
  KeyRound,
  Link2,
  Plug,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from "lucide-react";
import { Button, Card, Input } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import type { McpScope, McpTokenRecord } from "@/lib/mcp/tokens";

type PermissionPreset = "full" | "prepare" | "readonly";
type AppId = "claude" | "chatgpt" | "cursor" | "vscode" | "antigravity" | "other";

interface ToolBrief {
  name: string;
  title: string;
  scope: McpScope;
}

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
// Crisp Brand Marks (clean inline SVGs for each supported AI app)
// ---------------------------------------------------------------------------

function AppLogo({ id }: { id: AppId }) {
  switch (id) {
    case "claude":
      return (
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#D97757]/15 text-[#D97757]">
          <svg viewBox="0 0 24 24" className="h-6 w-6" fill="currentColor" aria-hidden="true">
            <path d="M12 2.2l1.85 6.3 5.95-2.85-3.45 5.6 5.95 2.75-6.55.9 1.65 6.4L12 17.55 6.6 21.3l1.65-6.4-6.55-.9 5.95-2.75-3.45-5.6 5.95 2.85L12 2.2z" />
          </svg>
        </span>
      );
    case "chatgpt":
      return (
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#10A37F]/15 text-[#10A37F]">
          <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 3.2a4.4 4.4 0 0 1 3.8 2.2 4.4 4.4 0 0 1 4.1 6.1 4.4 4.4 0 0 1-1.9 6 4.4 4.4 0 0 1-6 1.9 4.4 4.4 0 0 1-6-1.9 4.4 4.4 0 0 1-1.9-6 4.4 4.4 0 0 1 4.1-6.1A4.4 4.4 0 0 1 12 3.2Z" />
            <polygon points="12 8.2 15.3 10.1 15.3 13.9 12 15.8 8.7 13.9 8.7 10.1" />
          </svg>
        </span>
      );
    case "cursor":
      return (
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-ink/10 text-ink">
          <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 2.5 20.5 7.2v9.6L12 21.5 3.5 16.8V7.2L12 2.5Z" />
            <path d="M12 12 20.5 7.2M12 12v9.5M12 12 3.5 7.2" />
            <path d="M12 7.2 16.5 12 12 14.6" fill="currentColor" stroke="none" />
          </svg>
        </span>
      );
    case "vscode":
      return (
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#007ACC]/15 text-[#007ACC]">
          <svg viewBox="0 0 24 24" className="h-6 w-6" fill="currentColor" aria-hidden="true">
            <path d="M17.6 2.6 9.9 9.7 5.2 6.2 3 7.3v9.4l2.2 1.1 4.7-3.5 7.7 7.1 3.4-1.6V4.2l-3.4-1.6Zm-.6 4.9v9l-5-4.5 5-4.5Z" />
          </svg>
        </span>
      );
    case "antigravity":
      return (
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#4285F4]/15 text-[#4285F4]">
          <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 3 4.5 20h3.3l1.6-3.8h5.2L16.2 20h3.3L12 3Z" />
            <path d="M10.4 13.4 12 9.4l1.6 4" />
          </svg>
        </span>
      );
    default:
      return (
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-accent-soft text-accent">
          <Plug size={21} />
        </span>
      );
  }
}

const COPY = {
  ar: {
    title: "ربط حسابك بالذكاء الاصطناعي",
    subtitle: "خطوتان فقط لربط حسابك مع Claude أو ChatGPT أو Cursor والتحكم بموقعك من تطبيقك مباشرة.",
    step1Badge: "الخطوة 1",
    step1Title: "أنشئ مفتاح الربط الخاص بك",
    step1Desc: "مفتاح واحد آمن ومشفّر يعمل مع حسابك فقط ويمكنك إلغاؤه في أي وقت.",
    quickGenerateBtn: "إنشاء مفتاح الربط الآن",
    creating: "جارٍ الإنشاء...",
    advancedToggle: "تخصيص الاسم أو الصلاحيات",
    nameLabel: "اسم الجهاز أو التطبيق",
    namePlaceholder: "مثال: Claude أو ChatGPT",
    permLabel: "الصلاحيات",
    permFull: "تحكم كامل (مع الإرسال)",
    permPrepare: "تحضير فقط (بدون إرسال)",
    permReadonly: "قراءة فقط",
    expiryLabel: "الصلاحية",
    expNever: "بدون انتهاء",
    exp30: "30 يوماً",
    exp90: "90 يوماً",
    keyReadyTitle: "مفتاحك جاهز وتم إدراجه تلقائياً في الروابط بالأسفل!",
    keyReadyWarn: "احفظ نسخة منه الآن — لن يُعرض مرة أخرى بعد إغلاق الصفحة.",
    copyKey: "نسخ المفتاح",
    copyUrl: "نسخ رابط السيرفر",
    copyHeader: "نسخ الترويسة (Bearer)",
    copyConfig: "نسخ كود الإعداد",
    copied: "تم النسخ ✓",
    step2Badge: "الخطوة 2",
    step2Title: "اختر تطبيق الذكاء الاصطناعي للربط",
    step2Desc: "اضغط على تطبيقك لفتحه مباشرة أو نسخ الإعداد الجاهز بضغطة واحدة.",
    openApp: "فتح صفحة الربط",
    installOneClick: "تثبيت بنقرة واحدة",
    apps: {
      claude: {
        name: "Claude",
        tag: "ربط تلقائي بنقرة (OAuth)",
        desc: "الصق رابط السيرفر فقط داخل Claude Connectors وستفتح صفحة تسجيل الدخول والموافقة تلقائياً بدون مفتاح يدوي.",
        cta: "فتح Claude Connectors",
        steps: [
          "اضغط «نسخ رابط السيرفر» ثم افتح Claude Connectors → Add custom connector.",
          "الصق الرابط واضغط Connect — ستفتح صفحة AusbildungsWeg لتسجيل الدخول والموافقة تلقائياً!",
        ],
      },
      chatgpt: {
        name: "ChatGPT",
        tag: "ربط تلقائي بنقرة (OAuth)",
        desc: "أضف AusbildungsWeg كـ MCP Connector في ChatGPT وسيربط حسابك تلقائياً عبر صفحة الموافقة.",
        cta: "فتح إعدادات ChatGPT",
        steps: [
          "اضغط «نسخ رابط السيرفر» ثم افتح ChatGPT → Apps & Connectors → Create.",
          "الصق الرابط واضغط Connect لتسجيل الدخول والموافقة تلقائياً (أو استخدم Bearer Token).",
        ],
      },
      cursor: {
        name: "Cursor",
        tag: "تثبيت فوري بنقرة",
        desc: "تثبيت تلقائي مباشر داخل Cursor بدون نسخ يدوي.",
        cta: "تثبيت مباشر في Cursor",
        steps: [
          "أنشئ مفتاحك في الخطوة 1 ثم اضغط «تثبيت مباشر في Cursor».",
          "وافق داخل Cursor وسيبدأ العمل مع حسابك فوراً.",
        ],
      },
      vscode: {
        name: "VS Code",
        tag: "تثبيت فوري بنقرة",
        desc: "اربط GitHub Copilot / VS Code MCP بحسابك بنقرة واحدة.",
        cta: "تثبيت مباشر في VS Code",
        steps: [
          "أنشئ مفتاحك في الخطوة 1 ثم اضغط «تثبيت مباشر في VS Code».",
          "أكّد الإضافة داخل VS Code وابدأ المحادثة.",
        ],
      },
      antigravity: {
        name: "Antigravity",
        tag: "إعداد جاهز للنسخ",
        desc: "انسخ كود الإعداد الجاهز وألصقه في إعدادات MCP داخل Antigravity.",
        cta: "نسخ إعداد Antigravity",
        steps: [
          "اضغط «نسخ كود الإعداد» لنسخ الإعداد الجاهز مع مفتاحك.",
          "ألصقه في إعدادات MCP Servers داخل Antigravity.",
        ],
      },
      other: {
        name: "تطبيق آخر (MCP)",
        tag: "Streamable HTTP",
        desc: "يعمل مع Windsurf وClaude Code وGemini CLI وأي تطبيق يدعم MCP.",
        cta: "نسخ رابط السيرفر",
        steps: [
          "استخدم رابط السيرفر عبر بروتوكول Streamable HTTP.",
          "أضف ترويسة Authorization: Bearer + مفتاحك الخاص.",
        ],
      },
    },
    activeKeysTitle: "المفاتيح المرتبطة بحسابك",
    noKeys: "لا توجد مفاتيح نشطة بعد.",
    revoke: "إلغاء",
    revoking: "...",
    lastUsed: "آخر استخدام",
    never: "لم يُستخدم بعد",
    capabilitiesToggle: "ماذا يمكن للذكاء الاصطناعي فعله في حسابك؟",
    capabilities: [
      "البحث في عروض الأوسبيلدونغ والعمل الحقيقية التي تحتوي على إيميل",
      "قراءة وتحديث بيانات سيرتك الذاتية وملفك الشخصي",
      "إضافة الشركات وتجهيز السيرة الذاتية وخطاب التحفيز لكل شركة",
      "فحص إيميلات الشركات (MX) وإرسال أو جدولة التقديمات بعد تأكيدك",
    ],
    schemaPendingTitle: "بانتظار تشغيل ملف SQL في Supabase",
    schemaPendingBody: "شغّل ملف 20261228000000_mcp_api_tokens.sql في Supabase SQL Editor لتفعيل إنشاء المفاتيح.",
    scopeRead: "قراءة",
    scopeWrite: "تعديل",
    scopeSend: "إرسال",
    defaultKeyName: "تطبيق الذكاء الاصطناعي",
  },
  de: {
    title: "Konto mit KI-Apps verbinden",
    subtitle: "In nur 2 Schritten verbindest du dein Konto mit Claude, ChatGPT, Cursor & Co. und steuerst alles direkt per KI.",
    step1Badge: "Schritt 1",
    step1Title: "Persönlichen Schlüssel erstellen",
    step1Desc: "Ein sicherer, verschlüsselter Schlüssel nur für dein Konto — jederzeit widerrufbar.",
    quickGenerateBtn: "Schlüssel jetzt erstellen",
    creating: "Wird erstellt...",
    advancedToggle: "Name oder Rechte anpassen",
    nameLabel: "Name der Verbindung",
    namePlaceholder: "z. B. Claude oder ChatGPT",
    permLabel: "Berechtigung",
    permFull: "Volle Kontrolle (inkl. Versand)",
    permPrepare: "Nur Vorbereitung (kein Versand)",
    permReadonly: "Nur Lesen",
    expiryLabel: "Gültigkeit",
    expNever: "Unbegrenzt",
    exp30: "30 Tage",
    exp90: "90 Tage",
    keyReadyTitle: "Schlüssel bereit — automatisch in alle Links unten eingesetzt!",
    keyReadyWarn: "Jetzt speichern — er wird nach dem Schließen nicht erneut angezeigt.",
    copyKey: "Schlüssel kopieren",
    copyUrl: "Server-URL kopieren",
    copyHeader: "Bearer-Header kopieren",
    copyConfig: "Konfiguration kopieren",
    copied: "Kopiert ✓",
    step2Badge: "Schritt 2",
    step2Title: "KI-App auswählen & verbinden",
    step2Desc: "Öffne deine KI-App direkt oder installiere AusbildungsWeg mit einem Klick.",
    openApp: "Verbindungsseite öffnen",
    installOneClick: "Mit 1 Klick installieren",
    apps: {
      claude: {
        name: "Claude",
        tag: "1-Klick-Login (OAuth)",
        desc: "Füge einfach die Server-URL in Claude Connectors ein — Login & Freigabe öffnen sich automatisch.",
        cta: "Claude Connectors öffnen",
        steps: [
          "«Server-URL kopieren» klicken und Claude Connectors → Add custom connector öffnen.",
          "URL einfügen und «Connect» klicken — dein AusbildungsWeg-Login öffnet sich automatisch!",
        ],
      },
      chatgpt: {
        name: "ChatGPT",
        tag: "1-Klick-Login (OAuth)",
        desc: "AusbildungsWeg als MCP-Connector in ChatGPT hinzufügen — automatische OAuth-Anmeldung.",
        cta: "ChatGPT-Einstellungen öffnen",
        steps: [
          "«Server-URL kopieren» klicken und ChatGPT → Apps & Connectors → Create öffnen.",
          "URL einfügen und «Connect» klicken (OAuth-Login öffnet automatisch, oder Bearer-Token nutzen).",
        ],
      },
      cursor: {
        name: "Cursor",
        tag: "1-Klick-Installation",
        desc: "Automatische Einrichtung direkt in Cursor ohne manuelles Kopieren.",
        cta: "Direkt in Cursor installieren",
        steps: [
          "Erstelle oben deinen Schlüssel und klicke auf «Direkt in Cursor installieren».",
          "In Cursor bestätigen — sofort einsatzbereit.",
        ],
      },
      vscode: {
        name: "VS Code",
        tag: "1-Klick-Installation",
        desc: "Verbinde VS Code / Copilot MCP mit einem Klick.",
        cta: "Direkt in VS Code installieren",
        steps: [
          "Schlüssel oben erstellen und «Direkt in VS Code installieren» klicken.",
          "Installation in VS Code bestätigen.",
        ],
      },
      antigravity: {
        name: "Antigravity",
        tag: "Fertige Konfiguration",
        desc: "Fertiges MCP-JSON kopieren und direkt in Antigravity einfügen.",
        cta: "Antigravity-Config kopieren",
        steps: [
          "Klicke auf «Konfiguration kopieren».",
          "In den Antigravity MCP-Einstellungen einfügen.",
        ],
      },
      other: {
        name: "Andere KI-App (MCP)",
        tag: "Streamable HTTP",
        desc: "Kompatibel mit Windsurf, Claude Code, Gemini CLI und jedem MCP-Client.",
        cta: "Server-URL kopieren",
        steps: [
          "Server-URL als Streamable-HTTP-Endpunkt eintragen.",
          "Header Authorization: Bearer + Schlüssel setzen.",
        ],
      },
    },
    activeKeysTitle: "Deine aktiven Schlüssel",
    noKeys: "Noch keine aktiven Schlüssel vorhanden.",
    revoke: "Widerrufen",
    revoking: "...",
    lastUsed: "Zuletzt genutzt",
    never: "Noch nie",
    capabilitiesToggle: "Was kann die KI in deinem Konto steuern?",
    capabilities: [
      "Echte Ausbildungs- und Stellenangebote mit E-Mail-Adresse suchen",
      "Dein Bewerbungsprofil & Lebenslauf-Daten lesen und aktualisieren",
      "Unternehmen hinzufügen, Lebensläufe & Anschreiben individuell erstellen",
      "Empfänger per MX prüfen sowie Bewerbungen nach deiner Bestätigung senden/planen",
    ],
    schemaPendingTitle: "Supabase SQL-Migration ausstehend",
    schemaPendingBody: "Führe 20261228000000_mcp_api_tokens.sql im Supabase SQL Editor aus.",
    scopeRead: "Lesen",
    scopeWrite: "Bearbeiten",
    scopeSend: "Senden",
    defaultKeyName: "Meine KI-App",
  },
  en: {
    title: "Connect Your AI Apps",
    subtitle: "Just 2 simple steps to connect Claude, ChatGPT, Cursor, or VS Code and control your account directly.",
    step1Badge: "Step 1",
    step1Title: "Create Your Personal Key",
    step1Desc: "One encrypted key scoped strictly to your account — revoke anytime.",
    quickGenerateBtn: "Create Connection Key",
    creating: "Creating...",
    advancedToggle: "Customize name or permissions",
    nameLabel: "App or device name",
    namePlaceholder: "e.g. Claude or ChatGPT",
    permLabel: "Permissions",
    permFull: "Full Control (including send)",
    permPrepare: "Prepare Only (no sending)",
    permReadonly: "Read Only",
    expiryLabel: "Expiration",
    expNever: "Never",
    exp30: "30 days",
    exp90: "90 days",
    keyReadyTitle: "Your key is ready & auto-filled into every app link below!",
    keyReadyWarn: "Copy it now — for security it won't be shown again after you leave.",
    copyKey: "Copy Key",
    copyUrl: "Copy Server URL",
    copyHeader: "Copy Bearer Header",
    copyConfig: "Copy Config JSON",
    copied: "Copied ✓",
    step2Badge: "Step 2",
    step2Title: "Pick Your AI App to Connect",
    step2Desc: "Click your app to open its connection page or install in 1 click.",
    openApp: "Open Connect Page",
    installOneClick: "Install in 1 Click",
    apps: {
      claude: {
        name: "Claude",
        tag: "1-Click OAuth Connect",
        desc: "Just paste the Server URL in Claude Connectors — sign-in & approval opens automatically.",
        cta: "Open Claude Connectors",
        steps: [
          "Click «Copy Server URL», then open Claude Connectors → Add custom connector.",
          "Paste the URL and click Connect — AusbildungsWeg sign-in & approval opens automatically!",
        ],
      },
      chatgpt: {
        name: "ChatGPT",
        tag: "1-Click OAuth Connect",
        desc: "Add AusbildungsWeg as an MCP Connector in ChatGPT with automatic OAuth sign-in.",
        cta: "Open ChatGPT Settings",
        steps: [
          "Click «Copy Server URL», then open ChatGPT → Apps & Connectors → Create.",
          "Paste the URL and click Connect to authorize automatically (or use a Bearer token).",
        ],
      },
      cursor: {
        name: "Cursor",
        tag: "1-Click Install",
        desc: "Automatic 1-click install directly inside Cursor.",
        cta: "Install in Cursor",
        steps: [
          "Create your key in Step 1, then click «Install in Cursor».",
          "Confirm in Cursor and start chatting with your account.",
        ],
      },
      vscode: {
        name: "VS Code",
        tag: "1-Click Install",
        desc: "Connect VS Code / Copilot MCP in one click.",
        cta: "Install in VS Code",
        steps: [
          "Create your key in Step 1, then click «Install in VS Code».",
          "Confirm installation inside VS Code.",
        ],
      },
      antigravity: {
        name: "Antigravity",
        tag: "Ready-to-paste JSON",
        desc: "Copy the pre-filled MCP JSON and paste into Antigravity.",
        cta: "Copy Antigravity Config",
        steps: [
          "Click «Copy Config JSON» (your key is already included).",
          "Paste it into Antigravity MCP Servers settings.",
        ],
      },
      other: {
        name: "Any Other AI App",
        tag: "Streamable HTTP",
        desc: "Works with Windsurf, Claude Code, Gemini CLI, and any MCP client.",
        cta: "Copy Server URL",
        steps: [
          "Use the Server URL over Streamable HTTP.",
          "Pass header Authorization: Bearer + your personal key.",
        ],
      },
    },
    activeKeysTitle: "Your Active Keys",
    noKeys: "No active keys yet.",
    revoke: "Revoke",
    revoking: "...",
    lastUsed: "Last used",
    never: "Never",
    capabilitiesToggle: "What can AI do in your account?",
    capabilities: [
      "Search live German Ausbildung & job offers with verified emails",
      "Read and update your candidate CV profile",
      "Add companies and write tailored German CVs & DIN 5008 cover letters",
      "Run MX checks and send or schedule applications after your confirmation",
    ],
    schemaPendingTitle: "Supabase SQL migration pending",
    schemaPendingBody: "Run 20261228000000_mcp_api_tokens.sql in Supabase SQL Editor to activate key creation.",
    scopeRead: "Read",
    scopeWrite: "Write",
    scopeSend: "Send",
    defaultKeyName: "My AI App",
  },
  fr: {
    title: "Connecter vos outils IA",
    subtitle: "2 étapes simples pour connecter Claude, ChatGPT, Cursor ou VS Code et piloter votre compte.",
    step1Badge: "Étape 1",
    step1Title: "Créer votre clé personnelle",
    step1Desc: "Une clé chiffrée liée uniquement à votre compte — révocable à tout moment.",
    quickGenerateBtn: "Créer ma clé maintenant",
    creating: "Création...",
    advancedToggle: "Personnaliser le nom ou les droits",
    nameLabel: "Nom de l'application",
    namePlaceholder: "ex. Claude ou ChatGPT",
    permLabel: "Autorisations",
    permFull: "Contrôle complet (avec envoi)",
    permPrepare: "Préparation seule (sans envoi)",
    permReadonly: "Lecture seule",
    expiryLabel: "Expiration",
    expNever: "Jamais",
    exp30: "30 jours",
    exp90: "90 jours",
    keyReadyTitle: "Votre clé est prête et insérée automatiquement dans les liens ci-dessous !",
    keyReadyWarn: "Copiez-la maintenant — elle ne sera plus affichée ensuite.",
    copyKey: "Copier la clé",
    copyUrl: "Copier l'URL",
    copyHeader: "Copier le Bearer",
    copyConfig: "Copier la config JSON",
    copied: "Copié ✓",
    step2Badge: "Étape 2",
    step2Title: "Choisissez votre application IA",
    step2Desc: "Cliquez sur votre application pour l'ouvrir ou l'installer en 1 clic.",
    openApp: "Ouvrir la connexion",
    installOneClick: "Installer en 1 clic",
    apps: {
      claude: {
        name: "Claude",
        tag: "Connexion auto (OAuth)",
        desc: "Collez simplement l'URL dans Claude Connectors — la page de connexion et d'accord s'ouvre automatiquement.",
        cta: "Ouvrir Claude Connectors",
        steps: [
          "Cliquez sur «Copier l'URL», puis ouvrez Claude Connectors → Add custom connector.",
          "Collez l'URL et cliquez sur Connect — la page AusbildungsWeg s'ouvre automatiquement !",
        ],
      },
      chatgpt: {
        name: "ChatGPT",
        tag: "Connexion auto (OAuth)",
        desc: "Ajoutez AusbildungsWeg comme connecteur MCP dans ChatGPT avec connexion OAuth automatique.",
        cta: "Ouvrir les réglages ChatGPT",
        steps: [
          "Cliquez sur «Copier l'URL», puis ouvrez ChatGPT → Apps & Connectors → Create.",
          "Collez l'URL et cliquez sur Connect pour autoriser automatiquement (ou utilisez un Bearer Token).",
        ],
      },
      cursor: {
        name: "Cursor",
        tag: "Installation en 1 clic",
        desc: "Installation automatique directe dans Cursor.",
        cta: "Installer dans Cursor",
        steps: [
          "Créez votre clé à l'étape 1 puis cliquez sur «Installer dans Cursor».",
          "Confirmez dans Cursor pour démarrer.",
        ],
      },
      vscode: {
        name: "VS Code",
        tag: "Installation en 1 clic",
        desc: "Connectez VS Code / Copilot MCP en un clic.",
        cta: "Installer dans VS Code",
        steps: [
          "Créez votre clé à l'étape 1 puis cliquez sur «Installer dans VS Code».",
          "Validez l'ajout dans VS Code.",
        ],
      },
      antigravity: {
        name: "Antigravity",
        tag: "Config prête à coller",
        desc: "Copiez le bloc JSON pré-rempli dans Antigravity.",
        cta: "Copier config Antigravity",
        steps: [
          "Cliquez sur «Copier la config JSON».",
          "Collez-la dans les réglages MCP d'Antigravity.",
        ],
      },
      other: {
        name: "Autre outil IA (MCP)",
        tag: "Streamable HTTP",
        desc: "Compatible avec Windsurf, Claude Code, Gemini CLI et tout client MCP.",
        cta: "Copier l'URL",
        steps: [
          "Utilisez l'URL en mode Streamable HTTP.",
          "Ajoutez l'en-tête Authorization: Bearer + votre clé.",
        ],
      },
    },
    activeKeysTitle: "Vos clés actives",
    noKeys: "Aucune clé active pour le moment.",
    revoke: "Révoquer",
    revoking: "...",
    lastUsed: "Dernière utilisation",
    never: "Jamais",
    capabilitiesToggle: "Que peut faire l'IA dans votre compte ?",
    capabilities: [
      "Rechercher des offres d'Ausbildung et d'emploi réelles avec e-mail",
      "Lire et mettre à jour votre profil candidat",
      "Ajouter des entreprises et rédiger CV & lettres de motivation",
      "Vérifier les e-mails (MX) et envoyer ou planifier après confirmation",
    ],
    schemaPendingTitle: "Migration SQL Supabase en attente",
    schemaPendingBody: "Exécutez 20261228000000_mcp_api_tokens.sql dans Supabase SQL Editor.",
    scopeRead: "Lecture",
    scopeWrite: "Écriture",
    scopeSend: "Envoi",
    defaultKeyName: "Mon application IA",
  },
} as const;

const APP_ORDER: AppId[] = ["claude", "chatgpt", "cursor", "vscode", "antigravity", "other"];

export function McpSettingsClient({
  initialTokens,
  schemaPending,
  mcpEndpoint,
  tools,
}: {
  initialTokens: McpTokenRecord[];
  schemaPending: boolean;
  mcpEndpoint: string;
  tools: ToolBrief[];
}) {
  const { lang } = useI18n();
  const c = COPY[lang] ?? COPY.en;
  const locale = { de: "de-DE", en: "en-GB", fr: "fr-FR", ar: "ar-EG" }[lang] ?? "en-GB";

  const [tokens, setTokens] = useState<McpTokenRecord[]>(initialTokens);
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
  const [showCapabilities, setShowCapabilities] = useState(false);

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

  // Official 1-click install deep links for Cursor & VS Code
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
    <div className="px-4 py-5 sm:px-6 lg:px-10">
      <div className="mx-auto max-w-4xl space-y-5">
        {/* Compact Hero */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-accent-soft text-accent">
              <Link2 size={20} />
            </span>
            <div>
              <h1 className="text-lg font-bold text-ink sm:text-2xl">{c.title}</h1>
              <p className="mt-0.5 text-xs text-muted sm:text-sm">{c.subtitle}</p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-success/30 bg-success-soft/50 px-3 py-1 text-xs font-bold text-success">
            <Sparkles size={13} />
            MCP · {tools.length}
          </span>
        </div>

        {schemaPending && (
          <div className="flex items-start gap-3 rounded-2xl border border-warning/35 bg-warning-soft/50 p-4 text-xs text-warning sm:text-sm">
            <AlertTriangle size={18} className="mt-0.5 shrink-0" />
            <div>
              <p className="font-bold">{c.schemaPendingTitle}</p>
              <p className="mt-0.5 text-ink-soft">{c.schemaPendingBody}</p>
            </div>
          </div>
        )}

        {/* STEP 1 — 1-Click Key Generator */}
        <Card className="p-5 sm:p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <span className="inline-block rounded-full bg-accent-soft px-2.5 py-0.5 text-[11px] font-bold text-accent">
                {c.step1Badge}
              </span>
              <h2 className="mt-1.5 text-base font-bold text-ink">{c.step1Title}</h2>
              <p className="mt-0.5 text-xs text-muted">{c.step1Desc}</p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <Button
                variant="primary"
                size="md"
                disabled={creating || schemaPending || tokens.length >= 5}
                onClick={() => void handleGenerate()}
                className="w-full sm:w-auto"
              >
                <KeyRound size={15} />
                {creating ? c.creating : c.quickGenerateBtn}
              </Button>
            </div>
          </div>

          {/* Optional advanced customization (tucked away to keep UI effortless) */}
          <div className="mt-3">
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted transition-colors hover:text-accent"
            >
              <SlidersHorizontal size={13} />
              <span>{c.advancedToggle}</span>
              <ChevronDown
                size={13}
                className={`transition-transform duration-150 ${showAdvanced ? "rotate-180" : ""}`}
              />
            </button>

            {showAdvanced && (
              <div className="mt-3 space-y-3 rounded-xl border border-line bg-surface-2/40 p-3.5">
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
            <p className="mt-3 rounded-xl border border-danger/30 bg-danger-soft/50 px-3.5 py-2 text-xs font-semibold text-danger">
              {error}
            </p>
          )}

          {/* Freshly generated key banner */}
          {freshToken && (
            <div className="mt-4 rounded-2xl border border-success/35 bg-success-soft/30 p-3.5">
              <p className="text-xs font-bold text-success sm:text-sm">{c.keyReadyTitle}</p>
              <p className="mt-0.5 text-[11px] text-ink-soft">{c.keyReadyWarn}</p>
              <div className="mt-2.5 flex flex-wrap items-center gap-2 rounded-xl border border-success/30 bg-surface px-3 py-2">
                <code dir="ltr" className="min-w-0 flex-1 break-all font-mono text-xs font-bold text-ink">
                  {freshToken}
                </code>
                <Button variant="primary" size="sm" onClick={() => void copyText("fresh-key", freshToken)}>
                  {copiedId === "fresh-key" ? <Check size={14} /> : <Copy size={14} />}
                  {copiedId === "fresh-key" ? c.copied : c.copyKey}
                </Button>
              </div>
            </div>
          )}
        </Card>

        {/* STEP 2 — Pick Your AI App (Visual Logos + Direct Links) */}
        <Card className="p-5 sm:p-6">
          <div className="mb-4">
            <span className="inline-block rounded-full bg-accent-soft px-2.5 py-0.5 text-[11px] font-bold text-accent">
              {c.step2Badge}
            </span>
            <h2 className="mt-1.5 text-base font-bold text-ink">{c.step2Title}</h2>
            <p className="mt-0.5 text-xs text-muted">{c.step2Desc}</p>
          </div>

          {/* App logo cards */}
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {APP_ORDER.map((id) => {
              const app = c.apps[id];
              const active = selectedApp === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setSelectedApp(id)}
                  className={`flex items-center gap-3 rounded-2xl border p-3.5 text-start transition-all ${
                    active
                      ? "border-accent bg-accent-soft/35 ring-1 ring-accent/25"
                      : "border-line bg-surface-2/30 hover:border-line-strong hover:bg-surface-2/60"
                  }`}
                >
                  <AppLogo id={id} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold text-ink">{app.name}</p>
                    <p className="truncate text-[11px] text-muted">{app.tag}</p>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Selected App Action Panel — super clean, direct link + 1-click copy */}
          <div className="mt-4 rounded-2xl border border-line bg-surface-2/30 p-4 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <AppLogo id={selectedApp} />
                <div>
                  <h3 className="text-sm font-bold text-ink sm:text-base">{activeAppCopy.name}</h3>
                  <p className="text-xs text-muted">{activeAppCopy.desc}</p>
                </div>
              </div>

              {/* Primary Direct App Link or 1-Click Install */}
              {appHref(selectedApp) ? (
                <a
                  href={appHref(selectedApp)!}
                  target={selectedApp === "claude" || selectedApp === "chatgpt" ? "_blank" : undefined}
                  rel={selectedApp === "claude" || selectedApp === "chatgpt" ? "noopener noreferrer" : undefined}
                  className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl bg-accent px-4 text-xs font-bold text-white shadow-sm transition-opacity hover:opacity-95"
                >
                  <span>{activeAppCopy.cta}</span>
                  <ExternalLink size={14} />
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
                  {copiedId === `cta-${selectedApp}` ? <Check size={14} /> : <Copy size={14} />}
                  {copiedId === `cta-${selectedApp}` ? c.copied : activeAppCopy.cta}
                </Button>
              )}
            </div>

            {/* 2 tiny steps */}
            <ol className="mt-3.5 space-y-1.5 text-xs text-ink-soft">
              {activeAppCopy.steps.map((stepText, idx) => (
                <li key={idx} className="flex items-start gap-2">
                  <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-accent/15 text-[10px] font-bold text-accent">
                    {idx + 1}
                  </span>
                  <span>{stepText}</span>
                </li>
              ))}
            </ol>

            {/* Quick Copy Bar (URL + Bearer + JSON — always 1 click away) */}
            <div className="mt-4 grid gap-2 sm:grid-cols-2" dir="ltr">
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

            {(selectedApp === "claude" ||
              selectedApp === "cursor" ||
              selectedApp === "vscode" ||
              selectedApp === "antigravity" ||
              selectedApp === "other") && (
              <div className="mt-3 flex justify-end">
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
        </Card>

        {/* Active Keys (clean compact list) */}
        <Card className="p-4 sm:p-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-sm font-bold text-ink">
              <Shield size={15} className="text-accent" />
              {c.activeKeysTitle}
            </h2>
            <span className="rounded-full bg-surface-2 px-2.5 py-0.5 text-[11px] font-bold tabular-nums text-muted">
              {tokens.length} / 5
            </span>
          </div>

          {tokens.length === 0 ? (
            <p className="py-2 text-xs text-muted">{c.noKeys}</p>
          ) : (
            <ul className="divide-y divide-line">
              {tokens.map((tok) => (
                <li key={tok.id} className="flex flex-wrap items-center justify-between gap-2.5 py-2.5 first:pt-0 last:pb-0">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold text-ink sm:text-sm">{tok.name}</span>
                      <code dir="ltr" className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[11px] text-muted">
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
        </Card>

        {/* Collapsible plain-language capabilities drawer */}
        <div className="rounded-2xl border border-line bg-surface px-4 py-3">
          <button
            type="button"
            onClick={() => setShowCapabilities((v) => !v)}
            className="flex w-full items-center justify-between gap-2 text-start text-xs font-bold text-ink-soft hover:text-ink"
          >
            <span>{c.capabilitiesToggle}</span>
            <ChevronDown
              size={15}
              className={`shrink-0 transition-transform duration-150 ${showCapabilities ? "rotate-180" : ""}`}
            />
          </button>
          {showCapabilities && (
            <ul className="mt-3 space-y-1.5 border-t border-line pt-3 text-xs text-muted">
              {c.capabilities.map((item, idx) => (
                <li key={idx} className="flex items-start gap-2">
                  <Check size={13} className="mt-0.5 shrink-0 text-success" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
