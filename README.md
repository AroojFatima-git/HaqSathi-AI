# HaqSathi AI

HaqSathi AI is an Urdu-first assistant for finding Pakistani scholarships and
government schemes. The Next.js App Router frontend collects a profile, shows
explainable scheme matches, and provides a document checklist and chat guidance.
The FastAPI backend reads the live `public.schemes` table when configured.
Bundled CSV data is available only as a local-development fallback; production
never silently returns demo matches.

## Architecture

The FastAPI backend is exported as `app` from `api/index.py` and exposes:

- `POST /api/analyze` — builds a validated profile, scores each scheme against
  only its recorded criteria, and returns document tips.
- `POST /api/chat` — answers with the user's profile, server-computed matches,
  and unmet or unverified criteria as context.

Vercel maps Python files in the root `api/` directory to individual routes, so
`api/analyze.py` and `api/chat.py` expose these endpoints in production and
delegate to the shared FastAPI handlers in `api/index.py`.

The specialist agents under `api/agents/` are:

1. **Profile agent** — validates structured details and extracts supported
   fields from English or Roman Urdu text.
2. **Eligibility agent** — applies deterministic weighted scoring against
   explicit scheme data.
3. **Document agent** — deduplicates documents for matches scoring 60 or higher
   and provides Roman Urdu tips.
4. **Guidance agent** — responds using the profile and scheme evidence, with a
   reminder to verify deadlines on the official portal.

`api/agents/llm_client.py` tries Gemini (`gemini-3.8-flash`), then OpenRouter
(`deepseek/deepseek-v4.1-flash`), then Groq (`openai/gpt-oss-120b`). If no
provider key is configured or every provider is unavailable, the agents use
grounded rule-based fallback responses. Check the [Gemini model list](https://ai.google.dev/gemini-api/docs/models),
[OpenRouter model catalog](https://openrouter.ai/models), and
[Groq's supported models](https://console.groq.com/docs/models) and
[deprecations](https://console.groq.com/docs/deprecations) before changing a
configured model.

## Scheme data

`data/mock_schemes.csv` is pipe-delimited (`|`). Its columns, in order, are:

```text
id|name|category|province|education_levels|gender|min_age|max_age|max_income_pkr|min_marks_pct|required_flags|documents|description_en|description_urdu|official_url|deadline_status
```

List-valued fields (`education_levels`, `required_flags`, and `documents`) use
semicolons (`;`) between values. Empty numeric fields mean that no value is
specified in the source data.

When both `SUPABASE_URL` and `SUPABASE_KEY` are set, the API reads every row
from `public.schemes` and computes matches against those database rows. In local
development only, if both variables are absent, it uses this CSV as a demo
fallback. A partial configuration is an error, and production (including
Vercel) returns a clear service error instead of falling back to demo data.
Create a table with columns that match the CSV before configuring the server
variables:

```sql
create table public.schemes (
  id text primary key,
  name text not null,
  category text,
  province text,
  education_levels text[] not null default '{}',
  gender text,
  min_age integer,
  max_age integer,
  max_income_pkr bigint,
  min_marks_pct numeric,
  required_flags text[] not null default '{}',
  documents text[] not null default '{}',
  description_en text,
  description_urdu text,
  official_url text,
  deadline_status text
);
```

For account profile, saved-scheme, and checklist sync, create these tables and
enable row-level security. The browser uses its authenticated Supabase session;
policies restrict every row to the matching `auth.uid()` owner. `match_snapshot`
keeps saved cards renderable after reload without requiring a current analysis:

```sql
create table if not exists public.user_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  age integer check (age between 0 and 120),
  gender text,
  province text,
  education_level text,
  monthly_income_pkr bigint check (monthly_income_pkr >= 0),
  marks_pct numeric check (marks_pct between 0 and 100),
  occupation text,
  flags jsonb not null default '{}'::jsonb,
  preferred_language text not null default 'en'
    check (preferred_language in ('en', 'roman_urdu', 'ur')),
  is_admin boolean not null default false
);

alter table public.user_profiles add column if not exists age integer;
alter table public.user_profiles add column if not exists gender text;
alter table public.user_profiles add column if not exists province text;
alter table public.user_profiles add column if not exists education_level text;
alter table public.user_profiles add column if not exists monthly_income_pkr bigint;
alter table public.user_profiles add column if not exists marks_pct numeric;
alter table public.user_profiles add column if not exists occupation text;
alter table public.user_profiles add column if not exists flags jsonb not null default '{}'::jsonb;
alter table public.user_profiles add column if not exists is_admin boolean not null default false;

create table if not exists public.saved_schemes (
  user_id uuid not null references auth.users(id) on delete cascade,
  scheme_id text not null,
  match_score smallint not null check (match_score between 0 and 100),
  match_snapshot jsonb not null,
  primary key (user_id, scheme_id)
);

create table if not exists public.user_checklists (
  user_id uuid not null references auth.users(id) on delete cascade,
  document_name text not null,
  is_checked boolean not null default false,
  primary key (user_id, document_name)
);

alter table public.user_profiles enable row level security;
alter table public.saved_schemes enable row level security;
alter table public.user_checklists enable row level security;

drop policy if exists user_profiles_owner_policy on public.user_profiles;
drop policy if exists "Users manage their own language preference" on public.user_profiles;
create policy user_profiles_owner_policy
  on public.user_profiles
  for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists saved_schemes_owner_policy on public.saved_schemes;
create policy saved_schemes_owner_policy
  on public.saved_schemes
  for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists user_checklists_owner_policy on public.user_checklists;
create policy user_checklists_owner_policy
  on public.user_checklists
  for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists schemes_public_read_policy on public.schemes;
create policy schemes_public_read_policy
  on public.schemes
  for select
  to anon, authenticated
  using (true);

drop policy if exists schemes_admin_manage_policy on public.schemes;
create policy schemes_admin_manage_policy
  on public.schemes
  for all
  to authenticated
  using (
    exists (
      select 1 from public.user_profiles
      where user_id = auth.uid() and is_admin = true
    )
  )
  with check (
    exists (
      select 1 from public.user_profiles
      where user_id = auth.uid() and is_admin = true
    )
  );

alter table public.schemes enable row level security;
revoke insert, update, delete on public.schemes from public, anon;
grant select on public.schemes to anon, authenticated;
grant insert, update, delete on public.schemes to authenticated;
grant select, insert, update on public.schemes to service_role;

revoke insert, update, delete on public.user_profiles from public, anon, authenticated;
revoke insert (is_admin), update (is_admin)
  on public.user_profiles from public, anon, authenticated;
grant select on public.user_profiles to authenticated;
grant insert (
  user_id, age, gender, province, education_level, monthly_income_pkr,
  marks_pct, occupation, flags, preferred_language
) on public.user_profiles to authenticated;
grant update (
  user_id, age, gender, province, education_level, monthly_income_pkr,
  marks_pct, occupation, flags, preferred_language
) on public.user_profiles to authenticated;

revoke all on public.saved_schemes, public.user_checklists from public, anon;
grant select, insert, update, delete on public.saved_schemes to authenticated;
grant select, insert, update, delete on public.user_checklists to authenticated;
```

`is_admin` is intentionally omitted from the authenticated column grants, so
users cannot promote themselves through the browser profile upsert. After
creating an account, set its `user_profiles.is_admin` value to `true` from the
Supabase SQL Editor using that account's `auth.users.id`, for example:

```sql
update public.user_profiles
set is_admin = true
where user_id = '<auth.users.id>';
```

The API and CSV upload script use the server-only `SUPABASE_KEY`; ensure the
`service_role` role has the grants above. In particular, without `SELECT` on
`public.schemes`, analysis will return an error rather than use demo records.
For an existing table that reports a Supabase permission error, run this in the
Supabase SQL Editor:

```sql
grant usage on schema public to service_role;
grant select, insert, update on table public.schemes to service_role;
```

The Admin page checks
the signed-in user and that profile flag; the RLS policies remain the authority
for every scheme mutation. Remove any older permissive write policies on
`public.schemes`; PostgreSQL combines permissive policies with OR, so a broad
legacy policy could otherwise bypass the admin-only rule.

The Admin CSV tool expects comma-separated files (quoted fields are supported)
with this exact header order; list-valued columns use semicolons:

```text
id,name,category,province,education_levels,gender,min_age,max_age,max_income_pkr,min_marks_pct,required_flags,documents,description_en,description_urdu,official_url,deadline_status
```

## Environment variables

Copy `.env.example` to `.env.local` for local use and set the keys you have. The
Gemini, OpenRouter, and Groq keys are optional; without them the API uses its
rule-based fallbacks. Supabase scheme storage is required in production.
Locally, if both server-side Supabase values are absent, the CSV is used as demo
data; the FastAPI backend loads `.env.local` or `.env`. Email/password auth and
account language sync require the public Supabase URL and anon key; without them
guests can still use local demo analysis. Run the SQL above in the Supabase SQL
Editor to create the scheme and account tables, grant server access, and set
owner-only RLS policies before testing database analysis, persistence, or Admin
access.

```text
GEMINI_API_KEY=
OPENROUTER_API_KEY=
GROQ_API_KEY=
SUPABASE_URL=
SUPABASE_KEY=
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
```

`NEXT_PUBLIC_SUPABASE_ANON_KEY` is intended for browser use and must be
restricted with Supabase row-level security. Never put a service-role or other
secret key in a `NEXT_PUBLIC_` variable. `SUPABASE_KEY` is server-side only.
Keep real credentials out of source control. `.env` files are ignored by Git.

The app stores guest language preferences in browser local storage. When signed
in, it loads the account profile and preferred language into the form; clicking
**Find my matches** upserts the profile. Saved schemes and document checklist
checkboxes are also persisted per account. Guest analysis remains available;
guests can use device-local language preferences but need to sign in to save or
view account data. The Admin dashboard requires `is_admin = true` and its
scheme writes are additionally restricted by the table's RLS policy.

### Preferred language

The language selector supports English (`en`), Roman Urdu (`roman_urdu`), and
Urdu (`ur`). It updates the dashboard and sign-in modal immediately, and the
selection is saved in browser local storage for guests or synced to
`user_profiles.preferred_language` for signed-in users. The save confirmation
is shown below the selector so it does not change the selector card's height.

Urdu uses right-to-left layout and displays each scheme's `description_urdu`
when available. English and Roman Urdu use the available English scheme
description; other scheme facts and criteria remain unchanged. The selected
language is included in `/api/analyze` and `/api/chat` requests so guidance and
document tips follow the preference. The Admin dashboard itself remains in
English.

## Run locally

From the repository root, install the project dependencies. Uvicorn is a local
development server and is intentionally not added to the constrained
`requirements.txt`:

```powershell
npm install
python -m pip install -r requirements.txt
python -m pip install uvicorn
Copy-Item .env.example .env.local
```

Start each server in its own terminal:

```powershell
# Terminal 1 — FastAPI at http://127.0.0.1:8000
python -m uvicorn api.index:app --reload --port 8000
```

```powershell
# Terminal 2 — Next.js at http://localhost:3000
npm run dev
```

In development, `next.config.ts` proxies `/api/*` requests to FastAPI. The
rewrite is disabled for production builds.

Useful checks:

```powershell
npm run typecheck
npm run build
python -m unittest discover -s tests -v
```

## Deploy to Vercel

1. Push the repository to GitHub and import it as a Vercel project. Keep the
   **Root Directory** at the repository root and the **Framework Preset** set
   to **Next.js** (`vercel.json` also selects Next.js).
2. Add `SUPABASE_URL` and the server-only `SUPABASE_KEY` to the Vercel
   project's **Settings → Environment Variables** for every deployment
   environment. These are required: production analysis fails closed without
   them and never uses the bundled demo CSV. Ensure the Supabase `service_role`
   has the `public.schemes` grants in the SQL above. Add `GEMINI_API_KEY`,
   `OPENROUTER_API_KEY`, and `GROQ_API_KEY` for AI responses; any can be omitted
   because grounded rule-based replies remain available. Add
   `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` for browser
   auth and language sync. Never put the server key in a `NEXT_PUBLIC_`
   variable. Do not commit real values.
3. In Supabase, enable Email auth and set the Site URL and allowed redirect
   URLs to your Vercel domain (and `http://localhost:3000` for local testing).
   Create the account tables and owner-only row-level security policies using
   the SQL above before testing profile, saved-scheme, or checklist sync.
4. If using Supabase for scheme storage, create `public.schemes` and upload the
   dataset from the repository root:

   ```powershell
   python scripts/csv_to_supabase.py
   ```

   The upload script reads `data/mock_schemes.csv` and upserts records by `id`.
   The deployed app reads schemes from `public.schemes`; the upload script
   upserts the bundled sample dataset. Replace or augment those sample rows
   with verified, current scheme information before making results available to
   users. CSV fallback is intended for local demos only.
5. Deploy with Vercel’s Git integration, or use the CLI from the repository
   root:

   ```powershell
   npm install --global vercel
   vercel login
   vercel link
   vercel deploy
   ```

   Test the preview URL before promoting a deployment with
   `vercel deploy --prod`. Verify the homepage, then test `POST /api/analyze` and
   `POST /api/chat` on the deployment URL. Check Vercel runtime logs if a
   Python function returns an error.

Keep the project’s Vercel framework preset as **Next.js** so the frontend is
built by Next.js while the Python function entrypoints in the root `api/`
directory serve the backend routes.
