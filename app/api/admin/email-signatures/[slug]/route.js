import { NextResponse } from 'next/server';
import { v2 as cloudinary } from 'cloudinary';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/session';
import { SIGNATURES } from '@/lib/email-signatures';

cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
});

/**
 * DELETE /api/admin/email-signatures/[slug]
 *
 * Removes an uploaded signature. If a generated signature shares the slug, the
 * upload was shadowing it and deleting simply reverts to the file-based image —
 * assignments are left alone. Otherwise the signature stops existing, so anyone
 * pointing at it is unassigned rather than left with a dead link.
 *
 * Admin only: this destroys the hosted image, which is already pasted into the
 * mail clients of everyone using that signature.
 */
export async function DELETE(_request, { params }) {
    const user = await getCurrentUser();

    if (!user || user.role !== 'ADMIN') {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    }

    try {
        const { slug } = await params;
        const existing = await prisma.emailSignature.findUnique({ where: { slug } });

        if (!existing) {
            return NextResponse.json({ error: 'No uploaded signature with that name.' }, { status: 404 });
        }

        await prisma.emailSignature.delete({ where: { slug } });

        const revertsToFile = SIGNATURES.some((s) => s.slug === slug);
        if (!revertsToFile) {
            await prisma.user.updateMany({ where: { signatureSlug: slug }, data: { signatureSlug: null } });
        }

        if (existing.publicId) {
            try {
                await cloudinary.uploader.destroy(existing.publicId, { invalidate: true });
            } catch (error) {
                // The row is already gone — a stranded Cloudinary asset is not
                // worth failing the request over.
                console.error('Could not remove Cloudinary asset:', error);
            }
        }

        return NextResponse.json({ ok: true, revertedToGenerated: revertsToFile });
    } catch (error) {
        console.error('Signature delete failed:', error);
        return NextResponse.json({ error: 'Could not remove the signature.' }, { status: 500 });
    }
}
