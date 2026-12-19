"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  Copy,
  KeyRound,
  Link2,
  Plus,
  Shield,
  Terminal,
  Trash2,
} from "lucide-react";
import { Button, Card, Input } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import type { McpScope, McpTokenRecord } from "@/lib/mcp/tokens";

type PermissionPreset = "full" | "prepare" | "readonly";
type ClientTab = "json" | "http" | "curl";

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

const COPY = {
  ar: {
    heroTitle: "ربط حسابك بأدوات الذكاء الاصطناعي (MCP)",
    heroSubtitle:
      "اربط حسابك الشخصي في AusbildungsWeg مباشرة مع Claude وChatGPT وCursor وVS Code وAntigravity للبحث في العروض وإدارة ملفك والتحكم بمركز التقديم التلقائي.",
    endpointLabel: "رابط سيرفر MCP",
    copy: "نسخ",
    copied: "تم النسخ",
    schemaPendingTitle: "بانتظار تفعيل جدول المفاتيح في قاعدة البيانات",
    schemaPendingBody:
      "يرجى تطبيق ملف الترحيل 20261228000000_mcp_api_tokens.sql في Supabase SQL Editor لتفعيل توليد مفاتيح MCP.",
    createTitle: "إنشاء مفتاح ربط جديد",
    createHint: "كل مفتاح مرتبط بحسابك فقط ويمكنك تحديد صلاحياته وإلغاؤه في أي وقت (الحد الأقصى 5 مفاتيح).",
    nameLabel: "اسم التطبيق أو الجهاز",
    namePlaceholder: "مثال: Claude Desktop أو ChatGPT أو Cursor",
    permLabel: "مستوى الصلاحية",
    permFull: "تحكم كامل (قراءة + تعديل + إرسال الإيميلات)",
    permPrepare: "تحضير فقط (قراءة + تعديل بدون إرسال إيميلات)",
    permReadonly: "قراءة فقط (بحث وعرض البيانات فقط)",
    expiryLabel: "صلاحية المفتاح",
    expNever: "بدون انتهاء",
    exp30: "30 يوماً",
    exp90: "90 يوماً",
    createBtn: "توليد مفتاح الربط",
    creating: "جارٍ الإنشاء...",
    secretTitle: "تم إنشاء مفتاحك بنجاح — احفظه الآن!",
    secretWarn: "لن يظهر هذا المفتاح مرة أخرى لأسباب أمنية. انسخه الآن أو انسخ إعداد الربط الجاهز بالأسفل.",
    activeTitle: "المفاتيح النشطة",
    activeEmpty: "لا توجد مفاتيح ربط نشطة بعد. أنشئ أول مفتاح للربط من الأعلى.",
    created: "أُنشئ",
    lastUsed: "آخر استخدام",
    neverUsed: "لم يُستخدم بعد",
    expires: "ينتهي",
    revoke: "إلغاء",
    revoking: "جارٍ الإلغاء...",
    setupTitle: "طريقة الربط في تطبيق الذكاء الاصطناعي",
    setupHint: "انسخ الإعداد المناسب لتطبيقك. إذا أنشأت مفتاحاً للتو فقد تم إدراجه تلقائياً داخل الكود.",
    tabJson: "Claude / Cursor / Antigravity",
    tabHttp: "ChatGPT / Remote HTTP",
    tabCurl: "اختبار سريع (cURL)",
    httpUrlLabel: "Server URL",
    httpHeaderLabel: "HTTP Header (Bearer)",
    toolsTitle: "الأدوات المتاحة للذكاء الاصطناعي",
    toolsHint: "تعمل جميع الأدوات بحسابك فقط وتحترم حدود باقتك وصلاحيات المفتاح.",
    scopeRead: "قراءة",
    scopeWrite: "تعديل",
    scopeSend: "إرسال",
  },
  de: {
    heroTitle: "Dein Konto mit KI-Apps verbinden (MCP)",
    heroSubtitle:
      "Verbinde dein persönliches AusbildungsWeg-Konto direkt mit Claude, ChatGPT, Cursor, VS Code oder Antigravity — für Jobsuche, Profilpflege und volle Auto-Bewerb-Steuerung.",
    endpointLabel: "MCP-Server-Endpunkt",
    copy: "Kopieren",
    copied: "Kopiert",
    schemaPendingTitle: "Datenbank-Migration ausstehend",
    schemaPendingBody:
      "Bitte führe 20261228000000_mcp_api_tokens.sql im Supabase SQL Editor aus, um MCP-Schlüssel zu aktivieren.",
    createTitle: "Neuen Verbindungsschlüssel erstellen",
    createHint: "Jeder Schlüssel ist streng an dein Konto gebunden und jederzeit widerrufbar (max. 5 aktive Schlüssel).",
    nameLabel: "Name der KI-App / Verbindung",
    namePlaceholder: "z. B. Claude Desktop, ChatGPT oder Cursor",
    permLabel: "Berechtigungsstufe",
    permFull: "Volle Kontrolle (Lesen + Bearbeiten + E-Mails senden)",
    permPrepare: "Nur Vorbereitung (Lesen + Bearbeiten, kein Versand)",
    permReadonly: "Nur Lesen (Suche & Statusabfrage)",
    expiryLabel: "Gültigkeit",
    expNever: "Unbegrenzt",
    exp30: "30 Tage",
    exp90: "90 Tage",
    createBtn: "Schlüssel generieren",
    creating: "Wird erstellt...",
    secretTitle: "Schlüssel erstellt — jetzt kopieren!",
    secretWarn: "Aus Sicherheitsgründen wird dieser Schlüssel nur einmal angezeigt. Kopiere ihn jetzt oder nutze die fertige Konfiguration unten.",
    activeTitle: "Aktive Verbindungen",
    activeEmpty: "Noch keine aktiven MCP-Schlüssel. Erstelle oben deinen ersten Schlüssel.",
    created: "Erstellt",
    lastUsed: "Zuletzt genutzt",
    neverUsed: "Noch nie",
    expires: "Läuft ab",
    revoke: "Widerrufen",
    revoking: "Widerrufe...",
    setupTitle: "Einrichtung in deiner KI-App",
    setupHint: "Kopiere die passende Konfiguration. Ein gerade erstellter Schlüssel wird automatisch eingesetzt.",
    tabJson: "Claude / Cursor / Antigravity",
    tabHttp: "ChatGPT / Remote HTTP",
    tabCurl: "Schnelltest (cURL)",
    httpUrlLabel: "Server-URL",
    httpHeaderLabel: "HTTP-Header (Bearer)",
    toolsTitle: "Verfügbare KI-Werkzeuge",
    toolsHint: "Alle Werkzeuge laufen streng im Kontext deines Kontos und respektieren deine Plan-Limits.",
    scopeRead: "Lesen",
    scopeWrite: "Bearbeiten",
    scopeSend: "Senden",
  },
  en: {
    heroTitle: "Connect Your Account to AI Apps (MCP)",
    heroSubtitle:
      "Connect your personal AusbildungsWeg account directly to Claude, ChatGPT, Cursor, VS Code, or Antigravity to search offers, manage your CV profile, and control Auto-Bewerb.",
    endpointLabel: "MCP Server Endpoint",
    copy: "Copy",
    copied: "Copied",
    schemaPendingTitle: "Database migration pending",
    schemaPendingBody:
      "Apply supabase/migrations/20261228000000_mcp_api_tokens.sql in Supabase SQL Editor to enable personal MCP keys.",
    createTitle: "Create a New Connection Key",
    createHint: "Each key is strictly scoped to your account and can be revoked anytime (up to 5 active keys).",
    nameLabel: "AI App / Connection Name",
    namePlaceholder: "e.g. Claude Desktop, ChatGPT, or Cursor",
    permLabel: "Permission Level",
    permFull: "Full Control (Read + Write + Send Emails)",
    permPrepare: "Prepare Only (Read + Write, no email sending)",
    permReadonly: "Read Only (Search & view data only)",
    expiryLabel: "Expiration",
    expNever: "Never",
    exp30: "30 days",
    exp90: "90 days",
    createBtn: "Generate MCP Key",
    creating: "Creating...",
    secretTitle: "Key created — copy it now!",
    secretWarn: "For security, this secret token is shown only once. Copy it now or grab the pre-filled setup snippet below.",
    activeTitle: "Active Keys",
    activeEmpty: "No active MCP keys yet. Create your first key above.",
    created: "Created",
    lastUsed: "Last used",
    neverUsed: "Never",
    expires: "Expires",
    revoke: "Revoke",
    revoking: "Revoking...",
    setupTitle: "How to Connect Your AI App",
    setupHint: "Paste the snippet below into your AI client. A newly generated key is auto-inserted.",
    tabJson: "Claude / Cursor / Antigravity",
    tabHttp: "ChatGPT / Remote HTTP",
    tabCurl: "Quick Test (cURL)",
    httpUrlLabel: "Server URL",
    httpHeaderLabel: "HTTP Header (Bearer)",
    toolsTitle: "Available MCP Tools",
    toolsHint: "Every tool runs strictly on your own account and enforces your plan quotas & scopes.",
    scopeRead: "Read",
    scopeWrite: "Write",
    scopeSend: "Send",
  },
  fr: {
    heroTitle: "Connecter votre compte aux outils IA (MCP)",
    heroSubtitle:
      "Connectez votre compte AusbildungsWeg directement à Claude, ChatGPT, Cursor, VS Code ou Antigravity pour rechercher des offres, gérer votre profil et piloter Auto-Bewerb.",
    endpointLabel: "Point de terminaison MCP",
    copy: "Copier",
    copied: "Copié",
    schemaPendingTitle: "Migration de base de données en attente",
    schemaPendingBody:
      "Exécutez 20261228000000_mcp_api_tokens.sql dans Supabase SQL Editor pour activer les clés MCP.",
    createTitle: "Créer une nouvelle clé de connexion",
    createHint: "Chaque clé est strictement liée à votre compte et révocable à tout moment (max 5 clés actives).",
    nameLabel: "Nom de l'application IA",
    namePlaceholder: "ex. Claude Desktop, ChatGPT ou Cursor",
    permLabel: "Niveau d'autorisation",
    permFull: "Contrôle complet (Lecture + Écriture + Envoi)",
    permPrepare: "Préparation uniquement (Lecture + Écriture, sans envoi)",
    permReadonly: "Lecture seule (Recherche et consultation)",
    expiryLabel: "Expiration",
    expNever: "Jamais",
    exp30: "30 jours",
    exp90: "90 jours",
    createBtn: "Générer la clé MCP",
    creating: "Création...",
    secretTitle: "Clé créée — copiez-la maintenant !",
    secretWarn: "Par sécurité, cette clé n'est affichée qu'une seule fois. Copiez-la ou utilisez la configuration pré-remplie ci-dessous.",
    activeTitle: "Clés actives",
    activeEmpty: "Aucune clé MCP active pour le moment. Créez votre première clé ci-dessus.",
    created: "Créée",
    lastUsed: "Dernière utilisation",
    neverUsed: "Jamais",
    expires: "Expire",
    revoke: "Révoquer",
    revoking: "Révocation...",
    setupTitle: "Configurer votre application IA",
    setupHint: "Copiez la configuration correspondant à votre client IA.",
    tabJson: "Claude / Cursor / Antigravity",
    tabHttp: "ChatGPT / Remote HTTP",
    tabCurl: "Test rapide (cURL)",
    httpUrlLabel: "URL du serveur",
    httpHeaderLabel: "En-tête HTTP (Bearer)",
    toolsTitle: "Outils MCP disponibles",
    toolsHint: "Chaque outil agit uniquement sur votre compte en respectant vos quotas et permissions.",
    scopeRead: "Lecture",
    scopeWrite: "Écriture",
    scopeSend: "Envoi",
  },
} as const;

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
  const [name, setName] = useState("");
  const [preset, setPreset] = useState<PermissionPreset>("full");
  const [expiry, setExpiry] = useState<"never" | "30" | "90">("never");
  const [creating, setCreating] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [freshToken, setFreshToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [clientTab, setClientTab] = useState<ClientTab>("json");

  const tokenPlaceholder = freshToken ?? "aw_mcp_YOUR_PERSONAL_KEY";

  const copyText = async (id: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
    } catch {
      /* clipboard unavailable */
    }
  };

  const onCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setCreating(true);
    setError(null);
    try {
      const res = await fetch("/api/settings/mcp-tokens", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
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
    } catch {
      setError("Network error while creating MCP key.");
    } finally {
      setCreating(false);
    }
  };

  const onRevoke = async (tokenId: string) => {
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

  const jsonSnippet = useMemo(
    () =>
      JSON.stringify(
        {
          mcpServers: {
            ausbildungsweg: {
              url: mcpEndpoint,
              headers: {
                Authorization: `Bearer ${tokenPlaceholder}`,
              },
            },
          },
        },
        null,
        2,
      ),
    [mcpEndpoint, tokenPlaceholder],
  );

  const curlSnippet = useMemo(
    () =>
      `curl -X POST "${mcpEndpoint}" \\\n  -H "Content-Type: application/json" \\\n  -H "Authorization: Bearer ${tokenPlaceholder}" \\\n  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'`,
    [mcpEndpoint, tokenPlaceholder],
  );

  const fmtDate = (iso: string | null) =>
    iso ? new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(new Date(iso)) : c.neverUsed;

  const scopeLabel = (s: McpScope) =>
    s === "send" ? c.scopeSend : s === "write" ? c.scopeWrite : c.scopeRead;

  return (
    <div className="px-4 py-6 sm:px-6 lg:px-10">
      <div className="mx-auto max-w-4xl space-y-5">
        {/* Hero + Endpoint */}
        <Card className="p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex min-w-0 items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
                <Link2 size={19} />
              </span>
              <div className="min-w-0">
                <h1 className="text-lg font-bold text-ink sm:text-xl">{c.heroTitle}</h1>
                <p className="mt-1 text-xs leading-5 text-muted sm:text-sm">{c.heroSubtitle}</p>
              </div>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface-2/50 px-3.5 py-2.5">
            <div className="min-w-0">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-faint">
                {c.endpointLabel}
              </p>
              <code dir="ltr" className="block truncate text-xs font-semibold text-ink sm:text-sm">
                {mcpEndpoint}
              </code>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void copyText("endpoint", mcpEndpoint)}
            >
              {copiedId === "endpoint" ? <Check size={14} /> : <Copy size={14} />}
              {copiedId === "endpoint" ? c.copied : c.copy}
            </Button>
          </div>
        </Card>

        {schemaPending && (
          <div className="flex items-start gap-3 rounded-2xl border border-warning/35 bg-warning-soft/50 p-4 text-xs text-warning sm:text-sm">
            <AlertTriangle size={18} className="mt-0.5 shrink-0" />
            <div>
              <p className="font-bold">{c.schemaPendingTitle}</p>
              <p className="mt-0.5 text-ink-soft">{c.schemaPendingBody}</p>
            </div>
          </div>
        )}

        {/* Newly generated one-time secret banner */}
        {freshToken && (
          <Card className="border-success/40 bg-success-soft/25 p-5">
            <div className="flex items-start gap-2.5">
              <KeyRound size={18} className="mt-0.5 shrink-0 text-success" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-success">{c.secretTitle}</p>
                <p className="mt-0.5 text-xs leading-5 text-ink-soft">{c.secretWarn}</p>
                <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-success/35 bg-surface px-3 py-2">
                  <code dir="ltr" className="min-w-0 flex-1 break-all font-mono text-xs font-bold text-ink">
                    {freshToken}
                  </code>
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => void copyText("fresh", freshToken)}
                  >
                    {copiedId === "fresh" ? <Check size={14} /> : <Copy size={14} />}
                    {copiedId === "fresh" ? c.copied : c.copy}
                  </Button>
                </div>
              </div>
            </div>
          </Card>
        )}

        {/* Create new MCP key */}
        <Card className="p-5 sm:p-6">
          <div className="mb-4 border-b border-line/60 pb-3">
            <h2 className="flex items-center gap-2 text-base font-bold text-ink">
              <Plus size={16} className="text-accent" />
              {c.createTitle}
            </h2>
            <p className="mt-0.5 text-xs text-muted">{c.createHint}</p>
          </div>

          <form onSubmit={(e) => void onCreate(e)} className="space-y-4">
            <div className="grid gap-3.5 sm:grid-cols-2">
              <Input
                label={c.nameLabel}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={c.namePlaceholder}
                maxLength={80}
                required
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
              <p className="mb-2 text-xs font-semibold text-ink-soft">{c.permLabel}</p>
              <div className="grid gap-2 sm:grid-cols-3">
                {(
                  [
                    ["full", c.permFull],
                    ["prepare", c.permPrepare],
                    ["readonly", c.permReadonly],
                  ] as const
                ).map(([key, label]) => {
                  const active = preset === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setPreset(key)}
                      className={`rounded-xl border px-3 py-2.5 text-start text-xs font-semibold transition-colors ${
                        active
                          ? "border-accent bg-accent-soft/60 text-accent"
                          : "border-line bg-surface-2/40 text-ink-soft hover:border-line-strong"
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>

            {error && (
              <p className="rounded-xl border border-danger/30 bg-danger-soft/50 px-3.5 py-2 text-xs font-semibold text-danger">
                {error}
              </p>
            )}

            <div className="flex justify-end">
              <Button variant="primary" type="submit" disabled={creating || schemaPending || !name.trim()}>
                <KeyRound size={15} />
                {creating ? c.creating : c.createBtn}
              </Button>
            </div>
          </form>
        </Card>

        {/* Active Keys */}
        <Card className="p-5 sm:p-6">
          <div className="mb-3.5 flex items-center justify-between gap-2 border-b border-line/60 pb-3">
            <h2 className="flex items-center gap-2 text-base font-bold text-ink">
              <Shield size={16} className="text-accent" />
              {c.activeTitle}
            </h2>
            <span className="rounded-full border border-line bg-surface-2 px-2.5 py-0.5 text-xs font-bold tabular-nums text-muted">
              {tokens.length} / 5
            </span>
          </div>

          {tokens.length === 0 ? (
            <p className="py-4 text-center text-xs text-muted sm:text-sm">{c.activeEmpty}</p>
          ) : (
            <ul className="divide-y divide-line">
              {tokens.map((tok) => (
                <li key={tok.id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-ink">{tok.name}</span>
                      <code dir="ltr" className="rounded-md bg-surface-2 px-2 py-0.5 font-mono text-[11px] text-muted">
                        {tok.token_prefix}…
                      </code>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted">
                      <span>{c.created}: {fmtDate(tok.created_at)}</span>
                      <span>{c.lastUsed}: {fmtDate(tok.last_used_at)}</span>
                      {tok.expires_at && <span>{c.expires}: {fmtDate(tok.expires_at)}</span>}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex flex-wrap gap-1">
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
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={revokingId === tok.id}
                      onClick={() => void onRevoke(tok.id)}
                      className="text-danger hover:bg-danger-soft"
                    >
                      <Trash2 size={14} />
                      {revokingId === tok.id ? c.revoking : c.revoke}
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        {/* Ready-to-copy client setup snippets */}
        <Card className="p-5 sm:p-6">
          <div className="mb-3.5 border-b border-line/60 pb-3">
            <h2 className="flex items-center gap-2 text-base font-bold text-ink">
              <Terminal size={16} className="text-accent" />
              {c.setupTitle}
            </h2>
            <p className="mt-0.5 text-xs text-muted">{c.setupHint}</p>
          </div>

          <div className="mb-3 inline-flex flex-wrap gap-1 rounded-xl border border-line bg-surface-2/60 p-1">
            {(
              [
                ["json", c.tabJson],
                ["http", c.tabHttp],
                ["curl", c.tabCurl],
              ] as const
            ).map(([tab, label]) => (
              <button
                key={tab}
                type="button"
                onClick={() => setClientTab(tab)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  clientTab === tab
                    ? "bg-surface text-ink shadow-sm ring-1 ring-line"
                    : "text-muted hover:text-ink"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {clientTab === "json" && (
            <div className="relative">
              <pre
                dir="ltr"
                className="overflow-x-auto rounded-xl border border-line bg-surface-2/60 p-4 font-mono text-xs leading-5 text-ink"
              >
                {jsonSnippet}
              </pre>
              <div className="mt-2.5 flex justify-end">
                <Button variant="secondary" size="sm" onClick={() => void copyText("json", jsonSnippet)}>
                  {copiedId === "json" ? <Check size={14} /> : <Copy size={14} />}
                  {copiedId === "json" ? c.copied : c.copy}
                </Button>
              </div>
            </div>
          )}

          {clientTab === "http" && (
            <div className="space-y-3" dir="ltr">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface-2/50 px-3.5 py-2.5">
                <div className="min-w-0">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-faint">
                    {c.httpUrlLabel}
                  </p>
                  <code className="block truncate font-mono text-xs font-semibold text-ink">
                    {mcpEndpoint}
                  </code>
                </div>
                <Button variant="secondary" size="sm" onClick={() => void copyText("http-url", mcpEndpoint)}>
                  {copiedId === "http-url" ? <Check size={14} /> : <Copy size={14} />}
                  {copiedId === "http-url" ? c.copied : c.copy}
                </Button>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface-2/50 px-3.5 py-2.5">
                <div className="min-w-0">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-faint">
                    {c.httpHeaderLabel}
                  </p>
                  <code className="block break-all font-mono text-xs font-semibold text-ink">
                    Authorization: Bearer {tokenPlaceholder}
                  </code>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void copyText("http-auth", `Bearer ${tokenPlaceholder}`)}
                >
                  {copiedId === "http-auth" ? <Check size={14} /> : <Copy size={14} />}
                  {copiedId === "http-auth" ? c.copied : c.copy}
                </Button>
              </div>
            </div>
          )}

          {clientTab === "curl" && (
            <div>
              <pre
                dir="ltr"
                className="overflow-x-auto rounded-xl border border-line bg-surface-2/60 p-4 font-mono text-xs leading-5 text-ink"
              >
                {curlSnippet}
              </pre>
              <div className="mt-2.5 flex justify-end">
                <Button variant="secondary" size="sm" onClick={() => void copyText("curl", curlSnippet)}>
                  {copiedId === "curl" ? <Check size={14} /> : <Copy size={14} />}
                  {copiedId === "curl" ? c.copied : c.copy}
                </Button>
              </div>
            </div>
          )}
        </Card>

        {/* Available tools overview */}
        <Card className="p-5 sm:p-6">
          <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2 border-b border-line/60 pb-3">
            <div>
              <h2 className="text-base font-bold text-ink">{c.toolsTitle}</h2>
              <p className="mt-0.5 text-xs text-muted">{c.toolsHint}</p>
            </div>
            <span className="rounded-full border border-line bg-surface-2 px-2.5 py-0.5 text-xs font-bold text-ink-soft">
              {tools.length} tools
            </span>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {tools.map((tool) => (
              <div
                key={tool.name}
                className="flex items-center justify-between gap-2 rounded-xl border border-line/80 bg-surface-2/30 px-3 py-2"
              >
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-ink">{tool.title}</p>
                  <code dir="ltr" className="block truncate font-mono text-[11px] text-faint">
                    {tool.name}
                  </code>
                </div>
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    tool.scope === "send"
                      ? "bg-warning-soft text-warning"
                      : tool.scope === "write"
                        ? "bg-accent-soft text-accent"
                        : "bg-surface-2 text-muted"
                  }`}
                >
                  {scopeLabel(tool.scope)}
                </span>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
