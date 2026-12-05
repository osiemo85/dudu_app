# Project Structure and Naming

This document describes the intended demo layout. Some directories may not exist yet; create them as implementation proceeds. Keep files focused by feature and use clear, consistent snake_case names for Python modules/data and PascalCase for React components.

```text
├── docs/
│   ├── AGENTS.md                 # Primary instructions; read first
│   ├── STRUCTURE.md              # Layout and naming conventions
│   ├── SPECS.md                  # Functional specifications
│   ├── DATA_MODEL.md             # Planned table schemas, provenance, seed rules
│   └── KENYA_CONTEXT.md          # Planned regional/season decision context
│
├── backend/                      # FastAPI service (planned)
│   ├── app/
│   │   ├── main.py
│   │   ├── api/v1/
│   │   │   ├── disease.py
│   │   │   ├── planting.py
│   │   │   ├── location.py
│   │   │   ├── season.py
│   │   │   ├── admin.py          # Demo-table CRUD and manual test records
│   │   │   └── health.py
│   │   ├── models/               # Pydantic request/response schemas
│   │   ├── services/             # Decision logic
│   │   │   ├── disease_engine.py
│   │   │   ├── planting_engine.py
│   │   │   └── context.py        # Location and season resolution
│   │   ├── data_access/          # Read/write JSON or SQLite tables
│   │   └── core/
│   │       ├── config.py
│   │       └── disclaimers.py
│   ├── requirements.txt
│   └── README.md
│
├── frontend/                     # Existing Next.js app
│   ├── app/
│   │   ├── layout.tsx
│   │   ├── page.tsx              # Landing/module selector
│   │   ├── disease/page.tsx
│   │   ├── planting/page.tsx
│   │   ├── admin/page.tsx        # Demo data entry/editing
│   │   └── api/                  # Optional proxy handlers
│   ├── components/
│   │   ├── LocationSeasonPicker.tsx
│   │   ├── DiseaseUpload.tsx
│   │   ├── PlantingForm.tsx
│   │   ├── AdviceCard.tsx
│   │   ├── ClarificationPrompt.tsx
│   │   └── DisclaimerBanner.tsx
│   ├── lib/
│   │   ├── api.ts
│   │   └── types.ts
│   ├── public/
│   └── package.json
│
├── data/                         # Editable simulated data; source of demo records
│   ├── counties.json
│   ├── seasons.json
│   ├── crops.json
│   ├── diseases.json
│   ├── disease_treatments.json
│   ├── outbreaks.json
│   ├── planting_calendars.json
│   ├── certified_inputs.json
│   ├── weather_simulated.json
│   ├── extension_advice.json
│   ├── indigenous_knowledge.json
│   └── agro_ecological_zones.json
│
└── README.md                     # Demo setup and run instructions
```

## Data flow

1. The user grants browser location or chooses a location manually. Data contributors can enter manually chosen coordinates through the clearly labeled demo/admin path.
2. The app resolves the location to the available county/area and agro-ecological context. It asks the user to correct ambiguous or missing context.
3. The app determines candidate season context from dated local calendar records and user input; it asks for clarification when the records conflict or do not cover the area.
4. A module gathers relevant user observations and matching simulated records, then returns structured advice with provenance, dates, confidence/uncertainty, and a disclaimer.
5. All advice should make its evidence status clear: simulated, user-entered, pending validation, or verified source record.

## Naming and API conventions

- Python files and data fields use `snake_case`; React components use `PascalCase`; routes use lowercase feature names.
- Backend routes use `/api/v1/` and return typed Pydantic models.
- Use stable IDs for data records. Include `source`, `source_date` or period, `geographic_scope`, and `evidence_status` where relevant.
- Avoid encoding changing business rules in UI text or route handlers; place them in services and editable data.
- Keep actual user location separate from manually entered coordinates for test/demo records.

## Implemented disease agent workflow

- `/api/v1/disease/plant-parts` exposes the one controlled list used by the farmer
  affected-part dropdown and the disease-symptom admin dropdown. The selected exact
  value is required before matching and both AI and fallback lookup query only
  symptom rows with that `plant_part`. Legacy free-text values must be corrected
  explicitly by an administrator; they are not silently mapped.

- `backend/app/services/disease_agent.py`: a photo-symptom agent, local evidence search
  agent, and final-judge agent. The photo agent returns a short description and visible
  symptoms; the search agent can query only exact farmer or photo observations; the judge
  reviews image analysis and retrieved records before selecting possible matches. Each
  role has a structured output and distinct local run metadata. An optional officer
  report agent runs only with farmer consent.
- `backend/app/services/disease_engine.py`: resolved context, validated advisory assembly,
  visible fallback behavior, then consent-gated persistence.
- `backend/app/services/outbreak_recorder.py`: consent-gated photo lifecycle and compact
  outbreak review records: analysis timestamp, image description, farmer symptoms,
  local image path, and an expert decision/comment.
- `backend/app/services/evidence_storage.py`: local development photos or private
  Supabase Storage uploads/downloads in production; database-write failure cleanup.
  `image_path` holds a local path or a `supabase://bucket/path` reference.
- `backend/app/core/config.py`: `ENV=prod` resolves `SUPABASE_DATABASE_URL` for all
  repositories and Alembic and requires the Supabase HTTPS URL, secret key and bucket.
- `backend/app/data_access/disease_repository.py`: atomic case and pending observation writes.
- `backend/app/data_access/schema.py`: bundled schema-only bootstrap for both
  database backends, with no external seed-file dependency or sample records.
- `data/seed.sql` and legacy fixture SQL: optional local files ignored by Git;
  loaded only with local `LOAD_DEMO_SEED=true`, never in hosted deployments.
- `docs/DISEASE_UI_TEST_GUIDE.md`: administrator UI entries and expected results
  for seed-free disease testing.
- Crop-health admin `disease_cases`: full evidence, photos, agent identities/runs and review
  fields. `reviewed_disease_id` is a separate expert correction linked to an existing
  disease record; an additive migration preserves original `result_json`. Approved
  farmer cases may query the simulated agrovet directory for the reviewed disease
  and a user-selected county/area. Other modules remain independently reachable.
- `backend/app/services/agrovet_inventory.py` and `/api/v1/agrovets`: owner-scoped drug
  listings. `agrovet_drugs` links an existing shop and disease, with reported availability;
  an assigned registered owner manages several listings in `/agrovets/mine`.
- Crop-health admin `agrovets` assigns the owner account; `agrovet_drugs` lets admins add
  or correct listings. An existing shop row links to a preselected new-drug form.
  The case's agrovet-location endpoint offers areas with listings for its reviewed disease.
  Both views retain clear unverified evidence labels.

## Planting agent workflow

- `backend/app/services/planting_agent.py` runs the planting agent and validates
  its two read-only crop and forecast tool calls before presenting results.
- `data/planting_tables.sql` contains editable simulated area candidates and
  seasonal forecast fixtures. Startup migrates the old `weather_samples` table
  to `weather_forecasts` and extends `crops` with rain-duration requirements.

`backend/app/services/planting_details.py` assembles area/season/crop plans and
supplier listings from local records for `/api/v1/planting/crops/{id}/details`;
`frontend/components/CropDetails.tsx` displays them from planting result cards.

`data/user_plans.sql` defines local accounts, sessions, saved snapshots and notes.
`backend/app/services/accounts.py` and `user_plans.py` implement authentication,
ownership and persistence; `backend/app/api/v1/user_plans.py` exposes their typed
API. `frontend/app/planting/plans/page.tsx` provides the farmer's saved plans.

`data/management_enrichment.sql` supplies one-time fictional structured plan
fixtures. `management_plans`, `management_stages`, `stage_inputs`, `inputs` and
`stage_treatments` are editable in the planting admin; `PlanContent.tsx` renders
both the plan preview and the saved snapshot.


## Duducare interface and PWA

- `frontend/components/DashboardShell.tsx`: shared responsive navigation and account access.
- `frontend/components/ContextFields.tsx`: explicitly selected area/season for planting and chat.
- `frontend/components/PlantingForm.tsx`, `CropPlanPreview.tsx`, `SavedPlans.tsx`: restored independent local planting demo, plan stages and account snapshots.
- `frontend/components/FarmChat.tsx`: tab-only, single-question scripted assistant with context and provenance.
- `backend/app/models/chat.py`, `services/farm_chat.py`, `api/v1/chat.py`: typed chat contract, local decisions and thin route.
- `data/chat_guidance.json`: editable scripted examples and their provenance.
- `frontend/components/FarmNotebook.tsx`: browser-local plot observations, search and JSON export; no GPS or shared farm messaging.
- `frontend/app/manifest.ts`, `public/sw.js`, `public/offline.html`: install metadata, public-only offline fallback, and brand icons. The full app is not cached offline.

## Animal health and account/language additions

- `/health`: shared crop/animal module selector; `/animal-health` assessment and
  `/animal-health/cases` private saved observations.
- `models/animal_health.py`, `services/animal_health.py`, `api/v1/animal_health.py`:
  typed contract, service decisions, and authenticated case endpoints.
- `data/animal_health.json`: simulated species/symptom records with provenance;
  `data/animal_cases.sql`: private case schema. SQLite initialization is additive;
  PostgreSQL uses explicit migration `20261121_01` or exported manual seed.
- `components/LanguageProvider.tsx`, `lib/sw.json`: React-based authored interface
  translations and persistent device language, without DOM text rewriting.
- `components/AccountMenu.tsx`: anchored native account popover, avatar-only
  trigger, profile/settings navigation and logout.
- `/profile` and `components/ProfilePage.tsx`: authenticated account editing.
  `/proflile` redirects to `/profile`; `/settings` exposes device language settings.

## Persistent expert messaging

- `data_access/messaging_schema.py` and Alembic `20261122_02`: additive profile
  county/area fields and private conversation/message schema, with no seed accounts.
- `models/messaging.py`, `services/messaging.py`, `data_access/messaging_repository.py`,
  `api/v1/messaging.py`: typed participant-only messaging, retry deduplication,
  history pagination and explicit read watermarks.
- `components/ExpertChat.tsx`, `app/chat/messaging.css`: expert picker, inbox,
  conversation history and replies at `/chat`.
- `components/MessagingProvider.tsx`, `lib/messaging.ts`: shared unread count and
  typed browser contract; `NavigationLink.tsx` renders accessible icon badges.
- The original `FarmChat.tsx` scripted assistant remains at `/chat/assistant`.
  It does not share or analyse private expert conversations.

## Farm profile, seasonal history and home dashboard

- `data_access/farm_schema.py` and Alembic `20261205_01`: additive, seed-free
  `farm_profiles`, `farm_plots`, `farm_crop_records` and `farm_livestock_records`.
  Every row is a farmer-reported observation (`evidence_status: farmer_reported`).
- Seasons are free-text labels plus a year (`season_label`, `season_year`), with
  suggestions from existing records and the `seasons` table. There is no fixed
  national calendar; labels are normalised ("long rains" → "Long rains") so they aggregate.
- Location: county/area typed manually, plus optional coordinates from device GPS
  (requested only after the farmer presses the button) or typed manually. Coordinates
  are rounded to 4 decimals (~11 m), labelled by source, and shown to administrators
  only when the farmer ticks "share exact coordinates".
- `services/farm_records.py`, `api/v1/farm.py`: owner-scoped CRUD under `/api/v1/farm/*`;
  admin cross-farmer tables under `/api/v1/admin/farm-records/{crops,livestock,farmers}`
  with season/year/county/crop/species/farmer filters and whitelisted sorting.
  The farm router is registered before the admin router so the admin
  `/{module}/{table}` catch-all does not shadow these paths.
- `services/dashboard.py`, `GET /api/v1/dashboard/overview`: login required. Admins
  see all aggregates (accounts, counties); farmers see system-wide crop/livestock/
  disease aggregates plus their own summary, never other farmers' rows. Livestock
  totals use each farmer's latest record per species. Diagnosis counts include only
  expert-approved cases.
- Frontend: `/profile` tabs (Account, Location, Land, Crops, Animals) in
  `components/farm/*`; `/admin/farm-records` for administrators with CSV export;
  `/` shows `components/dashboard/HomeDashboard.tsx` when signed in and the
  original landing page when signed out.

## Mkulima AI help assistant

Self-contained. It depends only on the shared settings, database connection,
account checks and the `farmApi` fetch helper.

- `backend/app/mkulima/`: `schema.py` (tables), `models.py` (Pydantic),
  `knowledge.py` (PDF extraction, chunking, embeddings, storage, search),
  `assistant.py` (agent, citation validation, rate limit), `router.py`
  (`/api/v1/mkulima/ask` public; `/api/v1/mkulima/documents` admin-only list,
  upload and delete). It is wired in by one router include in `app/main.py`, one
  schema call in `data_access/database.py`, and migration `20261205_02_mkulima_ai.py`.
- `backend/tests/test_mkulima.py`: fake embeddings and a stubbed agent; no
  OpenAI calls.
- `frontend/components/mkulima/`: `MkulimaChat.tsx` (floating widget, mounted
  in `app/layout.tsx`), `MkulimaKnowledge.tsx` (admin page at
  `app/admin/mkulima/page.tsx`), `MarkdownAnswer.tsx` (Markdown rendering and
  descriptive in-app links), `mkulima.css`. Types are in `frontend/lib/mkulima.ts`.
- `docs/USER_GUIDE.md`: the user guide and FAQ, with a direct in-app link in every answer.
  `backend/scripts/build_user_guide.py` renders it to `docs/USER_GUIDE.pdf` (headless
  Chrome) for upload at `/admin/mkulima`. Rebuild the PDF after editing the guide, and
  update the guide when routes change.
