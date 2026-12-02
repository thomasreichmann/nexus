'use client';

import posthog, { DisplaySurveyType } from 'posthog-js';

import {
    DEFAULT_POSTHOG_HOST,
    POSTHOG_INGEST_PATH,
    resolveUiHost,
} from './hosts';
import { ANALYTICS_ENVIRONMENT_PROPERTY, FEEDBACK_SURVEY_NAME } from './events';
import type { PostHogEventName } from './events';

/**
 * Same double gate as instrumentation-client.ts: the key exists only in
 * Vercel's production/preview env tiers (see ASYMMETRY_ALLOWLIST in
 * scripts/check-vercel-env-parity.ts), and NEXT_PUBLIC_VERCEL_ENV — inlined on
 * every deployment because the project auto-exposes system env vars;
 * `process.env.VERCEL` isn't NEXT_PUBLIC_-prefixed so it can't gate here —
 * keeps a stray .env.local key from turning PostHog on in local dev, CI, and
 * the e2e production builds, which assert zero console errors.
 *
 * Raw process.env (not `@/lib/env`) is deliberate: the env proxy reads
 * process.env[key] dynamically, which the bundler can't inline into browser
 * code — only literal process.env.NEXT_PUBLIC_* expressions survive client
 * bundling. The clientSchema entries still validate these; they just can't be
 * the browser read site.
 */
const isEnabled = Boolean(
    process.env.NEXT_PUBLIC_VERCEL_ENV && process.env.NEXT_PUBLIC_POSTHOG_KEY
);

let isInitialized = false;

/** Whether analytics is live — gates UI that would otherwise be a dead control. */
export function isAnalyticsEnabled(): boolean {
    return isEnabled;
}

/** Idempotent: React strict mode double-invokes the mount effect. */
export function initAnalytics(): void {
    if (!isEnabled || isInitialized) return;
    isInitialized = true;

    const host = process.env.NEXT_PUBLIC_POSTHOG_HOST ?? DEFAULT_POSTHOG_HOST;

    posthog.init(process.env.NEXT_PUBLIC_POSTHOG_KEY!, {
        // First-party proxy; next.config.ts rewrites this to `host`.
        api_host: POSTHOG_INGEST_PATH,
        ui_host: resolveUiHost(host),
        // Opt into the current default set rather than the legacy ones. Most
        // relevant here: capture_pageview becomes 'history_change', which is
        // what makes client-side App Router navigations register as pageviews.
        defaults: '2026-06-25',
        autocapture: true,
        // Backstop to Sentry (#327): PostHog sees anything that reaches
        // window.onerror, and pins it to the replay it happened in.
        capture_exceptions: true,
        // All-session replay, not on-error sampling: at a 2-3 tester cohort
        // every session is worth watching, and the interesting ones are the
        // sessions where nothing threw and the tester just left.
        disable_session_recording: false,
        session_recording: {
            // Same call as the Sentry replay config: replays exist to debug
            // known alpha testers, so visibility beats redaction. The recorder
            // masks password inputs regardless of this flag.
            maskAllInputs: false,
            maskTextSelector: null,
        },
        // No person profile for anonymous traffic — replays and events still
        // record, they just don't mint a profile until identify().
        person_profiles: 'identified_only',
    });

    // Super property, so it rides every event from here on (including the
    // autocaptured ones) and every replay is filterable by the tier it came
    // from. Registered after init rather than via bootstrap so it also
    // overwrites a stale value persisted by an earlier visit to a different
    // tier in the same browser profile.
    posthog.register({
        [ANALYTICS_ENVIRONMENT_PROPERTY]:
            process.env.NEXT_PUBLIC_VERCEL_ENV ?? 'unknown',
    });
}

/** What PostHog shows in place of a raw user id (#589). */
export interface PersonTraits {
    email: string;
    name: string;
}

/**
 * Binds the session to the PostHog person and names it. Called on every
 * render that has a user, and cheap to repeat: when the distinct id is already
 * the one being identified the SDK sends the traits as a `$set` instead, and
 * skips even that when they match what it last sent on this page.
 *
 * That `$set` branch is what names a tester who was identified before the
 * traits existed — no sign-out needed, their next page load carries them.
 */
export function identifyUser(userId: string, traits: PersonTraits): void {
    if (!isEnabled || !isInitialized) return;
    posthog.identify(userId, { email: traits.email, name: traits.name });
}

/** Unbinds the person on sign-out so the next user isn't merged into the last. */
export function resetAnalytics(): void {
    if (!isEnabled || !isInitialized) return;
    posthog.reset();
}

export function captureEvent(
    event: PostHogEventName,
    properties?: Record<string, unknown>
): void {
    if (!isEnabled || !isInitialized) return;
    posthog.capture(event, properties);
}

/**
 * Opens the feedback survey configured in PostHog. Resolved by name at click
 * time rather than hardcoding a survey id, so the survey can be rewritten in
 * the PostHog UI without a deploy. By name and not by position: the lookup
 * below returns every live survey in the project, so `surveys[0]` would hand
 * this button to an unrelated campaign the day a second survey goes live.
 *
 * `getSurveys`, not `getActiveMatchingSurveys`: "active matching" means the
 * surveys the SDK would pop up on its own, and this one is the opposite of
 * that. It drops `api`-type surveys (the only type that never auto-displays),
 * and it honours the survey's internal "already seen" targeting flag — so a
 * button backed by it would resolve once per person and toast "unavailable"
 * forever after. `getSurveys` hits the same endpoint, which already returns
 * only live surveys; it just skips the per-person matching that a
 * user-initiated action shouldn't be subject to.
 *
 * `ignoreConditions`/`ignoreDelay` bypass the survey's own targeting for the
 * same reason: the user asked for it explicitly, so display rules meant for
 * unprompted popups shouldn't suppress it.
 */
export function showFeedbackSurvey(onUnavailable: () => void): void {
    if (!isEnabled || !isInitialized) {
        onUnavailable();
        return;
    }
    posthog.getSurveys((surveys) => {
        const survey = surveys.find(
            (candidate) => candidate.name === FEEDBACK_SURVEY_NAME
        );
        if (!survey) {
            onUnavailable();
            return;
        }
        posthog.displaySurvey(survey.id, {
            displayType: DisplaySurveyType.Popover,
            ignoreConditions: true,
            ignoreDelay: true,
        });
    });
}
