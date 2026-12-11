import { Button, Heading, Section, Text } from '@react-email/components';
import { EmailLayout } from './_layout';
import { Callout, CalloutStrong } from './components/callout';
import { ClockIcon } from './components/icons';
import { LinkFallback } from './components/link-fallback';
import { formatEmailBytes, formatEmailDateTime } from './format';
import { button, buttonSection, heading, intro, introStrong } from './styles';
import { colors } from './theme';

export interface InviteEmailProps {
    inviteUrl: string;
    /**
     * Bytes the invite grants, already resolved: the caller applies the
     * sponsored default when the invite carries no override, so the email
     * never has to know what that default is.
     */
    storageLimit: number;
    /** Invites may be open-ended; the expiry callout renders only when set. */
    expiresAt: Date | null;
}

/**
 * Subject line for this email. Co-located with the component so the whole
 * message — subject, preview, body — reads and tests as one unit, and a copy
 * change can't drift between the inbox line and the body.
 */
export function inviteSubject({
    storageLimit,
}: Pick<InviteEmailProps, 'storageLimit'>): string {
    return `You have ${formatEmailBytes(storageLimit)} of free storage on Nexus`;
}

export function InviteEmail({
    inviteUrl,
    storageLimit,
    expiresAt,
}: InviteEmailProps) {
    return (
        <EmailLayout
            preview="No card needed. Create your account and start uploading."
            footer={<LinkFallback url={inviteUrl} />}
        >
            <Heading style={heading}>You&apos;re invited to Nexus</Heading>
            <Text style={intro}>
                Nexus is long-term storage for the files you rarely open. Your
                invite comes with{' '}
                <strong style={introStrong}>
                    {formatEmailBytes(storageLimit)}
                </strong>
                , free. Getting a file back takes up to 48 hours.
            </Text>

            <Section style={buttonSection}>
                <Button style={button} href={inviteUrl}>
                    Create your account
                </Button>
            </Section>

            {expiresAt && (
                <Callout icon={<ClockIcon size={16} color={colors.primary} />}>
                    This invite expires on{' '}
                    <CalloutStrong>
                        {formatEmailDateTime(expiresAt)}
                    </CalloutStrong>
                    .
                </Callout>
            )}
        </EmailLayout>
    );
}
