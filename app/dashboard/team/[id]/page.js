import { getCurrentUser } from "@/lib/session";
import { redirect } from "next/navigation";
import UserDetailClient from "./UserDetailClient";
import { prisma } from '@/lib/prisma';
import { getAllSignatures, signatureSlugify } from '@/lib/email-signature-store';

export const metadata = { title: "User Details" };

export default async function UserDetailPage({ params }) {
    const { id } = await params;
    const currentUser = await getCurrentUser();

    if (!currentUser) {
        redirect("/auth/login");
    }

    if (currentUser.role === 'USER') {
        redirect("/dashboard");
    }

    const targetUser = await prisma.user.findUnique({
        where: { id },
        include: {
            tickets: { orderBy: { createdAt: 'desc' }, take: 20 },
            comments: { include: { ticket: { select: { title: true } } }, orderBy: { createdAt: 'desc' }, take: 20 },
            inventory: { orderBy: { createdAt: 'desc' }, take: 20 },
            knowledgeBaseArticles: { orderBy: { createdAt: 'desc' }, take: 20 },
            createdProposals: { orderBy: { createdAt: 'desc' }, take: 20 },
            assignedProposals: { orderBy: { createdAt: 'desc' }, take: 20 }
        }
    });

    if (!targetUser) {
        redirect("/dashboard/team");
    }

    // Generated signatures plus any uploaded from this page.
    const signatures = await getAllSignatures();

    // Suggest a signature by matching the user's name to a signature slug.
    const fullName =
        [targetUser.firstName, targetUser.lastName].filter(Boolean).join(' ').trim() ||
        targetUser.username ||
        '';
    const guess = signatureSlugify(fullName);
    const suggestedSlug = signatures.some((s) => s.slug === guess) ? guess : null;

    return (
        <UserDetailClient
            currentUser={currentUser}
            targetUser={targetUser}
            signatures={signatures}
            suggestedSlug={suggestedSlug}
            defaultSignatureName={fullName}
        />
    );
}
