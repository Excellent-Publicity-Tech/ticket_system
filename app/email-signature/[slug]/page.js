import { notFound } from 'next/navigation';
import { findSignature } from '@/lib/email-signature-store';
import SignaturePanel from '../SignaturePanel';

// Signatures can be uploaded from the team page at any time, so these pages are
// resolved per request rather than prerendered from the build-time list — a
// replaced image has to show up immediately, not at the next deploy.
export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }) {
    const { slug } = await params;
    const person = await findSignature(slug);
    if (!person) return { title: 'Signature not found' };
    return {
        title: `${person.name} — Email Signature`,
        description: `Copy ${person.name}'s Excellent Publicity email signature into Gmail or Outlook.`,
        robots: { index: false, follow: false },
    };
}

export default async function PersonSignaturePage({ params }) {
    const { slug } = await params;
    const person = await findSignature(slug);
    if (!person) notFound();

    return (
        <div className="min-h-screen bg-gray-50 dark:bg-neutral-950 py-10 px-4">
            <div className="max-w-3xl mx-auto">
                <SignaturePanel person={person} />
            </div>
        </div>
    );
}
