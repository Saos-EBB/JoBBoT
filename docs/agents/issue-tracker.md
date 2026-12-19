# Issue-Tracker: GitHub

Issues und Specs leben als GitHub-Issues in diesem Repo. Alles über `gh`, Repo aus `git remote -v`.
Nur in dieses Repo schreiben. Vor dem ersten `gh issue create` einer Session:
`gh repo view --json nameWithOwner` prüfen.

## Befehle
| Zweck | Befehl |
|---|---|
| anlegen | `gh issue create --title "…" --body-file body.md --label needs-triage` |
| lesen | `gh issue view <n> --json number,title,body,labels,comments` |
| offene listen | `gh issue list --state open --label <label>` |
| Sub-Issue | `gh issue create --parent <n> …` oder `gh issue edit <n> --add-sub-issue <kind>` |
| blockiert von | `gh issue create --blocked-by <a>,<b> …` oder `gh issue edit <n> --add-blocked-by <a>` |
| offene Blocker zählen | `gh api repos/{owner}/{repo}/issues/<n> --jq .issue_dependencies_summary.blocked_by` |
| kommentieren | `gh issue comment <n> --body-file c.md` |
| Label setzen/entfernen | `gh issue edit <n> --add-label <l>` / `--remove-label <l>` |
| schließen | erst `gh issue comment <n> --body "…"`, dann `gh issue close <n>` |

`--parent` und `--blocked-by` brauchen gh ≥ 2.94. Ältere Version: Zeile `Blocked by: #a, #b` bzw.
`Part of #n` oben in den Body.

## Labels
| Label | Bedeutung |
|---|---|
| `needs-triage` | neu, noch nicht bewertet |
| `needs-info` | Rückfrage an den Ersteller offen |
| `ready-for-agent` | klar genug, dass ein Agent es ohne Rückfrage umsetzen kann |
| `ready-for-human` | braucht Entscheidung oder Arbeit von Kevin |
| `wontfix` | wird bewusst nicht gemacht (Grund im letzten Kommentar) |

Zuordnung zu den Rollen der Skills: [triage-labels.md](triage-labels.md).
Kommentare von Agents beginnen mit `🤖`, damit sie von Kevins eigenen unterscheidbar sind.

## Pull Requests als Anfragen
**Nein.** Externe PRs laufen nicht durch die Triage-Labels.

## Wayfinding operations

Used by `/wayfinder`. The **map** is a single issue with **child** issues as tickets.

- **Map**: a single issue labelled `wayfinder:map`, holding the Notes / Decisions-so-far / Fog body. `gh issue create --label wayfinder:map`.
- **Child ticket**: an issue linked to the map as a GitHub sub-issue (`gh api` on the sub-issues endpoint). Where sub-issues aren't enabled, add the child to a task list in the map body and put `Part of #<map>` at the top of the child body. Labels: `wayfinder:<type>` (`research`/`prototype`/`grilling`/`task`). Once claimed, the ticket is assigned to the driving dev.
- **Blocking**: GitHub's **native issue dependencies** — the canonical, UI-visible representation. Add an edge with `gh api --method POST repos/<owner>/<repo>/issues/<child>/dependencies/blocked_by -F issue_id=<blocker-db-id>`, where `<blocker-db-id>` is the blocker's numeric **database id** (`gh api repos/<owner>/<repo>/issues/<n> --jq .id`, _not_ the `#number` or `node_id`). GitHub reports `issue_dependencies_summary.blocked_by` (open blockers only — the live gate). Where dependencies aren't available, fall back to a `Blocked by: #<n>, #<n>` line at the top of the child body. A ticket is unblocked when every blocker is closed.
- **Frontier query**: list the map's open children (`gh issue list --state open`, scoped to the map's sub-issues / task list), drop any with an open blocker (`issue_dependencies_summary.blocked_by > 0`, or an open issue in the `Blocked by` line) or an assignee; first in map order wins.
- **Claim**: `gh issue edit <n> --add-assignee @me` — the session's first write.
- **Resolve**: `gh issue comment <n> --body "<answer>"`, then `gh issue close <n>`, then append a context pointer (gist + link) to the map's Decisions-so-far.
