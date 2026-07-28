# TIRZEE Patient Registration Portal

Plain HTML/CSS/JS page (no build step) that registers patients into a Supabase
`patients` table. Existing phone numbers are redirected to `dashboard.html`
instead of creating a duplicate row.

## 1. Set up Supabase

Run this in your Supabase project's SQL editor:

```sql
create table if not exists patients (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  phone text not null unique,
  city text not null,
  created_at timestamptz not null default now()
);

alter table patients enable row level security;

-- Allow the public anon key to insert new patients
create policy "anon can insert patients"
  on patients for insert
  to anon
  with check (true);

-- Allow the public anon key to look up a patient by phone (to detect duplicates)
create policy "anon can read patients"
  on patients for select
  to anon
  using (true);
```

> The `unique` constraint on `phone` is what makes duplicate registration
> safe — even if two requests race, the second insert fails and the app
> redirects to the dashboard instead of erroring.

### Phase 12: `doctor_name` column

```sql
alter table patients add column if not exists doctor_name text;
```

Nullable — no existing-row backfill, and no new RLS policy needed (the
existing insert/select policies on `patients` are row-level, not
column-level). Registration now requires it going forward; patients
registered before this column existed just show `—` for it in the admin
table.

### Phase 4 tables (patient dashboard)

`patient_doses`, `symptom_logs`, and `injection_sites` are expected to
already exist (created separately). Their actual columns:

- `patient_doses`: `id` (uuid), `patient_id` (uuid, FK → patients.id),
  `dose_stage` (text), `start_date` (date), `is_current` (boolean)
- `symptom_logs`: `id` (uuid), `patient_id` (uuid, FK), `week_number`
  (integer), `symptoms` (text), `logged_at` (timestamp)
- `injection_sites`: `id` (uuid), `patient_id` (uuid, FK), `site_used`
  (text), `logged_at` (timestamp)

They need RLS enabled with anon insert + select policies, same pattern as
`patients`:

```sql
alter table patient_doses enable row level security;

create policy "anon can insert patient_doses"
  on patient_doses for insert
  to anon
  with check (true);

create policy "anon can read patient_doses"
  on patient_doses for select
  to anon
  using (true);

alter table symptom_logs enable row level security;

create policy "anon can insert symptom_logs"
  on symptom_logs for insert
  to anon
  with check (true);

create policy "anon can read symptom_logs"
  on symptom_logs for select
  to anon
  using (true);

alter table injection_sites enable row level security;

create policy "anon can insert injection_sites"
  on injection_sites for insert
  to anon
  with check (true);

create policy "anon can read injection_sites"
  on injection_sites for select
  to anon
  using (true);
```

`patient_doses` also needs an UPDATE policy — the dashboard's dose-change
flow flips the old row's `is_current` to `false` before inserting the new
current row, and without this the update silently affects zero rows
(RLS returns 200 with an empty result, not an error):

```sql
create policy "anon can update patient_doses"
  on patient_doses for update
  to anon
  using (true)
  with check (true);
```

> Dose stage clicks are a two-step select-then-confirm flow: clicking a
> non-current stage only highlights it and reveals a "Confirm dose: Xmg"
> button — nothing is written until that button is explicitly clicked.
> Clicking a different stage swaps the selection; clicking the
> already-selected stage again deselects it. The 7-day cooldown (see
> below) and the same-dose no-op are both checked at confirm time, not
> at selection time. Clicking the current stage itself is always a
> no-op — its dot has no click listener at all.
>
> Dose changes are gated to at most one per 7 days, checked against the
> current row's `start_date` — confirming within 7 days of the last
> change shows a block message instead of writing anything. This is a
> client-side check only, same caveat as the weight/check-in weekly
> locks.
>
> The 7-day gate only applies once a patient has more than one
> `patient_doses` row (i.e. a real change has already happened) —
> `dashboard.js` fetches a row count via `Prefer: count=exact` and skips
> the gate when `doseRowCount <= 1`. Otherwise a brand-new patient (whose
> only row is the `2.5mg` default created at registration, dated today)
> would be incorrectly blocked from ever making their first real change.

> `symptom_logs` has no weight column — the dashboard's weekly check-in
> only logs `symptoms` + an auto-computed `week_number` (weeks since
> registration), not body weight.

> Like `weight_logs`, the weekly check-in allows at most one `symptom_logs`
> row per patient per week — checked client-side before inserting, same
> caveat about no `(patient_id, week_number)` unique constraint at the
> database level. If a patient wants to change an already-logged week's
> answer, the current UI doesn't support that; the first log stands until
> the next week.

### Phase 5 table (weight tracking)

```sql
create table if not exists weight_logs (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references patients(id) on delete cascade,
  weight numeric not null,
  week_number integer not null,
  logged_at timestamptz not null default now()
);

alter table weight_logs enable row level security;

create policy "anon can insert weight_logs"
  on weight_logs for insert
  to anon
  with check (true);

create policy "anon can read weight_logs"
  on weight_logs for select
  to anon
  using (true);
```

> The dashboard allows at most one weight log per patient per week: before
> inserting, it checks `weight_logs` for an existing row with the current
> `week_number` and, if found, disables the input instead of inserting.
> This is enforced client-side only — there's no unique constraint on
> `(patient_id, week_number)` at the database level.

## 2. Add your Supabase credentials

Edit `config.js`:

```js
const SUPABASE_URL = "https://YOUR-PROJECT-REF.supabase.co";
const SUPABASE_ANON_KEY = "YOUR-ANON-PUBLIC-KEY";
const ADMIN_PASSWORD = "set-this-to-a-shared-password";
```

Both Supabase values are in Supabase dashboard → Project Settings → API. The
anon key is safe to expose in frontend code as long as RLS policies are in
place. `ADMIN_PASSWORD` gates `/patientdata/` (see below) — it's a plain
client-side string comparison, not real access control, so don't reuse a
password used anywhere else.

### Phase 6: `/patientdata/` admin reporting page

`patientdata/index.html` is a team-only dashboard (total patients, weekly
check-ins, side-effect reports, cities covered, dose-stage breakdown, and a
sortable-by-registration patient table) that reads the same Supabase project
through `../config.js`. It's gated by a simple password prompt checked
against `ADMIN_PASSWORD` in `config.js` — client-side only, meant as a
stopgap until real server-side auth exists. It's meant to be deployed so
it's reachable at `/patientdata/` on whatever domain serves this site (e.g.
`tirzee.aivorias.com/patientdata/`).

## 3. Run it locally

No build tools needed — just serve the folder statically:

```bash
cd tirzee-portal
python3 -m http.server 8000
```

Open http://localhost:8000 on your phone or in a mobile-width browser tab.

## Files

- `index.html` — registration form
- `dashboard.html` — patient dashboard (dose journey, weight tracking, weekly check-in, injection site tracker). Loads Chart.js and Tabler Icons webfont from jsdelivr.
- `app.js` — registration form logic + Supabase lookup/insert
- `dashboard.js` — dashboard logic: patient lookup by phone, dose progress, weight/symptom/injection-site logging
- `config.js` — Supabase URL + anon key + admin password (fill in before testing)
- `style.css` — mobile-first styling, TIRZEE coral (#D85A30) on white
- `patientdata/index.html`, `patientdata/admin.js`, `patientdata/admin.css` — team-only reporting page, password-gated, desktop-oriented layout on top of the shared branding in `style.css`

## Cache-busting

`style.css` is referenced with a `?v=N` query string from every HTML page
(`index.html`, `dashboard.html`, `patientdata/index.html`). Bump `N` in all
three whenever `style.css` changes — otherwise a CSS-only change can land in
the repo but not visibly show up for users on a deployment/browser that
caches static assets, which has bitten this exact style of change before.
