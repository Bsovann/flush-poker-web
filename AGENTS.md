# Flush Poker Web contributor procedure

These instructions apply to developers and AI assistants working anywhere in this repository. Work from the project root.

## Before editing

1. Read the [README](README.md) and run `git status -sb`. Identify the target branch, existing edits and the requested outcome. Preserve unrelated work. Use a topic branch for contributions so the default branch stays releasable.
2. Read the relevant [architecture decisions](docs/architecture.md) and task or phase document. Treat the [migration plan](docs/migration-plan.md) as context. Implement only the requested scope.
3. Use Node 24 and `npm ci` for a fresh checkout. Keep one npm workspace and root lockfile so local and CI dependency versions agree.

## While making changes

- Keep the engine deterministic. For rule changes, check [house rules](docs/house-rules.md) and add a fixed-deck or fixture regression test. Check chip conservation and unchanged state after illegal actions.
- Keep secrets, decks and other players' hidden cards on the server. Validate public data through the protocol package. Test the recipient view whenever you change what a player can see.
- For UI changes, check a narrow phone layout, keyboard access and meaningful status text. Use original or verified assets. The [Android inventory](docs/android-review.md) records unresolved rights.
- Add tests for changed behavior and update the affected instructions. Keep the checks active. Report any failing or unavailable check with its cause so a reviewer can reproduce it.

## Commits and pull requests

Use this [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/) format for **every non-merge commit and the PR title**. The subject must fit on one line of at most 72 characters, with one space after the colon and no final period. Use an imperative summary that names the change. The lowercase scope is optional and may include digits and single hyphens.

```text
fix(poker): return uncalled chips before splitting the pot
feat(web): show the acting seat
feat(protocol)!: replace the action identifier
docs: explain the release process
```

Use `feat`, `fix`, `perf`, `revert`, `refactor`, `test`, `docs`, `style`, `build`, `ci` or `chore`. Mark a breaking change with `!` before the colon or a `BREAKING CHANGE:` footer. Explain the migration in the body. Use actual merge commits for merges. A subject starting with “Merge” gives an ordinary commit no exemption.

Follow the [fragment rules](docs/versioning.md#record-a-change) before committing. Let the release workflow update versions, tags and published history. Keep commits focused so a reviewer can trace each change to its tests and release note.

## Before requesting review

1. Inspect the diff for accidental files, secrets and unrelated edits. Run `npm run verify` and fix failures. For server or browser changes, follow the [local smoke check](README.md#verify-a-fresh-checkout) and stop your development processes.
2. With the changes committed and the base ref up to date, check the proposed title and the entire branch. Replace the example title and base with your own.

   ```sh
   PR_TITLE='fix(poker): return uncalled chips' npm run pr:check -- origin/master
   ```

   This checks committed content only. Review `git status -sb` for missing work. Reword invalid commits on your own branch before submitting. Coordinate with collaborators before rewriting shared history.

3. Complete the [PR template](.github/pull_request_template.md). A reviewer must assess intent, privacy, test coverage and release impact. Passing automation alone cannot establish those facts.

AI assistants should finish with a summary of the diff, checks actually run and outstanding risks. Leave committing, pushing, opening a PR, merging and releasing to the developer unless specifically authorized.
