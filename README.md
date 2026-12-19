<div align="center">

# AusbildungsWeg

**All-in-one platform for German Ausbildung & Job applications — from opportunity discovery and DIN 5008 documents to smart multi-company e-mail delivery.**

[![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs)](https://nextjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-Strict-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind-v4-06B6D4?logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![Supabase](https://img.shields.io/badge/Supabase-Postgres%20%2B%20Auth-3ECF8E?logo=supabase&logoColor=white)](https://supabase.com/)

[Live Platform](https://ausbildungsweg.net) · [Quick Preview](#preview) · [Run Locally](#run-locally)

</div>

---

## Preview

<p align="center">
  <img src="docs/media/platform-tour.gif" alt="AusbildungsWeg Platform Preview" width="720" />
</p>

> 🎬 **Lightweight MP4 Tour (914 KB):** [`docs/media/platform-tour-preview.mp4`](docs/media/platform-tour-preview.mp4)

| Day Mode (Interactive 3D Hero) | Night Mode |
| :---: | :---: |
| <img src="docs/media/hero-day.jpg" alt="AusbildungsWeg Day Hero" width="460" /> | <img src="docs/media/hero-night.jpg" alt="AusbildungsWeg Night Hero" width="460" /> |

<p align="center">
  <img src="docs/media/deckblatt-templates.jpg" alt="20 German Deckblatt Templates" width="760" />
</p>

---

## What the Platform Does

- **Opportunities Explorer (`/opportunities`)** — Search German **Ausbildung** and **Arbeit** vacancies with direct e-mail discovery, smart profile matching, and saved jobs.
- **Auto-Bewerb Center (`/auto-bewerb`)** — 7-step application workflow supporting both **Ausbildung** and **Arbeit**:
  1. Profile auto-synced from the Applicant Profile (no duplicate typing).
  2. Lightweight job-ad import & quick-add.
  3. Document upload with automatic compression + optional **Single Merged PDF** (`Deckblatt → Lebenslauf → Anschreiben → Zeugnisse → Sprachzertifikat`).
  4. Tailored German CV (Lebenslauf) generation & PDF export.
  5. DIN 5008 German cover letter (Anschreiben) generation & PDF export.
  6. Automatic anti-spam e-mail & subject variator (6 templates × 8 subject formats per mode).
  7. Background batch sending via the user's own **Gmail** or **Outlook/Hotmail** account with Inbox-Safe pacing.
- **CV Templates (`/dashboard/templates`)** — 6 modern German CV templates with photo support, live mobile/desktop preview, and instant PDF export (0% AI).
- **Deckblatt Studio (`/dashboard/deckblatt`)** — 20 curated German cover-page templates across 10 career sectors with instant PDF & PNG export (0% AI).
- **Cover Letter Builder (`/dashboard/cover-letter`)** — Standalone DIN 5008 German cover-letter builder.
- **Applicant Profile & Readiness Checker (`/bewerbung-scanner`)** — Single source of truth for your profile, synced automatically across CVs, Deckblatt, and Auto-Bewerb (0% AI).
- **Multilingual UI** — Full **German (DE)**, **English (EN)**, **French (FR)**, and **Arabic (AR / RTL)** support.

---

## Tech Stack

- **Framework:** Next.js 16 (App Router, Turbopack) + React 19 + TypeScript
- **Styling:** Tailwind CSS v4
- **Database, Auth & Storage:** Supabase (PostgreSQL + RLS + Storage)
- **PDF & Documents:** `pdf-lib`, `pdfjs-dist`, `pdf-parse`, `mammoth`
- **Mail Sending:** Gmail OAuth API & Microsoft Graph API (Outlook / Hotmail)

---

## Run Locally

### 1. Prerequisites

- **Node.js 22+** (`node -v`)
- **npm**
- A free [Supabase](https://supabase.com) project

### 2. Clone & Install

```bash
git clone https://github.com/CEODRIF/ausbildung-hunter-ai.git
cd ausbildung-hunter-ai
npm install
```

### 3. Configure Environment Variables

Copy the example file and fill in your local keys:

```bash
cp .env.example .env.local
```

Minimum required variables in `.env.local`:

```env
NEXT_PUBLIC_SITE_URL=http://localhost:3000
NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your_supabase_anon_key
SUPABASE_SERVICE_ROLE_KEY=your_supabase_service_role_key
```

> Optional keys (AI providers, Gmail/Microsoft OAuth, Cron secret) are documented inside [`.env.example`](.env.example). You can validate your environment at any time with `npm run check:env`.

### 4. Apply Database Migrations

Run the SQL migrations inside `supabase/migrations/` in your Supabase SQL Editor (or via the Supabase CLI: `supabase db push`).

### 5. Start the Development Server

```bash
npm run dev
```

Open **http://localhost:3000** in your browser.

---

## Useful Commands

```bash
npm run dev        # Start local dev server (http://localhost:3000)
npm run build      # Production build
npm run start      # Run production server locally
npm run typecheck  # TypeScript type check
npm run lint       # ESLint check
npm test           # Run Vitest test suite
```
