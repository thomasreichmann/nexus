import type { ReactElement } from 'react';
import {
    cleanup,
    fireEvent,
    render,
    screen,
    waitFor,
    within,
} from '@testing-library/react';
import {
    QueryClient,
    QueryClientProvider,
    useQuery,
} from '@tanstack/react-query';
import { afterEach, describe, expect, it } from 'vitest';
import { LoadErrorBanner } from './LoadErrorBanner';

const USAGE_KEY = ['storage', 'getUsage'];

interface SurfaceProps {
    queryFn: () => Promise<string>;
}

/** A mounted reader of one query, the way a dashboard card is. */
function Surface({ queryFn }: SurfaceProps) {
    const { data } = useQuery({ queryKey: USAGE_KEY, queryFn });
    return <p>{data ?? 'nothing yet'}</p>;
}

function makeClient(): QueryClient {
    return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

function page(client: QueryClient, surface?: ReactElement): ReactElement {
    return (
        <QueryClientProvider client={client}>
            {surface}
            <LoadErrorBanner />
        </QueryClientProvider>
    );
}

function failLoad(): Promise<string> {
    return Promise.reject(new Error('request lost'));
}

describe('LoadErrorBanner', () => {
    afterEach(() => {
        cleanup();
    });

    it('appears when a mounted query fails with nothing to show', async () => {
        render(page(makeClient(), <Surface queryFn={failLoad} />));

        const banner = await screen.findByRole('alert');
        expect(banner.textContent).toMatch(/couldn.t be loaded/i);
    });

    it('stays away while a query is still loading', () => {
        const client = makeClient();
        const neverAnswers = (): Promise<string> => new Promise(() => {});
        const { rerender } = render(
            page(client, <Surface queryFn={neverAnswers} />)
        );
        // A fresh render reads the cache again, now that the query is
        // mounted and in flight.
        rerender(page(client, <Surface queryFn={neverAnswers} />));

        expect(client.getQueryState(USAGE_KEY)?.status).toBe('pending');
        expect(screen.queryByRole('alert')).toBeNull();
    });

    it('stays away when a refetch fails over data already on screen', async () => {
        const client = makeClient();
        let isDown = false;
        const queryFn = (): Promise<string> =>
            isDown ? failLoad() : Promise.resolve('3 files');
        const { rerender } = render(
            page(client, <Surface queryFn={queryFn} />)
        );
        await screen.findByText('3 files');

        isDown = true;
        await client.refetchQueries({ queryKey: USAGE_KEY });
        // A fresh render reads the cache again, so the banner can't be one
        // notification behind the failure when it is looked for.
        rerender(page(client, <Surface queryFn={queryFn} />));

        expect(client.getQueryState(USAGE_KEY)?.status).toBe('error');
        expect(screen.queryByText('3 files')).not.toBeNull();
        expect(screen.queryByRole('alert')).toBeNull();
    });

    it('ignores a failed query that nothing on screen reads', async () => {
        const client = makeClient();
        await client
            .fetchQuery({ queryKey: USAGE_KEY, queryFn: failLoad })
            .catch(() => {});

        render(page(client));

        expect(client.getQueryState(USAGE_KEY)?.status).toBe('error');
        expect(screen.queryByRole('alert')).toBeNull();
    });

    it('refetches the failed query on Try again, and leaves once it loads', async () => {
        let isDown = true;
        const queryFn = (): Promise<string> =>
            isDown ? failLoad() : Promise.resolve('3 files');
        render(page(makeClient(), <Surface queryFn={queryFn} />));
        const banner = await screen.findByRole('alert');

        isDown = false;
        fireEvent.click(
            within(banner).getByRole('button', { name: 'Try again' })
        );

        // `findByText` rejects if the data never arrives.
        await screen.findByText('3 files');
        await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    });
});
