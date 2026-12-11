import { beforeAll, describe, expect, it } from 'vitest';
import { render } from '@react-email/components';
import { InviteEmail, inviteSubject } from './invite';

const TEN_TB = 10 * 1024 ** 4;

describe('InviteEmail', () => {
    const inviteUrl = 'https://test.example/invite/abc123token';

    let html: string;
    beforeAll(async () => {
        html = await render(
            <InviteEmail
                inviteUrl={inviteUrl}
                storageLimit={TEN_TB}
                expiresAt={null}
            />
        );
    });

    it('renders the invite link on the button and as fallback text', () => {
        // Button href + plain-text fallback both carry the URL
        expect(html).toContain(inviteUrl);
    });

    it('states the storage the invite grants', () => {
        expect(html).toContain('10 TB');
    });

    it('states a storage override rather than a fixed amount', async () => {
        const overridden = await render(
            <InviteEmail
                inviteUrl={inviteUrl}
                storageLimit={2 * 1024 ** 4}
                expiresAt={null}
            />
        );
        expect(overridden).toContain('2 TB');
        expect(overridden).not.toContain('10 TB');
    });

    it('warns that retrieval takes up to 48 hours', () => {
        expect(html).toContain('up to 48 hours');
    });

    it('omits the expiry callout when the invite has no expiry', () => {
        expect(html).not.toContain('This invite expires on');
    });

    it('renders the expiry in UTC when the invite is time-boxed', async () => {
        const withExpiry = await render(
            <InviteEmail
                inviteUrl={inviteUrl}
                storageLimit={TEN_TB}
                expiresAt={new Date('2026-08-01T12:00:00Z')}
            />
        );
        expect(withExpiry).toContain('This invite expires on');
        expect(withExpiry).toContain('August 1, 2026 at 12:00 PM UTC');
    });

    it('renders to a full HTML document', () => {
        expect(html).toContain('<!DOCTYPE html');
    });

    it('builds a subject line naming the storage amount', () => {
        expect(inviteSubject({ storageLimit: TEN_TB })).toBe(
            'You have 10 TB of free storage on Nexus'
        );
    });
});
