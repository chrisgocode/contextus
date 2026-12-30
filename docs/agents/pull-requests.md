# Pull requests

## Review comments

Answer every thread, from people and bots alike, as part of addressing the review. You don't need to ask first. Say what you changed and in which commit, or why you didn't change anything:

```bash
gh api repos/{owner}/{repo}/pulls/<pr>/comments/<comment-id>/replies -f body="..."
```

Reply even when someone else will push the commit.
