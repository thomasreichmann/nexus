# Validation Plan: Photographer Beta Test

> **Status: running as the Photographer Alpha since 2026-12-03. Decision
> date: 2027-01-14.**
>
> Tester #1 was invited on 2026-12-03, which starts the six-week clock.
> The method below (hypothesis, cohort design, cadence, signals, kill
> criterion) is unchanged from the plan locked on 2026-04-19.
>
> The April–June 2026 dates are historical. The project went dormant
> through June — work and life, not a stalled test — and no tester was
> onboarded then, so the 2026-06-09 decision date is void rather than
> missed: no cohort existed, no signal was collected and no kill
> criterion was triggered.

**Locked:** 2026-04-19
**Tester #1 invited:** 2026-12-03 _(original target 2026-04-28 never happened)_
**Decision date:** 2027-01-14 _(original 2026-06-09 is void; see status note above)_

## Purpose

Test whether Nexus solves a real archival need for working photographers — not by asking them, but by observing whether their behavior changes. Avoid the failure mode of polite friend-feedback masquerading as validation.

## Hypothesis

Within 8 weeks of onboarding, photographers using Nexus will:

1. Integrate it into their **active** workflow — uploading recent shoots, not just legacy archive
2. Become emotionally invested enough to **volunteer feature wishes** ("I wish it had X")
3. **Refer other photographers without being asked**, generating inbound interest from people I didn't recruit

If all three happen, the product has earned trust and workflow integration. If none happen, the product is being politely tolerated, not used.

## Cohort

- **Tester 0 (mother):** Proof-of-concept user. Real ICP pain (15 years of shoots on closet drives, prior near-loss event). Trust her feedback on bugs, broken flows, and missing core features. Do **not** trust her feedback on prioritization, market signal, or willingness to pay — relationship bias makes those signals unreliable.
- **Validation cohort (target N=2):** Photographers recruited from her network, ideally friends-of-friends rather than direct friends. These are the data points the kill criterion measures against.

## Onboarding (per tester)

- 30-minute synchronous session (in person or screen-share)
- Watch them use it. Don't narrate. Note where they hesitate, what they skip, what they ask.
- This is the most information-dense data point you will ever get from each tester. Do not waste it on asynchronous setup-by-email.

## Weekly cadence

- One check-in per tester per week, for 8 weeks.
- Use a specific question, not "how's it going?":
    > "Did you shoot anything this week? Did it end up in Nexus? If not, where did it go?"
- Track every check-in in a per-tester log: date, observation, direct quotes when possible.

## Signals (measured against validation cohort, not tester 0)

| Signal               | Measurement                                                          |
| -------------------- | -------------------------------------------------------------------- |
| Workflow integration | At least one upload of files dated within last 30 days               |
| Emotional investment | Unprompted, substantive feature suggestion (not a surface complaint) |
| Unprompted referral  | At least one inbound contact saying "X told me about this"           |
| Active engagement    | More than one upload session per tester after week 1                 |

## Success bars

**Minimum (continue, with refinement):**

- 2 of 2 cohort testers upload at least one recent shoot
- 1 of 2 makes a substantive feature suggestion
- 1 unprompted referral leads to inbound contact

**Strong (clear go signal):**

- 2 of 2 upload recent shoots, multiple times
- Multiple feature wishes across testers
- 2+ unprompted referrals generating inbound interest

## Kill criterion

At **week 6**, if **0 of 2 cohort testers** have uploaded a recent shoot AND **0 unprompted referrals** have come through:

1. Pause all feature work immediately.
2. Spend exactly **2 weeks** on diagnostic interviews, using **pre-written questions** committed to before talking to any tester — no improvisation that lets you lead the witness.
3. After those 2 weeks, choose one of three:
    - **Continue** — only if interviews surface a specific finding that justifies it (e.g., "all cohort testers had unusually slow shooting weeks during the test" or "we identified a single UX blocker fixable in <1 week")
    - **Pivot the ICP** — try a different photographer segment or adjacent vertical
    - **Shut Nexus down**

There is no fourth option of "keep building features and check again later." If you find yourself wanting more time to interview, that's the answer.

## Decision date

**2027-01-14** (Thursday), committed 2026-12-03.

That is week 6 of the [kill criterion](#kill-criterion): six weeks after tester #1's invite on 2026-12-03. The clock starts at the invite rather than at his onboarding session, so a late signup shortens his window instead of moving the date.

Still to do: tell at least one external person (a tester, a friend, a mentor) what the date is. Social commitment removes the option to slip privately.

The original date was 2026-06-09, six weeks after a 2026-04-28 onboarding that never happened. It is kept here for the record, not as an outstanding commitment.

## What this test is NOT trying to validate

Surfaced and deferred during planning, so they don't sneak back in as scope creep:

- **Pricing optimization** — current $3/$12/$20 tiers are intentionally low to remove pricing as an objection; revisit after the test using observed retrieval data
- **Unit economics protection** (allowance/overage pricing) — worst-case AWS exposure at this scale is a rounding error; revisit at 50+ paying users
- **i18n / Portuguese localization** — testers are bilingual enough (confirmed with the cohort 2026-10-06, which deferred #272); revisit only if a tester explicitly asks
- **Folder / tag / label systems** beyond batch grouping — over-built without user pull

## Pre-test work

Required before onboarding tester #1:

- [x] Batch primitive (upload session = batch, restore by batch): #217, with a multi-file restore as one request since #406
- [x] ~~Stripe test products configured for trial subscriptions~~: superseded. Alpha testers get free full access through a sponsored invite (#239, #246, #247), so their journey has no checkout
- [x] Onboarding script (what you say in the first 30 minutes): `docs/planning/onboarding-script.md`
- [x] Diagnostic interview questions written and committed: `docs/planning/diagnostic-interview-questions.md`
- [ ] This validation plan reviewed and signed off
- [x] Commit the decision date (six weeks out) under [Decision date](#decision-date): 2027-01-14, committed 2026-12-03
- [ ] Tell at least one external person what the decision date is
