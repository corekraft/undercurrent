# AGENTS.md

Rules for working in the undercurrent app. Read them before you change a file.

## Rules

- The app reaches the platform only through public contracts: the golden-path template, the `Service` record, `flags.yaml` and the delivery pull. It never imports platform code.
- One pull request changes one repository.
- Write a failing test first. Name each test after the guarantee it protects.
- Migrations are expand-contract only.
- Every event carries a sequence number. State is never held in memory across replicas.
- No secret in the repository. No plaintext secret on disk.
- Pin every dependency, tool and image to an exact version.
- Commit subjects follow Conventional Commits, in lowercase imperative form.
- When the app needs a platform capability that does not exist, stop and file a `Capability request:` issue in `corekraft/kore`. Do not work around it in app code.
