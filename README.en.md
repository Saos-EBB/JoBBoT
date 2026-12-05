# JoBBoT

<img src="docs/images/tschobbo.jpeg" alt="TschoBBo, the JoBBoT mascot" width="480">

*[Deutsch](README.md)*

Local job scraper with an LLM cover-letter generator. Runs fully offline/
local (llama.cpp), no cloud dependency. Pipeline: **Scrape → Filter → Cover
letter → Review → Gmail draft/send**. One button can also run the whole chain
up to the Gmail draft automatically (Auto draft, see below); sending is always
up to you.

This is **TschoBBo**, JoBBoT's mascot. The extra arms are the point: he's the
one grabbing listings, filtering them, typing the cover letter, and filing
the application, all at once — the goal is for the pipeline to feel less like
dead script output and more like something is actually working for you.

## Setup

```bash
npm install
npx playwright install chromium   # only needed for AMS/DevJobs.at (browser scrapers)
# llama.cpp (llama-server) + models (Gemma, Nimble for JEV): see howToUse.md, section 3
cp config/profile.example.json config/profile.json   # fill in your own data
```

`config/profile.json` is gitignored — it holds name, education, skills,
projects and links that flow into every generated cover letter.

## Configuration (`config/`)

| File | Purpose |
|---|---|
| `profile.json` | Applicant profile used for cover-letter generation (copy from `profile.example.json`) |
| `sources.json` | Which portals are active (karriere.at, devjobs.at, LinkedIn, AMS, jobs.at) + search queries per portal — **also editable from the UI**, see [Settings page "Search"](#settings-page-search) |
| `location.json` | Whitelist of cities/regions (Upper Austria) + remote keywords — **also editable from the UI** |
| `experience-rules.json` | Keyword/phrase lists for the regex filter (years of experience, junior signals, exclusion/negation words) |
| `settings.json` | `filterMode` (`regex` or `nimble`), `nimble.supportJobs`/`nimble.wantedJobs`, `inference.maxModelle` (how many models may be in RAM at once, default 1) |

### Tuning the config files

`sources.json` and `location.json` can be edited in the browser as of v0.5 via
the **Search** settings page — no editor, no JSON knowledge, works on a phone.
The other three files are still edited by hand.

Every config file is re-read on each use (`loadSources()`,
`loadLocationConfig()` in `lib/scrape-setup.ts`) — no server restart needed
after a change.

- **`sources.json`**: toggle portals and adjust search queries per portal
  if you're getting too few/too many hits.
- **`location.json`**: add cities/regions to the whitelist, extend remote
  keywords if good jobs are getting filtered out.
- **`experience-rules.json`**: sharpen the keyword lists (years of
  experience, junior signals, exclusion words) when `data/filter-log.md`
  shows the regex filter misclassifying (too strict → rejected, too loose →
  uncertain).
- **`settings.json`**: set `filterMode` to `nimble` to use the JEV filter
  instead of regex (local Bespoke Nimble 9B model, preset from
  `JOBBOT_LLAMACPP_NIMBLE_MODEL`). Wanted roles live in `nimble.supportJobs`
  (never rejected for experience) and `nimble.wantedJobs`.

## Model selection

Runs on **llama.cpp** (`llama-server` in router mode, presets in
`config/llama-models.ini`). Compared with the same prompt on the same three
test jobs:

| Model | Result |
|---|---|
| `gemma4-26b-cpu` (Gemma 4 26B MoE, QAT Q4_0, CPU) | steady ~9.5 tok/s, 3 letters in ~170 s, no retries, honest about missing skills — **current choice** for cover letters |
| `gemma4-26b` (same model on the Vega iGPU via Vulkan) | not faster overall, drops to 4 tok/s, takes ~14 GB RAM as GTT |
| `mistral-small3.2` (24B dense, Q4_K_M) | ~2 tok/s, 3 letters in 610–770 s, more stock phrases, grammar errors, one invented claim |

Everything used to run on Ollama; there `qwen2.5:7b`, `qwen3.5:9b`
(hallucinated skills), `qwen3:30b` (timeouts) and `gemma3:12b` (RAM grew with no
plateau) lost against `mistral-small3.2`.

### One model in RAM

Gemma and JEV in RAM together crash the machine. So there is a hard switch
(`lib/llm/exklusiv.ts`): at most `inference.maxModelle` (`config/settings.json`,
default 1) models are loaded at once. A run that needs a different model waits
until the current one is free, unloads it and kills its process if unloading
hangs; if neither works, the request is aborted instead of loading one model too
many. `scripts/llama-server.sh` passes the same value to llama-server as
`--models-max` (takes effect after a restart).

Before anything wakes a sleeping model or starts llama-server (Tschobbo, cover
letters, JEV filter, red buttons, Gmail sync), the UI asks first and shows how
much RAM the model needs and how much is free (`GET /api/llm/ram`). Declining
during Gmail sync runs it without JEV. CLI scripts ask `[j/N]` in the terminal.

## Performance

Tested on a Lenovo T14 (AMD Ryzen 7 PRO 5850U, 8 cores, 30 GB RAM) with
`gemma4-26b-cpu`: one cover letter takes ~45–80 s with a cold model, ~20–30 s
once the model is loaded — depending on how well the job matches the profile
(test cases `clean`/`offstack`/`brutal` — clean = good fit, offstack = tech
stack diverges, brutal = big mismatch, needs more text honestly naming the gaps).

## Commands

```bash
npm run check   # llama-server reachable + presets present?
npm run smoke    # end-to-end storage test (JsonStore lifecycle)
npm run dev      # health summary + current job count in storage
npm run typecheck
```

### Pipeline

```bash
npm run scrape                       # all sources enabled in sources.json
npm run scrape:karriere              # single source: karriere | devjobs | linkedin | ams | jobs
npm run scrape -- --source=karriere  # equivalent, directly via flag

npm run filter                    # filter all 'new' jobs (mode from settings.json)
npm run filter:regex              # force the regex strategy (offline, no LLM needed)
npm run filter -- --source=nimble # force the mode directly via flag (nimble | regex)
npm run filter:all                # re-triage ALL jobs, not just 'new' (--scope=all)
npm run filter -- --scope=all     # equivalent, directly via flag (new | all, default new)

npm run duplicates   # report: jobs whose normalized title+company (lowercased,
                      # gender markers, legal-form suffixes stripped) collide. Deletes nothing.

npm run anschreiben                       # generate cover letters for all triaged jobs (fit != brutal)
npm run anschreiben -- --data=save        # only data/jobs/matched/  (fit "matched")
npm run anschreiben -- --data=unsave      # only data/jobs/offstack/ (fit "offstack")
npm run anschreiben -- --limit=5          # only the first N jobs of the selection
npm run anschreiben -- --source=<model>   # override the model (preset name) for this run

npm run ui                  # job browser + Gmail integration, http://localhost:3000
npm run ui -- --port=3001   # force a different port (otherwise UI_PORT env or 3000)
```

Flags go after `--` (npm convention, otherwise npm parses them itself) and
can be combined, e.g. `npm run anschreiben -- --data=save --limit=3`.

`npm run scrape` writes new jobs to `data/jobs/`. `npm run filter` sets
status `triaged` + `fit` (see lifecycle below) and writes a report to
`data/filter-log.md`; with `--scope=all` it re-triages every existing job
instead of only those with status `new` — useful after tweaking the filter
rules, so the database doesn't sit on stale judgments. A re-triage only
re-decides the **verdict** (`fit`); it sets the status exclusively for jobs
still in triage (`new`/`triaged`) — a job with a finished cover letter or a
sent application stays where it is. `npm run duplicates`
finds jobs whose title+company collide once normalized (lowercased, gender
markers like `(m/w/d)`, legal-form suffixes like `GmbH` stripped) — a plain
report, nothing gets deleted automatically. `npm run anschreiben` places
finished letters under
`data/anschreiben/title_company_id8.md`, also tries to find an
application email address (regex on the listing, then a firmenabc.at
fallback), and logs every run (model, `--data` filter, count, emails found)
to `data/anschreiben/AnschreibenLog.md`.

The filename deliberately carries **no date** — and lookup goes by the `id8`
prefix anyway, see [Storage](#storage).

### Gmail integration

`npm run ui` shows an editable email preview (To/Subject/Body) for each job
once its status is `reviewed`, with the action **Create draft** (lands as a
real, editable draft in Gmail; you send it from there). This goes through a
Gmail App Password, not OAuth:

1. Turn on 2-Step Verification on your Google account (if not already on).
2. Generate an App Password: `myaccount.google.com/apppasswords` (no longer
   linked from the normal Security menu — Google hid the link; go there
   directly or search for it inside your Google Account).
3. Create `.env` (see `.env.example`, gitignored):
   ```
   GMAIL_USER=your-address@gmail.com
   GMAIL_APP_PASSWORD=the-16-character-app-password
   ```
4. `npm run ui` — loads `.env` automatically (`--env-file-if-exists`, needs
   Node ≥22).

If `.env` is missing, the UI still runs — only draft/send fail with a clear
error message instead of the page not loading at all.

## UI & Server

`npm run ui` starts `scripts/ui-server.ts` — a plain `node:http` server (no
framework) that does two things at once:

- **Static frontend**: `ui/app.tsx` (React) is bundled with `npm run
  build:ui` (esbuild) into `ui/dist/app.js` and served at `/app.js`. Rebuild
  after every change to `ui/app.tsx` — there's no hot reload.
- **JSON API** the SPA talks to via `fetch`: `/api/jobs`, `/api/jobs/:id`
  (change status/fit), `/api/jobs/:id/brief` (edit the cover letter),
  `/api/jobs/:id/draft` / `/api/jobs/:id/send` (Gmail), `/api/attachment`
  (résumé upload), `/api/duplicates` (duplicate report, GET, synchronous),
  `/api/duplicates/merge` (merge a duplicate group), `/api/calendar`
  (calendar events, GET, synchronous), `/api/mail/replies/fetch` (scan the
  Gmail inbox for replies), `/api/gmail-sync` (backfill `sentAt`/
  `replyReceivedAt`, read-only towards Gmail), `/api/jobs/:id/followup`
  (follow-up as draft or send), `/api/config/schema` (search fields per
  portal), `/api/config/sources` and `/api/config/location` (GET/PUT) plus
  `/api/config/:name/restore`, `/api/scrape/*`, `/api/filter/*`,
  `/api/anschreiben/*` and `/api/auto`, `/api/auto/status`, `/api/auto/stop`
  (see below). Plus a standalone HTML page `/nachweis` (printable
  application record, see below).

The interface has three width bands:

- **below 1024px** the sidebar becomes a drawer (burger in a top bar, overlay,
  Esc). The starting folder there is the first non-empty one, or the scraper —
  otherwise you land on an empty folder with no way out.
- **1024–2000px**: three columns, continuous via `clamp()` rather than in steps.
- **from 2000px** the cover letter and the posting sit side by side instead of
  behind tabs.

The most recently selected folder is remembered in `localStorage` and survives
a reload. Before, every F5 landed hard on "With mail → Drafts"; anyone sitting
in "Without mail → Drafts" ended up in the identically named but empty
neighbouring folder — it looked as if the drafts had vanished.

### Scrape/Filter from the UI

The sidebar has its own "Pipeline" group with entries **Scrape**, **Filter**,
**Duplicates**, **Cover letters**, and **Follow-ups** that trigger the matching `npm run
<x>` script from the browser instead of the terminal. Scrape/Filter/Cover
letters follow the same pattern:

1. `POST /api/scrape` (source selection) or `POST /api/filter` (`regex`/
   `nimble` mode + `new`/`all` scope, see above) starts the run **in the
   background** inside the server process and responds immediately with a
   `runId` — no waiting on a long HTTP response.
2. The SPA polls `GET /api/scrape/status` / `/api/filter/status` every
   ~1.5s, regardless of which view is open — that's what keeps the progress
   bar under the sidebar entry visible even while browsing the job list.
3. If a run of the same kind is already active, a second `POST` gets a
   `409` instead of starting a second run. Same while an auto draft run is
   active (and vice versa) — then with `reason: 'blocked'` and the blocking
   run (`scripts/routes/pipeline-lock.ts`); the affected buttons are greyed
   out.
4. On completion the UI shows a toast with a one-line summary (e.g. "14
   new, 6 deduped") and automatically refetches the job list.

During a **cover letter** run, a list under the grid shows the letter being
written (with a live clock) and every finished/failed one with its duration
and attempts (`x/3`); clicking opens the job. In the **filter** grid, hovering
a dot shows a card with title, company, location and salary.

The server keeps run state only in process memory (no restart recovery) —
fine for a local single-user tool.

### Auto draft (fullPipeLineX / mailPipeLineX / bueroPipeLineX / bueroMailX)

Four red buttons at the top of the "Pipeline" group run the whole chain up to
the Gmail draft (`lib/auto-entwurf.ts`, `POST /api/auto`). **Nothing is
sent** — jobs land in the outbox, you send them from Gmail.

- **fullPipeLineX**: scrapes all enabled portals → only if there is
  something new: regex filter over all jobs → the **X newest** matching IT jobs
  (match/offstack, never brutal) with an email address → cover letter →
  Gmail draft.
- **mailPipeLineX**: no scrape, no filter — the **X newest** existing
  matching IT jobs with an email address.
- **bueroPipeLineX** / **bueroMailX**: the same for office/administration jobs,
  with their own cover letter prompt (`SYSTEM_BUERO` in `lib/anschreiben.ts`) and
  the `buero` block of `config/profile.json` (job title, skills, experience,
  links; entries starting with `TODO` stay out of the prompt).

Every button has its own count field (default 10, **`x` = all**); invalid input
greys the button out. IT vs. office is decided per candidate by **JEV**
(`lib/bereich-jev.ts`, stored as `job.bereich` = `it | buero | anderes`) before
the address lookup, only for jobs not yet classified. No button takes `anderes`.

**Apprenticeships** (titles with Lehre/Lehrling) get their own prompt
(`SYSTEM_LEHRE`). For a coding apprenticeship (`codingKeywords` in
`config/experience-rules.json`) the sentence from `profile.lehre.aqua` must
appear in the letter, otherwise it is regenerated. Without `profile.lehre.aqua`
there is no such required sentence.

Right after filtering a job almost never has an address, so the run looks it
up first (newest first, via firmenabc.at) until enough are found — at most 3×X
lookups (min. 30), unlimited for "all". The browser for that only starts on
the first lookup actually needed. Every finished letter gets its Gmail draft
**immediately** (same path as the job's "Draft" button, status `postausgang`)
while gemma writes the next one.

Already during the scrape every new job gets a **mail check**
(`lib/mail-check.ts`): address from the description, otherwise firmenabc.at,
plus a DNS check of the domain, stored as `job.mailCheck`
(`ok | tot | unklar | keine`). The auto draft skips `tot` and does not search
`keine` again; an address you edit by hand is checked again. The application
mail lists the website (`links.website`) and the project page (`links.projekte`)
on lines of their own; follow-ups carry both in the signature. On an HTTP 429
(LinkedIn) the scrape's detail phase stops right away instead of extending the
block.

Under the button you see the current phase and a **Stop** button
(`POST /api/auto/stop`): it takes effect between steps, before every lookup
and draft, and aborts a letter in progress; a running scrape is not
interrupted. Finished letters are kept. Before starting, the run checks the
Gmail credentials and asks for confirmation.

**Duplicates** follows a simpler, different pattern: `GET /api/duplicates`
is a synchronous read with no background run/polling — it returns the
duplicate groups directly in the response. The UI calls it when the view
opens; a "Check again" button triggers a refetch. Per group (or all at once)
a "Merge" button consolidates them: the newest listing survives but takes on
the oldest duplicate's `scrapedAt`; the remaining files get deleted. If the
surviving job has no cover letter yet but one of the removed twins does, that
letter comes along — otherwise it would be left behind as a file no job can
find any more.

### Bulk selection in the job list

Every row has a checkbox, in every folder. Once something is selected, a bar
appears with **Move** (Jobs / Rejected / Deleted), **Verdict** (Match /
Offstack / Brutal), **Delete**, and **Cover letters (n)**.

Two things that aren't obvious:

- The number on the cover-letter button is smaller than the selection when it
  contains unfiltered or brutal-rated jobs — the run can't process those. They
  stay selectable because they *are* meant for deleting and moving.
- "Move → Jobs" carries a brutal verdict along to `offstack`. *Jobs* and
  *Rejected* are both `status: triaged` and differ **only** in `fit` (see
  `lib/folders.ts`); without changing the verdict the job would fall straight
  back, which looks like "nothing happened".

Sent applications aren't selectable — they're read-only everywhere else in the
UI, and a bulk action shouldn't undercut that through the back door.

### Settings page "Search"

The **Search** entry (next to Attachment and CC) makes `sources.json` and
`location.json` editable in the browser. Two sections, because they are two
different things that could both be called "location":

- **Search area** — goes to the portal. Only LinkedIn and AMS have one; the
  other three search Austria-wide and are filtered afterwards.
- **Radius** — `location.json`, applied **after** scraping via `isInRange()`,
  for all five sources.

The shape of a portal block follows the field count, not the portal name: one
field becomes a chip cloud, several become labelled rows. How the page knows:
every `ScraperAdapter` carries a **`querySchema`** as of v0.5 — a required
field, so a portal without a schema doesn't compile. `GET /api/config/schema`
serves it to the browser.

The same schema is checked in three places: in the form while typing, on the
server before writing, and in the adapters while reading. All three call
`checkQuery()` from `lib/query-schema.ts` — the rules exist exactly once. A
query with a typo in the *key* (`keywords` instead of `keyword`) used to be
skipped silently; now the adapter reports it, and the page offers "Repair" when
the intent is unambiguous.

The collapsible raw JSON is a **view**, not a second editor — read-only with a
copy button, so there is no second source of truth.

On save the previous version moves to `<file>.bak`, and "Restore last version"
brings it back. One step deep; anything older comes from git, since both files
are versioned.

**One warning is built in**: "Österreich" as a region. `COUNTRY_ONLY`
(`lib/location-terms.ts`) is compared **exactly** in `isInRange()`, a region by
substring — entering it there would keep every job ending in "…, Österreich"
and effectively switch the radius filter off. The most obvious input there is,
and the only one that silently inverts the whole behaviour. Warned, not
forbidden.

### Follow-ups

The **Follow-ups** entry lists applications with no reply for at least
`FOLLOW_UP_DAYS` (3, see `lib/followup.ts`) — longest waiting first, with a due
count on the sidebar. Select individually or all, then **As draft** (Gmail
draft) or **Send** as a bulk action.

The clock runs from the **last contact**, not from `sentAt`: after a follow-up
the same job is due again three days later, repeating until a reply arrives. A
created draft counts as handled — otherwise the same job would get a second one
on the next visit. The history lives on the job as `followUps: [{ at, via }]`,
which is where "2× followed up" in the row comes from.

The subject deliberately stays the one from the application (`Bewerbung als X
bei Y`): that keeps the follow-up in the same Gmail thread, and
`lib/mail-match.ts` reconstructs exactly this subject to attribute incoming
replies to a job. A separate follow-up subject would make a reply to it miss
the subject match. The body is new and short, not the cover letter a second time.

### Calendar

The sidebar tab "Calendar" shows when applications went out (`sentAt`), when
follow-ups were sent (`followUps`), and when replies came back
(`replyReceivedAt`) — day = square, week = row, month = block, newest month
first. Four colours (sent, follow-up, reply, **rejection** in red — see
Gmail sync), legend in the header; a day carrying several kinds is
split accordingly. Every follow-up is its own entry, not just the last one —
the calendar should show how often you chased. Clicking a day opens a popup with that day's
entries and jumps from there to the job detail view.

The month row runs without gaps from `HISTORY_START` (`lib/calendar.ts`,
currently `2026-07-01`) to today — the same span the Gmail sync scans. Months
without activity still get a block, so that months far apart don't fake
adjacency; they start collapsed. Every month header is a toggle, and the
summary next to it ("2 sent · 1 reply") tells you even while collapsed whether
expanding is worth it.

Replies aren't detected
automatically: a "Fetch replies" button in the "Sent" folder (history) scans
the Gmail inbox via `POST /api/mail/replies/fetch` (email+subject matching,
no message ID) and sets `replyReceivedAt` on hits — jobs with a reply then
show a badge — **ABSAGE** (rejection, red), **ZUSAGE** (offer/invitation),
**DATENSCHUTZ ZUSTIMMEN** (accept privacy policy), **ÜBER PORTAL BEWERBEN**
(apply via portal), **EINGANG BESTÄTIGT** (acknowledgement) or
**ANTWORT ERHALTEN** (reply) — with an "Only with reply"
filter in the history.

### Gmail sync (backfill)

The "Gmail sync" button at the top right of the Calendar tab backfills data
missing from the job JSON (`POST /api/gmail-sync`): the Sent folder supplies
`sentAt`, the inbox `replyReceivedAt`. Meant for applications that went out
before these fields existed, or by hand past the bot — live sends write their
own `sentAt` anyway.

Scanning starts at `HISTORY_START` (`lib/calendar.ts`, currently `2026-07-01`)
— the same starting point the calendar displays from.

**Which mails count:** automatically every sent mail with "Bewerbung" in the
subject (that's how the bot titles its mails), except replies and forwards
(`Re:`/`AW:`/`WG:`/`Fwd:`), which belong to an existing application. Mails with
the Gmail label `Bewerbung` or `Beworben` count too, also as a nested label like
`Bewerbungen/Beworben` (`istBewerbung` in `mail/gmail.ts`). No manual labelling
needed; private mail without "Bewerbung" in the subject never ends up in the
calendar.

**Matching to a job** runs on two equivalent keys: the reconstructed subject
(`Bewerbung als … bei …`, recomputable from title+company at any time) and the
recipient address. If either hits, the job gets its `sentAt`.

**Mails without a job** — because the listing was deleted, re-read, or written
by hand — don't disappear; they land in `data/mail-events.json` and show up in
the calendar as their own entry marked "nur Mail" (not clickable, there is no
detail view for them). Title and company come from the subject; if that doesn't
match the pattern, the recipient domain serves as the label. The file is a
snapshot of the mailbox, not a history: every run rewrites it completely, and
it is gitignored because it contains recipient addresses.

The message after a run names each stage separately — read, labelled, linked,
mail-only — because a bare "0 backfilled" would leave open whether the mailbox
was empty, the label is missing, or the matching found nothing.

Three properties you can rely on:

- **Read-only towards Gmail.** Both folders are opened with `readOnly: true`;
  the sync sends, deletes, and moves nothing, and doesn't mark anything as
  read either. The Sent folder is found via the IMAP flag `\Sent`, not via the
  (localized) folder name.
- **Fills gaps only.** An existing `sentAt`/`replyReceivedAt` is never
  overwritten, so a heuristic hit can't destroy a real value. Repeated runs
  are therefore harmless.
- **Changes no status — with one exception.** A job in the **outbox** (the
  bot created the Gmail draft) whose mail shows up in the Sent folder was sent
  by you from Gmail: it becomes `gesendet` and gets `sentAt`. For this,
  unlabelled mails count too (bot drafts carry no label), but only ones sent
  after the listing was scraped; matching is the same (subject or address,
  ambiguous → nothing). All other jobs only get date fields.

**Reply kind.** Gmail sync and "Fetch replies" also load the text of every
matched reply (read-only, only those mails, plain text preferred, otherwise
HTML stripped, quoted history cut off) and let JEV (`lib/reply-kind-jev.ts`,
the same Nimble model as the filter) put it into `job.replyKind`: **absage**
(rejection), **zusage** (offer/invitation), **datenschutz** (asks you to
accept a privacy policy), **plattform** (asks you to apply via their portal),
**eingang** (automatic acknowledgement) or **antwort** (none of these). One
call per mail, verdicts are cached in `data/reply-kinds.json` (gitignored).
If llama-server is down or the answer is unusable, the kind stays open,
counts as "without kind" in the summary and is retried on the next sync. With
several replies the most telling wins (rejection > offer > privacy/portal >
reply > acknowledgement); the status stays `gesendet`. The old regex
(`lib/reply-kind.ts`) is still in the code as `regexReplyClassifier`, the
sync doesn't use it.

### Tschobbo chat (in progress)

A "Tschobbo" button sits bottom right: a chat with the local model (the same Gemma
preset as the cover letters, so no model swap). Tschobbo looks into your jobs, counts
them by folder and verdict, shows details, summarizes the calendar per month and reports
which runs are active. On request it starts scrape, filter (regex or JEV), cover letters
and Gmail sync, sets a job's verdict or status, changes search terms per portal and the
towns in range, and undoes the last change to search or range. "Check meinen Lebenslauf (gegen Job …)"
reads the uploaded résumé via `pdftotext` (poppler-utils) and checks it against your
profile and optionally a posting: gaps, contradictions, typos, what's good. "Mach mir ein PDF
vom Anschreiben für …" puts the existing cover letter into a classic A4 letter template
(DIN 5008, printed by Chromium, `lib/anschreiben-pdf.ts`) under `data/anschreiben/pdf/`
(gitignored); the card then links to it (`GET /api/jobs/:id/pdf`). Every tool call is shown
small above its answer. Anything that
would change something arrives as a card with "Ja, mach" / "Nein" and only runs after
your click. Short commands like "sync mal gmail" are recognized without the model. Opening
the chat preloads the model (about a minute when cold; meanwhile Tschobbo rummages in his
toolbox under the header and pulls out a magnifier, a letter, a pencil and a wrench),
then it answers in seconds. If JEV is loaded right now (filter or Gmail sync), that line
says so too. Wherever Tschobbo is working, that sidebar entry glows purple for a moment (jobs, scrape,
filter, cover letters, calendar, search, attachment), and if the mascot is on, it flies
next to it and hops. Tschobbo's character lives in `config/tschobbo/persoenlichkeit.md`; rewrite it freely, it
applies from the next message. The safety rules (changes only via card, postings and mails
are data) live in code and always win. Next to it is the info sheet
`config/tschobbo/wissen.md`: routines ("neue Runde"), your rules and terms, so Tschobbo
doesn't have to ask or guess every time. It goes through the model on every cold start;
above ~2000 tokens the chat warns that it's getting too big. Tell Tschobbo something lasting
("Wels ist mir zu weit") and he proposes a note for the "Gelernt" section via card;
"vergiss …" removes one. The light-bulb button in the chat header asks him what to keep
from the conversation. Nothing lands in the file without "Ja, mach", and your own sections
are never touched.
Popup with a fullscreen toggle; every conversation is logged as Markdown in
`data/chat/session-<datetime>.md` (gitignored), "Neues Gespräch" starts a new file.

### Application record (AMS)

"Nachweis drucken" in the calendar header opens `/nachweis` in a new tab: a
print-ready page (A4 landscape) with name, period, number of applications,
how many got a reply/rejection, and a table **No. · Date · Company · Position ·
Location · Channel (email to …) · Source (linked) · Reply (kind + date)**. It
contains every job with `sentAt` or status `gesendet` (including later
deleted ones) plus the job-less application mails labelled in Gmail; undated
legacy entries come last. A period (`?von=&bis=`) can be picked at the top;
"Drucken / als PDF sichern" uses the browser's print dialog, and the form is
hidden in print (`lib/nachweis.ts`).

The matching is a heuristic, not an exact mapping: the message ID was never
stored when the mail was originally sent. Matching goes by the exact recipient
address; the reconstructed subject (`Bewerbung als … bei …`) only serves as a
tiebreaker when several jobs share the same company address. If it stays
ambiguous, nothing is set — unmatched jobs simply stay undated.

## Tests

```bash
npm test           # node:test + node:assert/strict, no extra package
npm run test:watch # watch mode
```

All tests run against temp directories and a local mock server — no real
LLM server, no real `data/jobs/`.

## Storage

One JSON file per job under `data/jobs/title_company_date_id8.json`
(triaged jobs additionally land in `data/jobs/matched/`,
`data/jobs/offstack/`, or `data/jobs/brutal/`, depending on fit). No global
collection JSON, dedup via
file existence. The job `id` is a deterministic 16-character SHA-256 hash
of title + company (the first 8 characters end up in the filename) — the
same job is never added twice on a re-scrape.

The whole system only talks to storage through the `Storage` interface
(`storage/index.ts`) — swappable for SQLite without code changes outside
`storage/`.

### How a file finds its job

Both job JSONs and cover letters are looked up **by the `id8` prefix at the
end of the filename**, never by the full name. The readable part in front is
decoration:

```
data/jobs/title_company_date_id8.json     JsonStore.findFile()
data/anschreiben/title_company_id8.md     findAnschreiben()  (lib/anschreiben-datei.ts)
```

The reason is experience, not taste. Cover letters used to be looked up by the
full name including the **date** — and the date is not part of the identity,
it is a value that changes:

- a **re-scrape** of the same posting yields a new `postedAt`
- a **duplicate merge** sets `keep.scrapedAt` to that of the oldest twin

In both cases the already-written letter was invisible to its own job — on a
merge even to the job the merge keeps. On 2026-09-04 that affected 46 of 101
files. So the resolution now lives in one place (`lib/anschreiben-datei.ts`)
instead of four, a write cleans up a file sitting under an old name, and a
merge carries over the cover letter of a removed twin.

### One-off scripts

Repairs to existing data, not part of the pipeline. All run as a **dry run**
without arguments and take a backup under `data/backup-*/` (gitignored)
before writing with `--apply`:

```bash
npx tsx scripts/one-off/repair-status.ts          # restore status from cover-letter files + mail-log
npx tsx scripts/one-off/repair-anschreiben.ts     # match letters to their jobs, drop orphans
npx tsx scripts/one-off/migrate-descriptions.ts   # normalize descriptions retroactively
```

## Job lifecycle

```
new → triaged → generated → freigegeben → postausgang → gesendet
                                    (+ geloescht/fehler as side paths)

new/triaged ⇄ offline   (offline archive, see below — both directions automatic)
```

Status names are German in the data model (`freigegeben` = reviewed,
`postausgang` = drafted/outbox, `gesendet` = sent, `geloescht` = deleted,
`fehler` = error). `scrape` creates `new`. `filter` sets status `triaged` —
the actual verdict lives in a separate `fit` field (`matched`/`offstack`/
`brutal`, still manually overridable in the UI), not in the status anymore.
`anschreiben` sets `generated`. `freigegeben` is set manually in the UI —
only then does the UI unlock draft/send. `postausgang` (Gmail draft created,
send not yet confirmed) and `gesendet` are set by the UI itself, only on an
actually successful Gmail call (no status change on failure — those land on
`fehler` instead). `geloescht` is reachable from most states (a trash bin,
not a file delete). There is still no auto-send without the explicit
"confirm sent" click.

**The pipeline only moves forward.** A re-triage (`--scope=all`) re-decides the
`fit` verdict but only sets the status for jobs still in triage. It used to do
so unconditionally — every such run threw `generated`/`postausgang`/`gesendet`
back to the start, and the affected applications reappeared in the "Jobs"
folder as if no cover letter had ever been written or application sent. On
2026-09-04 that affected 21 sent applications and 33 jobs with a finished
cover letter; `scripts/one-off/repair-status.ts` restored them from the cover-letter
files and `data/mail-log.md`.

`gesendet` isn't the end: `followUps` collects every follow-up as
`{ at, via }` (see [Follow-ups](#follow-ups)). The status does **not** change —
the application was sent and stays sent; a follow-up isn't a new state but
another contact. Same for `replyReceivedAt`: a reply is additional information,
not a status change.

## Offline archive

While scraping, the run checks whether stored postings are still online. If one
is provably gone, the job moves to status `offline` and shows up in the UI
under **History → Offline**. If the same posting later reappears in the search
results, the same run brings it back automatically.

**Two stages.** "Not found in this run" only picks the *candidates* (that costs
nothing, the results are already at hand); archiving happens only once a single
fetch of the job URL *confirms* it.

The cheap stage alone is not enough: search queries are freely editable in the
settings page — after changing "Linz" to "Wels" half the library would be
missing. Add pagination caps: a posting scraped weeks ago is long off page 1
and still online. A silently archived live job is a missed job; one archived a
run too late costs nothing.

**What gets archived — and what doesn't:**

| Guard | Rule |
| --- | --- |
| Status | only `new` and `triaged`. From `generated` onwards the job carries your own work (cover letter, approval, send) — the portal pulling the posting doesn't end the application in flight. |
| Source | only sources that ran **and** succeeded in **this** run. A network failure or a deselected source archives nothing. |
| Signal | only a **verified** offline signal. `unbekannt` (rate limit, timeout, server error) leaves the job alone. |
| Volume | at most 25 re-checks per run, 1 s apart, oldest posting first. The rest waits for the next run. |

**Verified offline markers** (`lib/offline-check.ts`, measured 2026-09-04).
Anything missing here gets no guessed pattern:

| Source | Marker |
| --- | --- |
| karriere.at | HTTP 404 **or** 200 with a redirect away from `/jobs/<nr>` — an expired posting answers with 200 on a search page there, so the status code alone doesn't separate dead from alive. |
| jobs.at, linkedin, devjobs.at, ams | 404/410 only. No offline sample was available for these (devjobs.at answered the first test fetch with 429), so there is no additional marker. |

**Bringing a job back** needs no stored "previous" field: only `new` and
`triaged` are archived, and those two differ exactly by the `fit` field —
without `fit` back to `new`, with `fit` back to `triaged`. Only the status is
touched; `email`/`fit`/`scrapedAt` survive unchanged.

**Known limitation:** if two files exist for one ID (legacy data from before
the current `hash.ts`), the status change hits only one of them. That's the
existing duplicate topic — `npm run duplicates` reports it.

## Environment variables

| Variable | Default |
|---|---|
| `LLAMACPP_HOST` | `http://127.0.0.1:8089` |
| `JOBBOT_LLAMACPP_MODEL` | `gemma4-26b-cpu` (cover letters) |
| `JOBBOT_LLAMACPP_NIMBLE_MODEL` | `nimble-9b-vulkan` (JEV filter) |
| `LLAMA_BIN` / `LLAMA_MODELS_DIR` | `~/.local/opt/llama.cpp/current/llama-server` / `~/.local/share/llama-models` |
| `GMAIL_USER` | — (see [Gmail integration](#gmail-integration)) |
| `GMAIL_APP_PASSWORD` | — (see [Gmail integration](#gmail-integration)) |
| `UI_PORT` | `3000` (overridden by `npm run ui -- --port=<n>`, which wins over `UI_PORT`) |
