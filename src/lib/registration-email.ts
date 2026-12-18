/**
 * Registration email provider allowlist (Gmail + all Microsoft mail domains).
 *
 * Enforced on BOTH the server action (`src/app/register/actions.ts`) and the
 * client registration form (`src/app/register/register-form.tsx`) so new
 * accounts can only be created with official Google Gmail or Microsoft
 * (Outlook, Hotmail, Live, MSN, WindowsLive, Passport, Microsoft 365) emails.
 *
 * Existing accounts signing in on `/login` are never restricted by this list.
 */
export const ALLOWED_REGISTRATION_EMAIL_MESSAGE =
  "Only Gmail and Microsoft (Outlook, Hotmail, Live, MSN) email addresses are allowed.";

const ALLOWED_EMAIL_DOMAINS: ReadonlySet<string> = new Set([
  // Google Gmail (including official DE/UK alias)
  "gmail.com",
  "googlemail.com",

  // Microsoft Outlook (global + official regional domains)
  "outlook.com",
  "outlook.de",
  "outlook.fr",
  "outlook.co.uk",
  "outlook.es",
  "outlook.it",
  "outlook.nl",
  "outlook.be",
  "outlook.at",
  "outlook.ch",
  "outlook.pt",
  "outlook.dk",
  "outlook.se",
  "outlook.no",
  "outlook.fi",
  "outlook.ie",
  "outlook.cz",
  "outlook.hu",
  "outlook.pl",
  "outlook.sk",
  "outlook.si",
  "outlook.lv",
  "outlook.lt",
  "outlook.cl",
  "outlook.jp",
  "outlook.kr",
  "outlook.in",
  "outlook.sa",
  "outlook.ae",
  "outlook.ma",
  "outlook.eg",
  "outlook.my",
  "outlook.ph",
  "outlook.sg",
  "outlook.co.il",
  "outlook.co.id",
  "outlook.co.th",
  "outlook.co.nz",
  "outlook.com.au",
  "outlook.com.br",
  "outlook.com.tr",
  "outlook.com.ar",
  "outlook.com.gr",
  "outlook.com.vn",
  "outlook.com.pe",

  // Microsoft Hotmail (global + official regional domains)
  "hotmail.com",
  "hotmail.de",
  "hotmail.fr",
  "hotmail.co.uk",
  "hotmail.es",
  "hotmail.it",
  "hotmail.nl",
  "hotmail.be",
  "hotmail.at",
  "hotmail.ch",
  "hotmail.ca",
  "hotmail.pt",
  "hotmail.dk",
  "hotmail.se",
  "hotmail.no",
  "hotmail.fi",
  "hotmail.ie",
  "hotmail.gr",
  "hotmail.cl",
  "hotmail.cz",
  "hotmail.hu",
  "hotmail.pl",
  "hotmail.lt",
  "hotmail.lv",
  "hotmail.sk",
  "hotmail.rs",
  "hotmail.jp",
  "hotmail.co.jp",
  "hotmail.co.za",
  "hotmail.co.nz",
  "hotmail.co.il",
  "hotmail.co.in",
  "hotmail.co.id",
  "hotmail.co.kr",
  "hotmail.co.th",
  "hotmail.com.au",
  "hotmail.com.br",
  "hotmail.com.ar",
  "hotmail.com.tr",
  "hotmail.com.mx",
  "hotmail.com.hk",
  "hotmail.com.tw",
  "hotmail.sg",
  "hotmail.my",
  "hotmail.ph",

  // Microsoft Live (global + official regional domains)
  "live.com",
  "live.de",
  "live.fr",
  "live.co.uk",
  "live.nl",
  "live.be",
  "live.at",
  "live.ch",
  "live.it",
  "live.es",
  "live.ca",
  "live.dk",
  "live.se",
  "live.no",
  "live.fi",
  "live.ie",
  "live.jp",
  "live.cn",
  "live.hk",
  "live.in",
  "live.ru",
  "live.cl",
  "live.co.za",
  "live.com.au",
  "live.com.mx",
  "live.com.ar",
  "live.com.pt",
  "live.com.my",
  "live.com.ph",
  "live.com.sg",

  // Other official Microsoft mail domains
  "msn.com",
  "windowslive.com",
  "passport.com",
  "passport.net",
  "microsoft.com",
]);

/** Matches official Microsoft 365 / Entra ID tenant subdomains (`*.onmicrosoft.com`). */
const ONMICROSOFT_DOMAIN_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.onmicrosoft\.com$/;

/**
 * Extracts the normalized lowercase domain from an email address, or `null`
 * if the address is malformed.
 */
export function extractEmailDomain(rawEmail: string): string | null {
  const trimmed = rawEmail.trim().toLowerCase();
  const atIndex = trimmed.indexOf("@");
  if (atIndex <= 0 || atIndex !== trimmed.lastIndexOf("@")) return null;
  const domain = trimmed.slice(atIndex + 1);
  if (!domain || !domain.includes(".")) return null;
  return domain;
}

/**
 * Returns `true` ONLY when the email belongs to Google Gmail or an official
 * Microsoft email domain (Outlook, Hotmail, Live, MSN, WindowsLive, Passport,
 * Microsoft, or `*.onmicrosoft.com`).
 */
export function isAllowedRegistrationEmail(rawEmail: string): boolean {
  const domain = extractEmailDomain(rawEmail);
  if (!domain) return false;
  return (
    ALLOWED_EMAIL_DOMAINS.has(domain) || ONMICROSOFT_DOMAIN_RE.test(domain)
  );
}
