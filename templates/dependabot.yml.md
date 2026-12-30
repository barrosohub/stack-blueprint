---
title: "Template: Dependabot Configuration"
version: "4.10.0"
updated: "2026-12-30"
tier: 2
---

# Dependabot Template

Keep only the entries that the repository has: `npm` for a `package.json`, `cargo` and `rust-toolchain` for a
Rust project, `gomod` for a Go project, `uv` for a Python project, and `docker` for a `Dockerfile`. `github-actions` applies to every project.

`cooldown` waits 7 days before it proposes a new version, because a malicious one is often found and removed in its
first days. A security update never waits. Without `cooldown`,
[Dependabot waits 3 days](https://docs.github.com/en/code-security/reference/supply-chain-security/dependabot-options-reference#cooldown-).
Read on 2026-12-28.

```yaml
# .github/dependabot.yml
version: 2

updates:
  - package-ecosystem: npm
    directory: /
    schedule:
      interval: weekly
      day: monday
      time: "09:00"
      timezone: Etc/UTC
    cooldown:
      default-days: 7
    open-pull-requests-limit: 10
    groups:
      development-dependencies:
        dependency-type: development
        update-types: [minor, patch]
      production-dependencies:
        dependency-type: production
        update-types: [minor, patch]

  - package-ecosystem: github-actions
    directory: /
    schedule:
      interval: weekly
      day: monday
      time: "09:30"
      timezone: Etc/UTC
    cooldown:
      default-days: 7
    open-pull-requests-limit: 5

  # The next two entries are for a Rust project. In a repository with a web app too, use /apps/api.
  - package-ecosystem: cargo
    directory: /
    schedule:
      interval: weekly
      day: monday
      time: "10:00"
      timezone: Etc/UTC
    cooldown:
      default-days: 7
    open-pull-requests-limit: 10
    groups:
      crates:
        update-types: [minor, patch]

  - package-ecosystem: rust-toolchain
    directory: /
    schedule:
      interval: weekly
      day: monday
      time: "10:30"
      timezone: Etc/UTC
    cooldown:
      default-days: 7

  # For a Go project, instead of the two entries above. It also updates govulncheck.
  - package-ecosystem: gomod
    directory: /
    schedule:
      interval: weekly
      day: monday
      time: "10:00"
      timezone: Etc/UTC
    cooldown:
      default-days: 7
    open-pull-requests-limit: 10
    groups:
      modules:
        update-types: [minor, patch]

  # For a Python project, instead of the entries above.
  - package-ecosystem: uv
    directory: /
    schedule:
      interval: weekly
      day: monday
      time: "10:00"
      timezone: Etc/UTC
    # The same wait as `exclude-newer` in pyproject.toml. That setting also hides a fix for a
    # vulnerability in its first week. When pip-audit finds one, use `exclude-newer-package`.
    cooldown:
      default-days: 7
    open-pull-requests-limit: 10
    groups:
      packages:
        update-types: [minor, patch]

  - package-ecosystem: docker
    directory: /
    schedule:
      interval: weekly
      day: monday
      time: "11:00"
      timezone: Etc/UTC
    cooldown:
      default-days: 7
```

For a crate or a Python package below 1.0, a new minor may break the API, so read its changelog before you merge.

Dependabot pull requests pass the full Production Reliability gate. Review major
upgrades and security-sensitive runtime packages manually. Keep GitHub Actions
pinned to full verified commit SHAs; the comment may record the corresponding tag.
