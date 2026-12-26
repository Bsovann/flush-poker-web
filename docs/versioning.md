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

Include a fragment with each user-visible change. Internal refactors, tests and documentation alone can skip it. Run `npm run release:preview` from the root to validate all fragments and see the proposed version without changing files. CI runs this check on pushes and pull requests. It rejects unknown categories, empty fragments, unchanged placeholders, inconsistent versions and stale Markdown.

## Cut a release

1. Merge the intended changes and their fragments into the default branch. Review the preview in the verification logs.
2. In GitHub, select **Actions → Release → Run workflow** and choose the default branch. Use the same workflow for a patch. No version input is needed.
3. The [workflow](../.github/workflows/release.yml) collects pending `.yml` and `.yaml` files in filename order, ignoring `00000-template.yml`. It records the version and UTC date in [the YAML history](../changelog/changelog.yml), regenerates [Markdown](../changelog/changelog.md) newest first, updates all five manifests and the lockfile, then removes the included fragments.
4. After `npm run verify` passes, GitHub Actions pushes the release commit and annotated tag together. The repository must allow the workflow token to write the branch and tags. An empty batch, an existing tag or a rejected push stops the release. Check the branch and tags before retrying. No packages are published and no server is deployed.

For a local rehearsal, use a disposable checkout with committed fragments. Run `npm ci`, `npm run release`, then `npm run verify` and inspect `git diff`. The local release command edits files and consumes pending fragments. It leaves Git commits, tags and pushes to the workflow. Discard the rehearsal checkout so the workflow can process the original fragments.
