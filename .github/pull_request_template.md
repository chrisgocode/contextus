## Summary

<!-- What changed and why? -->

## Related issue

<!-- Use "Fixes #123" to close an issue, or write "N/A". -->

## Verification

<!-- Describe the commands and manual scenarios used to verify the change. -->

- [ ] Tests were added or updated, or existing coverage is sufficient
- [ ] `bun run test`
- [ ] `bun run test:e2e` for user-facing flows, or not applicable
- [ ] `bun run build`

## Evidence

### UI evidence

<!-- Required for visible UI changes. Add screenshots or recordings to every cell. Remove this subsection if not applicable. -->

|         | Before | After |
| ------- | ------ | ----- |
| Mobile  |        |       |
| Desktop |        |       |

### API evidence

<!-- Required for Convex query/mutation/action/HTTP endpoint changes. Show before/after request and response payloads. Remove this subsection if not applicable. -->

## Deployment considerations

- [ ] No Convex schema or data migration, or the migration is documented
- [ ] No environment variables changed, or deployment configuration and documentation are updated
- [ ] No breaking behavior, or the impact and rollout are documented

## Review checklist

- [ ] I reviewed my own diff
- [ ] The PR title follows Conventional Commits
- [ ] Documentation is updated when behavior changed
