# Versioning and releases

Flush Poker Web ships as one product. The root package, both apps and both shared packages use the same [Semantic Versioning 2.0.0](https://semver.org/spec/v2.0.0.html) number. The public contract covers documented engine exports, protocol messages and HTTP endpoints. The protocol's wire version and the hand's state counter are independent of the product version.

## Choose the impact

| Fragment key    | Use for                                                                                       | Example from `1.4.2` |
| --------------- | --------------------------------------------------------------------------------------------- | -------------------- |
| `bug_fixes`     | Restore documented behavior without breaking callers, such as correcting a split payout       | `1.4.3`              |
| `minor_changes` | Add compatible behavior, such as a new optional message field accepted by existing clients    | `1.5.0`              |
| `major_changes` | Require a migration, such as removing an engine export or changing an existing response shape | `2.0.0`              |

Each release includes **all pending fragments on the default branch**. The highest impact wins once. Three fixes and a feature together increment the minor version once and reset the patch to zero. For a patch release, make sure only fixes are pending before merging unrelated features.

`0.0.0` is the starting point before the first release. During development, compatible features advance `0.x` and fixes advance the patch. The first major entry advances to `1.0.0`, so review the public contract before that milestone. The workflow handles plain `MAJOR.MINOR.PATCH` releases. Tags use `vMAJOR.MINOR.PATCH`. Never move a released tag or rewrite past entries. Correct mistakes in a new release.

## Record a change

Copy [the template](../changelog/fragment/00000-template.yml) to a unique file such as `changelog/fragment/42-split-payout.yml`. Describe what changed for a player or caller. Remove unused categories. Quote text containing a colon or a YAML comment marker.

```yaml
bug_fixes:
  - (poker) Return the uncalled portion of an all-in bet before splitting the pot.
```

Include a new fragment for each user-visible change. Choose the category by its effect on players and callers. The fragment determines the version increment. The [commit subject and PR title](../AGENTS.md#commits-and-pull-requests) describe the work in plain language. A `BREAKING CHANGE:` or `BREAKING-CHANGE:` commit footer requires a `major_changes` entry.

Changes in app or package `src/`, app `public/` or app `index.html` also need a fragment. For a behavior-preserving refactor, use a PR title such as `Refactor: Extract the payout helper` and explain why behavior is unchanged. This exception applies only to non-breaking changes. Internal-only test, CI and documentation changes can omit a fragment.

Only direct `.yml` or `.yaml` files newly added in `changelog/fragment/` since the common ancestor count. Keep existing fragments intact. The template never counts. The release workflow owns the two generated histories and all product versions.

Run `npm run release:preview` from the root to validate all fragments and see the proposed version without changing files. CI runs this check on pushes and pull requests. It rejects unknown categories, empty fragments, unchanged placeholders, inconsistent versions and stale Markdown.

## Cut a release

1. Collect the intended changes and their fragments on a release candidate branch such as `rc/v1.0.0`. Review the preview in the verification logs.
2. Open a pull request from an `rc/*` branch in this repository into `master`. Get approval, then merge. **Actions → Release** checks for at least one reviewer whose latest vote by merge time was an approval. Comments preserve a vote. Dismissals and requests for changes supersede that reviewer’s approval. Closing without merging, merging a fork or merging a different branch skips automatic publication.
3. The [workflow](../.github/workflows/release.yml) collects pending `.yml` and `.yaml` files in filename order, ignoring `00000-template.yml`. It records the version and UTC date in [the YAML history](../changelog/changelog.yml), regenerates [Markdown](../changelog/changelog.md) newest first, updates all five manifests and the lockfile, then removes the included fragments.
4. After `npm run verify` passes, GitHub Actions pushes the release commit and annotated tag together. The repository must allow the workflow token to write the branch and tags. An empty batch, an existing tag or a rejected push stops the release. Check the branch and tags before retrying. The Release run then uploads the Ubuntu package as a workflow artifact. This artifact is also built for regular branch pushes. Installing it on a server is a separate step covered by the [Phase 4 runbook](../PHASE-4.md#install-the-ubuntu-package).

The automatic run checks out the merge commit. If `master` advances before publication, the atomic push fails. Review the latest changes and pending fragments before using **Actions → Release → Run workflow** on the default branch for a manual release. The manual path does not check PR reviews. Both paths need permission to push the release commit and tag under your repository rules.

For a local rehearsal, use a disposable checkout with committed fragments. Run `npm ci`, `npm run release`, then `npm run verify` and inspect `git diff`. The local release command edits files and consumes pending fragments. It leaves Git commits, tags and pushes to the workflow. Discard the rehearsal checkout so the workflow can process the original fragments.
