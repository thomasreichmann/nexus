import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const hoisted = await vi.hoisted(async () => {
    const { createMockPostHogClient } = await import('@/lib/posthog/testing');
    return { posthog: createMockPostHogClient(), useSessionMock: vi.fn() };
});

vi.mock('@/lib/posthog/client', () => hoisted.posthog);
vi.mock('@/lib/auth/client', () => ({
    useSession: () => hoisted.useSessionMock(),
}));

import { PostHogAnalytics } from './PostHogAnalytics';

const TESTER = { id: 'user-7', email: 'ana@example.com', name: 'Ana Souza' };

describe('PostHogAnalytics', () => {
    beforeEach(() => {
        hoisted.posthog.identifyUser.mockClear();
        hoisted.useSessionMock.mockReturnValue({ data: null });
    });

    afterEach(() => {
        cleanup();
    });

    it('identifies a signed-in user by id, with their email and name', () => {
        hoisted.useSessionMock.mockReturnValue({ data: { user: TESTER } });

        render(<PostHogAnalytics />);

        expect(hoisted.posthog.identifyUser).toHaveBeenCalledWith('user-7', {
            email: 'ana@example.com',
            name: 'Ana Souza',
        });
    });

    // The session is still loading on a cold load. Identifying then would
    // bind the anonymous visitor to nobody.
    it('identifies no one while there is no session', () => {
        render(<PostHogAnalytics />);

        expect(hoisted.posthog.identifyUser).not.toHaveBeenCalled();
    });

    // A changed display name has to reach PostHog without a sign-out.
    it('re-identifies when the name changes under the same user', () => {
        hoisted.useSessionMock.mockReturnValue({ data: { user: TESTER } });
        const { rerender } = render(<PostHogAnalytics />);

        hoisted.useSessionMock.mockReturnValue({
            data: { user: { ...TESTER, name: 'Ana S. Lima' } },
        });
        rerender(<PostHogAnalytics />);

        expect(hoisted.posthog.identifyUser).toHaveBeenLastCalledWith(
            'user-7',
            { email: 'ana@example.com', name: 'Ana S. Lima' }
        );
    });
});
