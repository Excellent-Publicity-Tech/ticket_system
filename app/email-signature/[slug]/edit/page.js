import { notFound } from 'next/navigation';
import { findSignature } from '@/lib/email-signature-store';
import SignatureForm from '../../SignatureForm';
import { cardFont } from '../../card-font';

export const metadata = {
    title: 'Edit Email Signature',
    description: 'Change the photo or details on an Excellent Publicity email signature.',
    robots: { index: false, follow: false },
};

export const dynamic = 'force-dynamic';

export default async function EditSignaturePage({ params }) {
    const { slug } = await params;
    const person = await findSignature(slug);
    if (!person) notFound();

    return <SignatureForm person={person} fontFamily={cardFont.style.fontFamily} />;
}
