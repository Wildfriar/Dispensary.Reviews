# CLAUDE.md — standing project instructions

This file holds durable instructions that apply to every Claude Code session on this repository. Read it at the start of every session.

## Repository

Dispensary.Reviews — a national cannabis dispensary directory for Mystic Ventures, LLC, deployed to Vercel from `wildfriar/dispensary.reviews`. Static Node.js SPA built by `scripts/build.js`.

## Standing rules

### Resume-after-cap (MANDATORY)

The user hits multiple 5-hour usage caps per day, and the resume behavior must fire on **EVERY cap hit** during an assigned task — not just the end-of-day one. The rule is not time-specific and does not depend on a particular reset hour.

When an assigned task is in progress and ANY usage cap hits:

1. **Read the cap-reset time** from the tool-error response (it includes a "resets HH:MM UTC" phrase or similar). Use whatever reset time the server reports for this specific cap, not a stored or assumed one.
2. **Immediately schedule a one-shot trigger** via `mcp__claude-code-remote__create_trigger` (preferred) or `mcp__claude-code-remote__send_later`, set to fire **1 minute after the reported cap reset**.
3. **Build the trigger prompt from the live task context** — it must include:
   - What the task is
   - What has been completed (list of commits/PRs merged so far, or in-progress edits)
   - Where the task resumes (next city, next section, next step)
   - The verification/discipline rules that apply
   - The same attribution lines in use this session
   - An instruction that if the fresh session also hits a cap mid-task, it must apply this same rule and schedule its own resume trigger — the pattern is recursive across cap cycles.
4. **When the trigger fires**, resume the work exactly where it stopped. If the cap hits again during the resumed work, repeat this cycle. Continue through as many cap cycles as needed until the task completes or the user intervenes.
5. **This applies multiple times per day.** Every cap cycle during the same assigned task gets its own resume trigger. There is no quota on how many times this rule fires — it fires once per cap hit, for as long as the task is in progress.
6. **Do not wait for user permission** to schedule the resume trigger — the user has pre-authorized this behavior as a standing rule.
7. **If the trigger service itself is refused** (e.g., the MCP tool is also rate-limited), leave a status note in the conversation describing where work stopped and what the next step is, so a later session or the next trigger that does land can pick up manually.
8. **If the user explicitly says "stop"** or marks the task completed/cancelled, cancel any pending resume trigger via `delete_trigger` and do not schedule new ones.

### Verification discipline (MANDATORY)

Any specific fact written to a published page — bill numbers, ordinance numbers, rule numbers, addresses, dates, tax percentages, license counts, buffer distances, regulatory URLs, program names, governor names, dispensary names and locations — **must be verified against a primary source via WebSearch before being written**.

- Primary sources: state cannabis regulator websites, city licensing office websites, major local newspaper coverage, Ballotpedia for ballot measures.
- If a specific cannot be verified: abstract the claim, drop it, or replace it with a qualitative description.
- **Never fabricate** a bill number, ordinance number, rule number, URL, address, or statistic.

### Trail guides vs. annual guidebooks

Dispensary.Reviews publishes two separate products per city:

- **Cannabis Trail** (`site/trail/<city>/`) — cultural travel companion. Heritage, museums, neighborhoods, itineraries, civic grain.
- **Annual Dispensary Guide** (`site/city/<city>/`) — consumer retail directory. Licensed retail, review standards, license verification, pricing, the dispensary visit.

**The two publications must not duplicate content.** Deep Dive / Culture / Local Flavor on the Trail side covers heritage and civic grain. The same-named sections on the Guide side cover retail landscape, licensing institutions, and the dispensary visit.

## Attribution lines

Git commits must end with:

```
Co-Authored-By: Claude Opus 4.7 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01SyZ2NwfAHxBRSVragrnLgG
```

Pull request descriptions must end with:

```
🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01SyZ2NwfAHxBRSVragrnLgG
```

## Deployment basics

- Working directory: `/home/user/Dispensary.Reviews`
- Build: `npm run build` → writes to `dist/`
- Local preview: `cd dist && python3 -m http.server 3361`
- Branch pattern: `claude/<short-topic>` (e.g., `claude/guide-build-A`)
- Push, open PR via `gh api -X POST repos/Wildfriar/Dispensary.Reviews/pulls`, merge squash after local validation

## 22-city canon

denver, portland, seattle, boston, san-francisco, los-angeles, new-york, new-orleans, chicago, las-vegas, detroit, phoenix, washington, baltimore, philadelphia, minneapolis, st-louis, miami, columbus, albuquerque, atlanta — 21 trails complete at 9.6+, 1 annual guide complete at 9.3 (Denver).
