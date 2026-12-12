/**
 * E2E coverage manifest — the definition of "100% coverage" for Playwright
 * E2E tests. Every page and user-facing use-case in the app is listed here.
 *
 * Tests declare what they cover via Playwright tags:
 *   - `@page:<route>`  — the test exercises this page
 *   - `@uc:<id>`       — the test covers this use-case
 *
 * `pnpm -F web e2e:coverage` cross-references these tags against this
 * manifest and writes `coverage/e2e-coverage.json`, which the /dev/coverage
 * dashboard renders.
 *
 * Items with `excluded` are intentionally out of E2E scope (with the reason
 * documented) and don't count against the 100% target — they're still shown
 * on the dashboard so the exclusion is a visible, deliberate decision.
 *
 * When you ship a new page or user-facing flow, add it here first; the
 * coverage report fails `--check` until a tagged test exists.
 */

export type PageAuth = 'public' | 'user' | 'admin';

export interface PageEntry {
    /** Route path, also used in tags as `@page:<route>` */
    route: string;
    title: string;
    auth: PageAuth;
}

export type Area =
    | 'auth'
    | 'dashboard'
    | 'files'
    | 'upload'
    | 'billing'
    | 'settings'
    | 'admin-invites'
    | 'admin-jobs'
    | 'admin-batches'
    | 'admin-dev-tools'
    | 'errors'
    | 'navigation'
    | 'share'
    | 'dev-pages';

export interface UseCaseEntry {
    /** Kebab-case id, also used in tags as `@uc:<id>` */
    id: string;
    title: string;
    area: Area;
    routes: string[];
    /** Reason this use-case is intentionally out of E2E scope */
    excluded?: string;
    /**
     * Reason this use-case is only verified by the manual `validate` tier
     * (never run in CI / `pnpm check`). The coverage check fails if a
     * use-case is validate-only without this acknowledgment, so "covered"
     * can't silently mean "covered by a test that never runs".
     */
    manual?: string;
}

export const PAGES: PageEntry[] = [
    { route: '/', title: 'Landing', auth: 'public' },
    { route: '/sign-in', title: 'Sign in', auth: 'public' },
    { route: '/sign-up', title: 'Sign up', auth: 'public' },
    { route: '/forgot-password', title: 'Forgot password', auth: 'public' },
    { route: '/reset-password', title: 'Reset password', auth: 'public' },
    { route: '/invite/[token]', title: 'Invite redemption', auth: 'public' },
    { route: '/share', title: 'Share files', auth: 'public' },
    { route: '/s/[id]', title: 'Shared files', auth: 'public' },
    { route: '/dashboard', title: 'Dashboard overview', auth: 'user' },
    { route: '/dashboard/files', title: 'Files', auth: 'user' },
    { route: '/dashboard/upload', title: 'Upload', auth: 'user' },
    { route: '/dashboard/settings', title: 'Settings', auth: 'user' },
    {
        route: '/dashboard/admin/invites',
        title: 'Admin · Invites',
        auth: 'admin',
    },
    { route: '/dashboard/admin/jobs', title: 'Admin · Jobs', auth: 'admin' },
    {
        route: '/dashboard/admin/batches',
        title: 'Admin · Partial batches',
        auth: 'admin',
    },
    {
        route: '/dashboard/admin/dev-tools',
        title: 'Admin · Dev tools',
        auth: 'admin',
    },
    { route: '/design', title: 'Design system', auth: 'public' },
    { route: '/dev/coverage', title: 'Dev · Coverage', auth: 'public' },
    { route: '/dev/studio', title: 'Dev · tRPC Studio', auth: 'public' },
    { route: '/dev/report', title: 'Dev · Coverage report', auth: 'public' },
];

export const USE_CASES: UseCaseEntry[] = [
    /* ---------------------------------------------------------------- */
    /* Auth                                                              */
    /* ---------------------------------------------------------------- */
    {
        id: 'sign-up-email',
        title: 'Sign up with email/password and land on dashboard',
        area: 'auth',
        routes: ['/sign-up'],
    },
    {
        id: 'trial-on-signup',
        title: 'Trial subscription is provisioned at signup',
        area: 'auth',
        routes: ['/sign-up', '/dashboard/settings'],
    },
    {
        id: 'sign-in-email',
        title: 'Sign in with valid credentials',
        area: 'auth',
        routes: ['/sign-in'],
    },
    {
        id: 'sign-in-invalid-credentials',
        title: 'Sign in with wrong password shows an error',
        area: 'auth',
        routes: ['/sign-in'],
    },
    {
        id: 'sign-out',
        title: 'Sign out from the user menu',
        area: 'auth',
        routes: ['/dashboard'],
    },
    {
        id: 'password-reset-request',
        title: 'Requesting a reset returns the same confirmation whether or not the account exists',
        area: 'auth',
        routes: ['/forgot-password'],
    },
    {
        id: 'password-reset-complete',
        title: 'A valid reset token sets a new password and the old sessions die',
        area: 'auth',
        routes: ['/reset-password'],
    },
    {
        id: 'password-reset-invalid-token',
        title: 'An invalid or missing reset token shows a clear error, not a crash',
        area: 'auth',
        routes: ['/reset-password'],
    },
    {
        id: 'password-reset-email-delivery',
        title: 'The reset email arrives via Resend with a working link',
        area: 'auth',
        routes: ['/forgot-password'],
        excluded:
            'Delivery is Resend-side; e2e runs against a placeholder API key, and no mail-capture harness exists. The token half is covered by password-reset-complete.',
    },
    {
        id: 'auth-guard-admin',
        title: 'Unauthenticated and non-admin visitors to admin pages are redirected',
        area: 'auth',
        routes: ['/dashboard/admin/jobs'],
    },
    {
        id: 'auth-guard-dashboard',
        title: 'Signed-out visitors to dashboard routes are redirected to sign-in with the original path preserved',
        area: 'auth',
        routes: ['/dashboard/files', '/sign-in'],
    },
    {
        id: 'auth-guard-deep-link-round-trip',
        title: 'Signing in from a preserved deep-link lands back on the original URL',
        area: 'auth',
        routes: ['/sign-in', '/dashboard/files'],
    },
    {
        id: 'auth-guard-signed-in-redirect',
        title: 'Signed-in visitors to /sign-in or /sign-up are forwarded to the dashboard',
        area: 'auth',
        routes: ['/sign-in', '/sign-up'],
    },
    {
        id: 'sign-in-google',
        title: 'Sign in / sign up with Google OAuth',
        area: 'auth',
        routes: ['/sign-in', '/sign-up'],
        excluded: 'Google OAuth provider is not configured in any environment',
    },
    {
        id: 'invite-redeem-sponsored',
        title: 'Redeeming a valid invite at signup provisions sponsored access',
        area: 'auth',
        routes: ['/invite/[token]', '/dashboard/settings'],
    },
    {
        id: 'invite-invalid-state',
        title: 'Invalid, expired, or used invite links show a friendly message',
        area: 'auth',
        routes: ['/invite/[token]'],
    },
    {
        id: 'invite-email-locked',
        title: 'Email-bound invite pre-fills the signup email read-only',
        area: 'auth',
        routes: ['/invite/[token]'],
    },
    {
        id: 'sponsored-no-trial-ui',
        title: 'Sponsored users see no trial badge or countdown',
        area: 'auth',
        routes: ['/dashboard/settings'],
    },

    /* ---------------------------------------------------------------- */
    /* Dashboard overview                                                */
    /* ---------------------------------------------------------------- */
    {
        id: 'dashboard-first-run',
        title: 'An account with nothing in it gets one prompt to upload, not empty cards (#606)',
        area: 'dashboard',
        routes: ['/dashboard'],
    },
    {
        id: 'dashboard-widgets-render',
        title: 'Overview cards render (storage by type, recent batches, retrievals) and a batch row opens its batch',
        area: 'dashboard',
        routes: ['/dashboard'],
    },
    {
        id: 'dashboard-storage-usage-widget',
        title: 'Storage card reflects uploaded bytes',
        area: 'dashboard',
        routes: ['/dashboard'],
        manual: 'Needs a real upload to move the usage number; exercised by the validate tier',
    },
    {
        id: 'dashboard-recent-batches-status',
        title: 'Recent batches shows the derived status on desktop and mobile (#358, #413)',
        area: 'dashboard',
        routes: ['/dashboard'],
    },
    {
        id: 'dashboard-retrievals-count',
        title: 'Retrievals card counts in-progress restores apart from ready-to-download ones (#413)',
        area: 'dashboard',
        routes: ['/dashboard'],
    },
    {
        id: 'dashboard-ready-downloads',
        title: 'Completed restores surface as ready downloads linking to their parts',
        area: 'dashboard',
        routes: ['/dashboard'],
    },
    {
        id: 'dashboard-load-error',
        title: 'A failed dashboard query shows an error on every card, not a loading or an empty state (#379)',
        area: 'dashboard',
        routes: ['/dashboard'],
    },
    {
        id: 'dashboard-load-error-retry',
        title: 'Try again reloads the failed dashboard queries without a page reload (#379)',
        area: 'dashboard',
        routes: ['/dashboard'],
    },
    {
        id: 'mobile-no-horizontal-overflow',
        title: 'Dashboard and files pages fit a mobile viewport with adversarial filenames (#311)',
        area: 'dashboard',
        routes: ['/dashboard', '/dashboard/files'],
    },

    /* ---------------------------------------------------------------- */
    /* Files                                                             */
    /* ---------------------------------------------------------------- */
    {
        id: 'files-empty-state',
        title: 'Empty vault state with upload CTA',
        area: 'files',
        routes: ['/dashboard/files'],
    },
    {
        id: 'files-grouped-render',
        title: 'The library shows each upload batch as a card (+ Ungrouped) that opens into its files',
        area: 'files',
        routes: ['/dashboard/files'],
    },
    {
        id: 'files-library-paging',
        title: 'The library loads batch cards a page at a time, newest first',
        area: 'files',
        routes: ['/dashboard/files'],
    },
    {
        id: 'files-batch-paging',
        title: 'An open batch loads its files 100 at a time, in natural filename order',
        area: 'files',
        routes: ['/dashboard/files'],
    },
    {
        id: 'files-stats-bar',
        title: 'Library stats bar shows archived/retrieving/ready-to-download counts',
        area: 'files',
        routes: ['/dashboard/files'],
    },
    {
        id: 'files-search',
        title: 'Search runs on the server across file and batch names: a batch-name match shows whole, a file match shows its matches',
        area: 'files',
        routes: ['/dashboard/files'],
    },
    {
        id: 'files-search-subfolder',
        title: 'Search matches a subfolder, opening its batch on only that folder’s files',
        area: 'files',
        routes: ['/dashboard/files'],
    },
    {
        id: 'files-view-toggle',
        title: 'Toggle between list and grid view; the choice survives a reload',
        area: 'files',
        routes: ['/dashboard/files'],
    },
    {
        id: 'files-subfolder-grouping',
        title: 'A batch with subfolders groups its files under folder rows; a single-folder batch stays flat',
        area: 'files',
        routes: ['/dashboard/files'],
    },
    {
        id: 'files-batch-expand-collapse',
        title: 'Expand/collapse a folder row inside a batch',
        area: 'files',
        routes: ['/dashboard/files'],
    },
    {
        id: 'files-select-all',
        title: 'A batch’s select-all selects the whole batch, loaded or not, and acts on it by batch id',
        area: 'files',
        routes: ['/dashboard/files'],
    },
    {
        id: 'files-multi-select',
        title: 'Multi-select files (incl. shift-click range) shows selection bar',
        area: 'files',
        routes: ['/dashboard/files'],
    },
    {
        id: 'files-bulk-delete',
        title: 'Bulk delete selected files via confirm dialog',
        area: 'files',
        routes: ['/dashboard/files'],
    },
    {
        id: 'files-bulk-delete-at-scale',
        title: 'Bulk delete a selection larger than the old 100-file cap, paged in',
        area: 'files',
        routes: ['/dashboard/files'],
    },
    {
        id: 'files-batch-delete',
        title: 'Delete a whole batch from its menu, confirming with its file count',
        area: 'files',
        routes: ['/dashboard/files'],
    },
    {
        id: 'files-batch-rename',
        title: 'Rename a batch from its menu; the new name shows everywhere and sticks',
        area: 'files',
        routes: ['/dashboard/files'],
    },
    {
        id: 'files-move-files',
        title: 'Move picked files, or one from its menu, into another batch; an emptied batch leaves the library',
        area: 'files',
        routes: ['/dashboard/files'],
    },
    {
        id: 'files-batch-merge',
        title: 'Merge a batch, Ungrouped included, into another from its menu or a whole-batch selection',
        area: 'files',
        routes: ['/dashboard/files'],
    },
    {
        id: 'files-bulk-retrieve',
        title: 'Bulk retrieve archived files from selection bar',
        area: 'files',
        routes: ['/dashboard/files'],
    },
    {
        id: 'files-delete-single',
        title: 'Delete a single file from its actions menu, confirming it by name',
        area: 'files',
        routes: ['/dashboard/files'],
    },
    {
        id: 'files-delete-single-mid-selection',
        title: 'A file deleted on its own (menu or viewer) leaves the selection; the bulk delete after it removes the rest',
        area: 'files',
        routes: ['/dashboard/files'],
    },
    {
        id: 'files-request-retrieval-single',
        title: 'Request retrieval of an archived file',
        area: 'files',
        routes: ['/dashboard/files'],
    },
    {
        id: 'files-standard-tier-archived',
        title: 'Standard-tier files without a retrieval render archived with Retrieve, no Download',
        area: 'files',
        routes: ['/dashboard/files'],
    },
    {
        id: 'files-ready-download-window',
        title: 'Ready retrieval renders available with a download window (uniform across tiers)',
        area: 'files',
        routes: ['/dashboard/files'],
    },
    {
        id: 'files-download-single',
        title: 'Download a ready file from its actions menu',
        area: 'files',
        routes: ['/dashboard/files'],
    },
    {
        id: 'files-retrieve-dialog-estimate',
        title: 'Retrieve dialog shows a tier-derived time estimate',
        area: 'files',
        routes: ['/dashboard/files'],
    },
    {
        id: 'files-batch-restore',
        title: 'Restore an entire batch from its header button',
        area: 'files',
        routes: ['/dashboard/files'],
    },
    {
        id: 'files-deep-link-focus',
        title: 'Deep-link ?file={id} opens the target’s batch at its page, on the file (retrieval-ready email landing)',
        area: 'files',
        routes: ['/dashboard/files'],
    },
    {
        id: 'retrieval-request-downloads',
        title: 'Deep-link ?request={id} lists the zip parts of a completed restore with download links',
        area: 'files',
        routes: ['/dashboard/files'],
    },
    {
        id: 'retrieval-artifact-expiry-window',
        title: "A ready request shows the artifact's 7-day window, not the thawed originals' 2-day one",
        area: 'files',
        routes: ['/dashboard/files'],
    },
    {
        id: 'retrieval-request-not-deliverable',
        title: 'Deep-link ?request={id} explains a still-building or expired restore instead of erroring',
        area: 'files',
        routes: ['/dashboard/files'],
    },
    {
        id: 'files-thumbnails',
        title: 'Ready thumbnails render on batch covers and in list + grid (icon fallback otherwise); the viewer shows a video’s duration',
        area: 'files',
        routes: ['/dashboard/files'],
    },

    /* ---------------------------------------------------------------- */
    /* Upload                                                            */
    /* ---------------------------------------------------------------- */
    {
        id: 'upload-add-files-queue',
        title: 'Add files to the upload queue (names/sizes shown)',
        area: 'upload',
        routes: ['/dashboard/upload'],
    },
    {
        id: 'upload-add-folder-queue',
        title: 'Select a whole folder — nested files join the queue, hidden entries are skipped',
        area: 'upload',
        routes: ['/dashboard/upload'],
    },
    {
        id: 'upload-duplicate-skip',
        title: 'Re-dropping an already-uploaded folder marks its files as already in the vault and queues nothing until overridden',
        area: 'upload',
        routes: ['/dashboard/upload'],
    },
    {
        id: 'upload-folder-names-batch',
        title: 'A whole-folder upload names its batch after the folder',
        area: 'upload',
        routes: ['/dashboard/upload', '/dashboard/files'],
    },
    {
        id: 'upload-folder-subpaths',
        title: 'A whole-folder upload keeps each file’s subfolder within its batch',
        area: 'upload',
        routes: ['/dashboard/upload'],
    },
    {
        id: 'upload-mixed-wave-fallback-name',
        title: 'A wave mixing a folder with a loose file keeps the fallback batch name',
        area: 'upload',
        routes: ['/dashboard/upload'],
    },
    {
        id: 'upload-batch-name-editable',
        title: 'The batch summary shows the folder’s name before Upload, and the name typed there is the batch’s',
        area: 'upload',
        routes: ['/dashboard/upload'],
    },
    {
        id: 'upload-into-existing-batch',
        title: 'Upload into a batch you already have; it expects the files added',
        area: 'upload',
        routes: ['/dashboard/upload'],
    },
    {
        id: 'upload-batch-per-subfolder',
        title: 'A dropped folder of shoots uploads as one batch per subfolder, its loose files in one named after it',
        area: 'upload',
        routes: ['/dashboard/upload'],
    },
    {
        id: 'upload-clear-queue',
        title: 'Clear the pending upload queue',
        area: 'upload',
        routes: ['/dashboard/upload'],
    },
    {
        id: 'upload-large-selection-contained',
        title: 'A 50-file selection stays contained: bounded page scroll, virtualized rows',
        area: 'upload',
        routes: ['/dashboard/upload'],
    },
    {
        id: 'upload-wave-progress',
        title: 'Aggregate wave progress (byte-weighted bar + counts) shown while a wave runs',
        area: 'upload',
        routes: ['/dashboard/upload'],
    },
    {
        id: 'upload-clear-keeps-resumable',
        title: 'Clear all empties the queue without destroying resumable uploads',
        area: 'upload',
        routes: ['/dashboard/upload'],
    },
    {
        id: 'upload-cancel-guard',
        title: 'Cancelling an in-flight/resumable upload asks for confirmation',
        area: 'upload',
        routes: ['/dashboard/upload'],
    },
    {
        id: 'files-partial-batch',
        title: 'A batch that came up short says how many files never finished uploading, on its card and when opened',
        area: 'files',
        routes: ['/dashboard/files'],
    },
    {
        id: 'upload-wave-estimate',
        title: 'A long wave shows its transfer rate and time left, once there is enough signal',
        area: 'upload',
        routes: ['/dashboard/upload'],
    },
    {
        id: 'upload-survives-navigation',
        title: 'A wave keeps uploading across in-app navigation, lands its batch whole, and only tab close asks first',
        area: 'upload',
        routes: ['/dashboard/upload', '/dashboard/files'],
    },
    {
        id: 'upload-sign-out-clears',
        title: 'Signing out mid-wave ends the wave and releases its uploading rows first',
        area: 'upload',
        routes: ['/dashboard/upload'],
    },
    {
        id: 'upload-wave-pill',
        title: 'A running wave shows as a pill on other dashboard pages, linking back to its queue',
        area: 'upload',
        routes: ['/dashboard/files'],
    },
    {
        id: 'upload-preflight-quota',
        title: 'Selection exceeding available storage warns before upload and blocks past the soft cap',
        area: 'upload',
        routes: ['/dashboard/upload'],
    },
    {
        id: 'upload-single-file-flow',
        title: 'Upload a file end-to-end (S3 + DB + batch + usage)',
        area: 'upload',
        routes: ['/dashboard/upload'],
        manual: 'Writes real S3 objects + DB rows in the dev environment; exercised by the validate tier',
    },
    {
        id: 'upload-multi-file-single-batch',
        title: 'Multi-file upload in one click creates a single batch',
        area: 'upload',
        routes: ['/dashboard/upload'],
        manual: 'Writes real S3 objects + DB rows in the dev environment; exercised by the validate tier',
    },
    {
        id: 'upload-batch-grouping',
        title: 'Upload creates a batch visible on the files page',
        area: 'upload',
        routes: ['/dashboard/upload', '/dashboard/files'],
        manual: 'Depends on a real end-to-end upload; exercised by the validate tier',
    },
    {
        id: 'upload-quota-exceeded',
        title: 'Upload over quota soft cap surfaces an error',
        area: 'upload',
        routes: ['/dashboard/upload'],
        manual: 'Parks the dev user at 105% quota (destructive); exercised by the validate tier',
    },
    {
        id: 'upload-failure-retry',
        title: 'Failed upload shows error state and can be retried',
        area: 'upload',
        routes: ['/dashboard/upload'],
    },
    {
        id: 'upload-concurrent-wave',
        title: 'Multi-file upload runs several files at once, bounded by the pool size',
        area: 'upload',
        routes: ['/dashboard/upload'],
    },
    {
        id: 'upload-failure-isolation',
        title: 'One file failing mid-wave leaves its siblings uploading',
        area: 'upload',
        routes: ['/dashboard/upload'],
    },
    {
        id: 'upload-add-mid-wave',
        title: 'Files added while a wave runs can join it without waiting',
        area: 'upload',
        routes: ['/dashboard/upload'],
    },
    {
        id: 'upload-multipart-budget',
        title: 'Concurrent multipart files stay inside the shared S3 connection budget',
        area: 'upload',
        routes: ['/dashboard/upload'],
    },
    {
        id: 'upload-offline-resume-wave',
        title: 'Going offline mid-wave pauses the queue; reconnect drains it pool-bound',
        area: 'upload',
        routes: ['/dashboard/upload'],
    },
    {
        id: 'upload-quota-halt',
        title: 'First quota rejection halts the wave with one message',
        area: 'upload',
        routes: ['/dashboard/upload'],
    },
    {
        id: 'upload-cancel-cleanup',
        title: 'Cancelling an in-flight upload strands no uploading row',
        area: 'upload',
        routes: ['/dashboard/upload'],
    },
    {
        id: 'upload-cancel-wave',
        title: 'Cancelling an upload partway deletes what it had uploaded, or keeps it when asked',
        area: 'upload',
        routes: ['/dashboard/upload'],
    },
    {
        id: 'upload-multipart',
        title: 'Multipart upload for files >100MB',
        area: 'upload',
        excluded:
            'Requires uploading >100MB through the browser; multipart init/complete/abort are covered by unit tests',
        routes: ['/dashboard/upload'],
    },
    {
        id: 'upload-resume-detect',
        title: 'Interrupted upload is detected on load and shown as resumable',
        area: 'upload',
        routes: ['/dashboard/upload'],
    },
    {
        id: 'upload-resume-flow',
        title: 'Re-adding an interrupted file resumes from the last completed part',
        area: 'upload',
        excluded:
            'Full resume needs a real >100MB multipart upload + S3 ListParts reconciliation; resume primitives and store/part logic are covered by unit tests, detection by upload-resume-detect',
        routes: ['/dashboard/upload'],
    },
    {
        id: 'upload-resume-one-click',
        title: 'Interrupted upload with a persisted handle is shown as one-click resumable',
        area: 'upload',
        routes: ['/dashboard/upload'],
    },

    /* ---------------------------------------------------------------- */
    /* Billing & subscription                                            */
    /* ---------------------------------------------------------------- */
    {
        id: 'subscription-current-plan-badge',
        title: 'Current plan card shows the Current badge',
        area: 'billing',
        routes: ['/dashboard/settings'],
    },
    {
        id: 'billing-interval-toggle',
        title: 'Monthly/Annual toggle updates plan prices',
        area: 'billing',
        routes: ['/dashboard/settings'],
    },
    {
        id: 'subscription-upgrade-trial-checkout',
        title: 'Trial user upgrading routes to Stripe Checkout',
        area: 'billing',
        routes: ['/dashboard/settings'],
    },
    {
        id: 'subscription-upgrade-paid-portal',
        title: 'Paid user upgrading routes to the portal, not Checkout',
        area: 'billing',
        routes: ['/dashboard/settings'],
    },
    {
        id: 'manage-billing-portal',
        title: 'Manage billing button enabled only with an active Stripe sub',
        area: 'billing',
        routes: ['/dashboard/settings'],
    },
    {
        id: 'subscription-sponsored-panel',
        title: 'Sponsored user sees the sponsored panel with no billing controls',
        area: 'billing',
        routes: ['/dashboard/settings'],
    },
    {
        id: 'stripe-checkout-completion',
        title: 'Complete a payment on Stripe Checkout',
        area: 'billing',
        routes: ['/dashboard/settings'],
        excluded:
            'Stripe-hosted external page; cannot be driven deterministically from Playwright',
    },
    {
        id: 'stripe-webhooks',
        title: 'Stripe webhook updates local subscription state',
        area: 'billing',
        routes: [],
        excluded:
            'Server-to-server flow with signed payloads; covered by integration tests, not browser-drivable',
    },

    /* ---------------------------------------------------------------- */
    /* Settings                                                          */
    /* ---------------------------------------------------------------- */
    {
        id: 'settings-sections-render',
        title: 'Settings page renders profile, subscription, password, danger zone',
        area: 'settings',
        routes: ['/dashboard/settings'],
    },
    {
        id: 'settings-profile-update',
        title: 'Update profile name/email',
        area: 'settings',
        routes: ['/dashboard/settings'],
        excluded:
            'Placeholder UI — no backend wired up yet (button is a no-op)',
    },
    {
        id: 'settings-password-change',
        title: 'Change password',
        area: 'settings',
        routes: ['/dashboard/settings'],
        excluded:
            'Placeholder UI — no backend wired up yet (button is a no-op)',
    },
    {
        id: 'settings-account-deletion',
        title: 'Delete account',
        area: 'settings',
        routes: ['/dashboard/settings'],
        excluded:
            'Placeholder UI — no backend wired up yet (button is a no-op)',
    },

    /* ---------------------------------------------------------------- */
    /* Admin · Invites                                                   */
    /* ---------------------------------------------------------------- */
    {
        id: 'admin-invites-create',
        title: 'Create an invite (email-bound or link-only) and get the invite URL',
        area: 'admin-invites',
        routes: ['/dashboard/admin/invites'],
    },
    {
        id: 'admin-invites-table',
        title: 'Invites table renders seeded invites with recipient, status, and details',
        area: 'admin-invites',
        routes: ['/dashboard/admin/invites'],
    },
    {
        id: 'admin-invites-filter',
        title: 'Status filters update the invites table',
        area: 'admin-invites',
        routes: ['/dashboard/admin/invites'],
    },
    {
        id: 'admin-invites-revoke',
        title: 'Revoke a pending invite from the table',
        area: 'admin-invites',
        routes: ['/dashboard/admin/invites'],
    },

    /* ---------------------------------------------------------------- */
    /* Admin · Partial batches                                           */
    /* ---------------------------------------------------------------- */
    {
        id: 'admin-partial-batches',
        title: 'Every user’s batches that came up short are listed with what they expected and what’s missing',
        area: 'admin-batches',
        routes: ['/dashboard/admin/batches'],
    },

    /* ---------------------------------------------------------------- */
    /* Admin · Jobs                                                      */
    /* ---------------------------------------------------------------- */
    {
        id: 'admin-jobs-status-cards',
        title: 'Job status cards show correct counts',
        area: 'admin-jobs',
        routes: ['/dashboard/admin/jobs'],
    },
    {
        id: 'admin-jobs-table',
        title: 'Jobs table renders columns with correct data',
        area: 'admin-jobs',
        routes: ['/dashboard/admin/jobs'],
    },
    {
        id: 'admin-jobs-filter',
        title: 'Status filters update the table (incl. empty state)',
        area: 'admin-jobs',
        routes: ['/dashboard/admin/jobs'],
    },
    {
        id: 'admin-jobs-pagination',
        title: 'Next/prev pagination navigates pages',
        area: 'admin-jobs',
        routes: ['/dashboard/admin/jobs'],
    },
    {
        id: 'admin-jobs-retry',
        title: 'Retry button requeues a failed job',
        area: 'admin-jobs',
        routes: ['/dashboard/admin/jobs'],
    },
    {
        id: 'admin-jobs-refresh',
        title: 'Refresh button refetches jobs and counts',
        area: 'admin-jobs',
        routes: ['/dashboard/admin/jobs'],
    },

    /* ---------------------------------------------------------------- */
    /* Admin · Dev tools                                                 */
    /* ---------------------------------------------------------------- */
    {
        id: 'devtools-summary-cards',
        title: 'Seed summary stat cards render',
        area: 'admin-dev-tools',
        routes: ['/dashboard/admin/dev-tools'],
    },
    {
        id: 'devtools-run-scenario',
        title: 'Run a seed scenario and see the result',
        area: 'admin-dev-tools',
        routes: ['/dashboard/admin/dev-tools'],
    },
    {
        id: 'devtools-seed-and-cleanup',
        title: 'Seed files for a user and clean them up',
        area: 'admin-dev-tools',
        routes: ['/dashboard/admin/dev-tools'],
    },
    {
        id: 'devtools-cleanup-all',
        title: 'Cleanup-all wipes every file / all seed data',
        area: 'admin-dev-tools',
        routes: ['/dashboard/admin/dev-tools'],
        excluded:
            'Destructive across the whole shared dev environment; not safe to automate',
    },

    /* ---------------------------------------------------------------- */
    /* Errors & feedback                                                 */
    /* ---------------------------------------------------------------- */
    {
        id: 'trpc-error-toast',
        title: 'tRPC error surfaces a toast notification',
        area: 'errors',
        routes: ['/dashboard'],
    },
    {
        id: 'route-error-boundary',
        title: 'error.tsx boundary renders for route errors',
        area: 'errors',
        routes: ['/dashboard'],
        excluded:
            'No deterministic way to throw during render without a dedicated test route; the build validates error.tsx compiles and exports a component',
    },
    {
        id: 'global-error-boundary',
        title: 'global-error.tsx boundary compiles and renders',
        area: 'errors',
        routes: ['/'],
        excluded:
            'Only triggers when the root layout itself throws, which cannot be simulated without breaking the whole app; the build validates it compiles',
    },
    {
        id: 'trial-expired-banner',
        title: 'Trial-expired banner shows for unpaid subscription',
        area: 'errors',
        routes: ['/dashboard'],
    },

    /* ---------------------------------------------------------------- */
    /* Navigation                                                        */
    /* ---------------------------------------------------------------- */
    {
        id: 'sidebar-navigation',
        title: 'Sidebar links navigate between dashboard pages',
        area: 'navigation',
        routes: ['/dashboard'],
    },
    {
        id: 'sidebar-admin-visibility',
        title: 'Admin nav items hidden from regular users',
        area: 'navigation',
        routes: ['/dashboard'],
    },
    {
        id: 'sidebar-storage-widget',
        title: 'Sidebar storage-used widget renders usage',
        area: 'navigation',
        routes: ['/dashboard'],
    },
    {
        id: 'sidebar-storage-load-error',
        title: 'Sidebar storage-used widget reports a failed load and retries in place (#379)',
        area: 'navigation',
        routes: ['/dashboard/settings'],
    },
    {
        id: 'landing-cta-signup',
        title: 'Landing CTA navigates to sign-up',
        area: 'navigation',
        routes: ['/'],
    },

    /* ---------------------------------------------------------------- */
    /* Public share links                                                */
    /* ---------------------------------------------------------------- */
    {
        id: 'share-create-link',
        title: 'Upload files without an account and get a link that lists them',
        area: 'share',
        routes: ['/share', '/s/[id]'],
    },
    {
        id: 'share-selection-over-limit',
        title: 'A selection with more files than a link holds is refused before anything uploads',
        area: 'share',
        routes: ['/share'],
    },
    {
        id: 'share-download-file',
        title: 'Download a file from a share link under its own name',
        area: 'share',
        routes: ['/s/[id]'],
    },
    {
        id: 'share-download-limit',
        title: 'A shared file that has reached its download limit says so instead of downloading',
        area: 'share',
        routes: ['/s/[id]'],
    },
    {
        id: 'share-unavailable-link',
        title: 'Unknown, unfinished, or expired share links show a friendly message',
        area: 'share',
        routes: ['/s/[id]'],
    },

    /* ------------------------------------------------------------------
     * Dev pages have no use-case entries: "page X renders" is exactly what
     * the @page: dimension measures, so mirroring each page as a *-renders
     * use-case would be pure ceremony (two manifest entries + two tags per
     * page encoding one fact).
     * ---------------------------------------------------------------- */

    /* Restore completion itself is still observed by the worker's poll (#416,
     * covered by apps/worker/src/pollRetrievals.test.ts) and its one email is
     * sent from the Lambda, out of reach of a browser. What the browser now
     * does have is the delivery — see the retrieval-* entries above. */
];
