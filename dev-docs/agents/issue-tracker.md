# Issue tracker

Track issues and specs in GitHub Issues for `KitsuneX07/dsh-wuwa-assistant`. Use `gh` and target this repository explicitly with `--repo KitsuneX07/dsh-wuwa-assistant` for issue commands.

- Publish a ticket with `gh issue create` and pass multiline content via `--body-file`.
- Fetch a ticket with `gh issue view <number> --json number,title,body,labels,comments`. Use `gh issue list` to find tickets by state or label.
- Link child tickets with GitHub sub-issues and track blockers with native issue dependencies. When those features are unavailable, use `Part of #<parent>` and `Blocked by: #<number>` in the ticket body. A ticket is unblocked when all its blockers are closed.
- Use `gh issue edit` to update labels. Post any closing explanation with `gh issue comment` before running `gh issue close`.

**PRs as a request surface: no.**
