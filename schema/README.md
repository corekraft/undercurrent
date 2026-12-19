# Cockpit snapshot schema

`snapshot.schema.json` is the contract between a publisher and the cockpit of Undercurrent. A publisher sends one snapshot per service. The snapshot holds the ideas, the features by environment and the uptime of that service. It never holds a token, a key or a private path.

## Rules

- A text field holds at most 80 characters (`maxLength` in `$defs`).
- A document is at most 64 KiB (`x-maxFileBytes`).
- An unknown field is refused. The refusal names the field.
- A nullable field is listed with `null` in its type. Every other field is required, except two optional ones: the top-level `mandates` block, which a snapshot may omit, and a mandate's `release`, which a mandate may omit.
- Two parts are optional and are not in a required list: the top-level list `products` and the field `domain` of a service. A snapshot with neither part is valid.
- A product name holds no slash (pattern `^[^/]+$`), so the schema refuses a path in a name.
- A strip day holds `upMinutes` and `downMinutes`, each a whole number or `null`. A day with both `null` has no canary record: it is not measured, and it is never zero downtime.
- Each word field takes only the words the schema lists: `stage`, idea `state`, `cell`, uptime `state` and `reason`. A mandate's count, commit and `behind` fields take the word `unknown`, and its `oldestOpenPullHours` and `lastMergedAt` take `unknown` or `none`, for a value that is not known or not there.
- A snapshot carries `schemaVersion`, which is the integer 1, and `observedAt`, an ISO 8601 UTC time. It also carries the `plans` block and the `changes` block. A post that lacks one of the four is refused.
- Each plan step carries the fields `alias`, `title`, `state`, `blockedCause`, `replaces`, `subjectKey`, `lastChange`, `link` and `proofLink`. The last two are null or a GitHub issue or pull URL of at most 80 characters: `link` is the step's ticket or pull request, and `proofLink` is the item that proves it. Each change carries `subjectKey`, `kind`, `before`, `after` and `observedAt`, and nothing else.

## Files

- `snapshot.schema.json`: the layout of the snapshot.
- `check.mjs`: the checker. It reads the schema with hand-written code and no validator library. It reads only the keywords that the schema uses, and a schema with any other keyword fails the test.
- `check.test.mjs`: the test. Run it with `node --test schema/check.test.mjs`.
- `fixtures/`: one snapshot for each case. The test checks each file here. A file named `refused-` must be refused, and every other file must be accepted.

## Fixtures

| Fixture | Outcome | Why |
|---|---|---|
| `fixtures/all-well.json` | accepted | A snapshot of one service with every field of the layout, with nullable fields set to `null` where nothing applies. |
| `fixtures/refused-unknown-field.json` | refused | An idea carries `colour`. The publisher sends states, never colours, so the screen chooses the colour. |
| `fixtures/prod-down.json` | accepted | Prod is down now: its uptime state is `down` and its last record is fresh. |
| `fixtures/stale-source.json` | accepted | The idea source is stale: each idea `asOf` is 40 minutes before `generatedAt`, over twice the 15-minute promise. |
| `fixtures/missing-data.json` | accepted | Prod has no record at all: its uptime state is `unknown`, and `lastRecord`, `worstDay` and `deploys` are `null`. |
| `fixtures/not-measured.json` | accepted | Non-prod has no canary log file: its uptime state is `not-measured`, with no last record and an empty strip. |
| `fixtures/plan-undercurrent.json` | accepted | The plan of undercurrent: eleven steps, step 0 now, step 1 next and the rest later. |
| `fixtures/plan-delivery-probe.json` | accepted | The plan of delivery-probe: add the probe done, run the probe now, prove it on prod next. |
| `fixtures/products.json` | accepted | Two products and two services. The service undercurrent has the domain undercurrent, and delivery-probe has the domain null. The first product has lane null, and the second has a lane with a spend. |
| `fixtures/refused-product-path.json` | refused | A product name is /home/agent/undercurrent. It holds a slash, so the pattern ^[^/]+$ refuses it. |

`fixtures/plan-undercurrent.json` holds the plan of undercurrent with eleven steps, and `fixtures/plan-delivery-probe.json` holds the plan of delivery-probe with three steps.

The fixtures here cover the all-well snapshot, the refused unknown field, the four states above and the two plans. Later tickets add the other states.
