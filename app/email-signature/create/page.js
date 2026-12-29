import { getAllSignatures } from '@/lib/email-signature-store';
import SignatureForm from '../SignatureForm';
import { cardFont } from '../card-font';

export const metadata = {
    title: 'Create Email Signature',
    description: 'Add your photo and details to make your Excellent Publicity email signature.',
    robots: { index: false, follow: false },
};

// Needs the current list of names, which changes whenever someone adds one.
export const dynamic = 'force-dynamic';

export default async function CreateSignaturePage() {
    const people = await getAllSignatures();
    return (
        <SignatureForm
            takenSlugs={people.map((person) => person.slug)}
            fontFamily={cardFont.style.fontFamily}
        />
    );
}
