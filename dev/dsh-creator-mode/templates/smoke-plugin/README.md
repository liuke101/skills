# Creator mode smoke test

A disposable bundle that proves the pipeline end to end: install into a scratch profile, boot `dsh web`, and look for a small blue-dot badge fixed at the bottom-right corner. It renders on every page, so no model or conversation is needed.

Use it to validate `references/install-and-test.md` before authoring the real bundle. Remove it when the test is done.

```sh
dsh plugin --profile dsh-creator-test add "$PWD"
dsh --profile dsh-creator-test --no-open --port 3199
```

The bundle appears in **Plugins** as *Creator mode smoke test* and renders the badge. It has no Host behavior and no configuration.
