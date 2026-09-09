import { getAllSignatures } from '@/lib/email-signature-store';
import EmailSignatureClient from './EmailSignatureClient';

export const metadata = {
    title: 'Email Signature',
    description: 'Find your Excellent Publicity email signature by name and copy it into Gmail or Outlook.',
    robots: { index: false, follow: false },
};

// The list now includes signatures uploaded from the team page, so it has to be
// read per request instead of frozen at build time.
export const dynamic = 'force-dynamic';

export default async function EmailSignaturePage() {
    return <EmailSignatureClient people={await getAllSignatures()} />;
}
