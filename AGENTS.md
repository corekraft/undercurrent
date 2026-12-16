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
- The body of the first commit of a pull request holds one line `Safety-pattern: <name>`. It names the strongest pattern of the whole pull request. A later commit, a merge of main included, needs no such line, because the signing check reads only the first one in the squash message. The name is `no-behaviour-change` for tests, documents, and a source change that keeps each run-time value, which a unit test shows, `feature-flagged`, `dark-launched` or `expand-contract`. A change to `migrations/` names `expand-contract`. A change to a file that is neither a test nor a document, under the name `no-behaviour-change`, also holds one line `Identity-test: <path of the test file this change adds or changes>` in its commit body. That line names a test file, never `none`. `images / sign` refuses a release whose first Identity-test line is `none`.
- When the app needs a platform capability that does not exist, stop and file a `Capability request:` issue in `corekraft/kore`. Do not work around it in app code.

## Exceptions

- Sign-in sessions are an exception to "State is never held in memory across replicas". While the platform leaves `GOLDEN_PATH_BFF_SHARED_SESSION` off, the BFF keeps sessions in memory and the platform runs one signed-in BFF replica. A rollout or a restart can end a session, and the user signs in again. No other state has this exception. It ends when the platform turns the flag on in each environment that runs this app with sign-in on. The next BFF release then removes the in-memory path and this exception.
- The availability route is an exception to "The app reaches the platform only through public contracts" and to "Do not work around it in app code". While no public contract gives an app the availability of its own deployments, the BFF route `GET /api/cockpit/availability` reads the platform's Prometheus directly. It sends two fixed queries, for `kube_deployment_status_replicas_available` and `kube_deployment_spec_replicas`, limited to the deployments of this app. No request value reaches a query. The flag `undercurrent.cockpit-availability` gates the route, and it is on in nonprod only. No other platform internal has this exception. It ends when the platform ships the capability in https://github.com/corekraft/kore/issues/5951. The next BFF release then reads the contract and removes the direct read and this exception.
