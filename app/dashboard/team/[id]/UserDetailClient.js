'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, Edit, Save, Activity, BookOpen, Package, MessageSquare, Ticket, FileText, Phone, MapPin, Building2, UserCheck, UserX, Upload, Trash2 } from 'lucide-react';
import { toast } from 'sonner';

import { DEPARTMENTS, getDepartmentLabel } from '@/lib/departments';

// Mirrors signatureSlugify on the server so the link shown under the name field
// is the one the upload actually gets.
function slugify(name) {
    return String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

const SIGNATURE_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
const SIGNATURE_MAX_MB = 10;

export default function UserDetailClient({ currentUser, targetUser, signatures = [], suggestedSlug = null, defaultSignatureName = '' }) {
    const router = useRouter();
    const [isEditing, setIsEditing] = useState(false);
    const [loading, setLoading] = useState(false);
    const [activeTab, setActiveTab] = useState('tickets');

    // Email-signature assignment
    const [sigSlug, setSigSlug] = useState(targetUser.signatureSlug || '');
    const [sigSaving, setSigSaving] = useState(false);
    const selectedSig = signatures.find((s) => s.slug === sigSlug) || null;
    // Uploaded signatures carry their hosted URL; generated ones live in /public.
    const sigImg = selectedSig
        ? selectedSig.imageUrl || `/${encodeURI(`Email Signature/${selectedSig.file}`)}`
        : null;
    const suggestedSig = suggestedSlug ? signatures.find((s) => s.slug === suggestedSlug) : null;

    // Uploading a new/replacement signature image
    const fileInputRef = useRef(null);
    const [sigFile, setSigFile] = useState(null);
    const [sigPreview, setSigPreview] = useState(null);
    const [sigName, setSigName] = useState(defaultSignatureName || targetUser.username || '');
    const [sigUploading, setSigUploading] = useState(false);
    const [sigRemoving, setSigRemoving] = useState(false);
    const uploadSlug = slugify(sigName);
    // Warn before an upload quietly overwrites somebody else's signature image.
    const overwrites = uploadSlug ? signatures.find((s) => s.slug === uploadSlug) : null;

    const pickFile = (event) => {
        const file = event.target.files?.[0] || null;
        if (sigPreview) URL.revokeObjectURL(sigPreview);

        if (!file) {
            setSigFile(null);
            setSigPreview(null);
            return;
        }
        if (!SIGNATURE_TYPES.includes(file.type)) {
            toast.error('Use a JPG, PNG, GIF or WebP image.');
            event.target.value = '';
            setSigFile(null);
            setSigPreview(null);
            return;
        }
        if (file.size > SIGNATURE_MAX_MB * 1024 * 1024) {
            toast.error(`Image is too large. Max size is ${SIGNATURE_MAX_MB} MB.`);
            event.target.value = '';
            setSigFile(null);
            setSigPreview(null);
            return;
        }

        setSigFile(file);
        setSigPreview(URL.createObjectURL(file));
    };

    const clearFile = () => {
        if (sigPreview) URL.revokeObjectURL(sigPreview);
        setSigFile(null);
        setSigPreview(null);
        if (fileInputRef.current) fileInputRef.current.value = '';
    };

    const uploadSignature = async (event) => {
        event.preventDefault();
        if (!sigFile) {
            toast.error('Choose a signature image first.');
            return;
        }
        if (!uploadSlug) {
            toast.error('Enter a name with at least one letter or number.');
            return;
        }

        setSigUploading(true);
        try {
            const body = new FormData();
            body.append('file', sigFile);
            body.append('name', sigName.trim());
            body.append('userId', targetUser.id);

            const res = await fetch('/api/admin/email-signatures', { method: 'POST', body });
            const data = await res.json();
            if (!res.ok) {
                toast.error(data.error || 'Upload failed.');
                return;
            }
            // The API assigns it in the same request — keep the picker in step.
            setSigSlug(data.signature.slug);
            clearFile();
            toast.success('Signature uploaded and assigned.');
            router.refresh();
        } catch {
            toast.error('Network error while uploading.');
        } finally {
            setSigUploading(false);
        }
    };

    const removeUploadedSignature = async () => {
        if (!selectedSig || selectedSig.source !== 'upload') return;
        if (!confirm(
            `Delete the uploaded image for "${selectedSig.name}"?\n\nIt is removed from the image host, so signatures already pasted into Gmail or Outlook will stop showing it.`,
        )) return;

        setSigRemoving(true);
        try {
            const res = await fetch(`/api/admin/email-signatures/${encodeURIComponent(selectedSig.slug)}`, {
                method: 'DELETE',
            });
            const data = await res.json();
            if (!res.ok) {
                toast.error(data.error || 'Could not remove the signature.');
                return;
            }
            if (!data.revertedToGenerated) setSigSlug('');
            toast.success(
                data.revertedToGenerated
                    ? 'Upload removed — reverted to the generated signature.'
                    : 'Uploaded signature removed.',
            );
            router.refresh();
        } catch {
            toast.error('Network error while removing the signature.');
        } finally {
            setSigRemoving(false);
        }
    };

    const saveSignature = async () => {
        setSigSaving(true);
        try {
            const res = await fetch('/api/admin/users/update', {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ userId: targetUser.id, signatureSlug: sigSlug }),
            });
            const data = await res.json();
            if (res.ok) {
                toast.success(sigSlug ? 'Email signature assigned.' : 'Email signature cleared.');
                router.refresh();
            } else {
                toast.error(data.error || 'Failed to save signature.');
            }
        } catch {
            toast.error('An unexpected error occurred.');
        } finally {
            setSigSaving(false);
        }
    };

    // "Left the company" — suspends the account so they can no longer sign in
    // or use an existing session. Toggling back off restores access.
    const [status, setStatus] = useState(targetUser.status);
    const [statusSaving, setStatusSaving] = useState(false);
    const hasLeft = status === 'SUSPENDED';
    const isSelf = currentUser?.id === targetUser.id;

    const toggleLeftCompany = async () => {
        const next = hasLeft ? 'ACTIVE' : 'SUSPENDED';
        if (next === 'SUSPENDED' && !confirm(
            `Turn off ${targetUser.email}?\n\nThey will be signed out and blocked from logging in. Their tickets, devices and history are kept.`,
        )) return;

        setStatusSaving(true);
        const previous = status;
        setStatus(next); // optimistic
        try {
            const res = await fetch(`/api/admin/users/${targetUser.id}/status`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ status: next }),
            });
            const data = await res.json();
            if (!res.ok) {
                setStatus(previous);
                toast.error(data.error || 'Could not change access.');
                return;
            }
            setStatus(data.user?.status || next);
            toast.success(next === 'SUSPENDED' ? 'Account turned off — access revoked.' : 'Account turned back on.');
            router.refresh();
        } catch {
            setStatus(previous);
            toast.error('Network error while updating access.');
        } finally {
            setStatusSaving(false);
        }
    };

    const [form, setForm] = useState({
        username: targetUser.username || '',
        email: targetUser.email || '',
        phoneNumber: targetUser.phoneNumber || '',
        department: targetUser.department || '',
        location: targetUser.location || '',
        role: targetUser.role || 'USER',
        // `status` is deliberately not here — the "Left the company" toggle
        // owns it and goes through the guarded status endpoint.
    });

    const handleSave = async (e) => {
        e.preventDefault();
        setLoading(true);
        try {
            const res = await fetch('/api/admin/users/update', {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ userId: targetUser.id, ...form })
            });
            const data = await res.json();
            if (res.ok) {
                toast.success('User updated successfully.');
                setIsEditing(false);
                router.refresh();
            } else {
                toast.error(data.error || 'Failed to update user.');
            }
        } catch (error) {
            toast.error('An unexpected error occurred.');
        } finally {
            setLoading(false);
        }
    };

    const tabs = [
        { id: 'tickets', label: 'Tickets', icon: <Ticket className="w-4 h-4" />, count: targetUser.tickets.length },
        { id: 'comments', label: 'Comments', icon: <MessageSquare className="w-4 h-4" />, count: targetUser.comments.length },
        { id: 'inventory', label: 'Inventory', icon: <Package className="w-4 h-4" />, count: targetUser.inventory.length },
        { id: 'kb', label: 'KB Articles', icon: <BookOpen className="w-4 h-4" />, count: targetUser.knowledgeBaseArticles.length },
        { id: 'proposals', label: 'Proposals', icon: <FileText className="w-4 h-4" />, count: targetUser.createdProposals.length + targetUser.assignedProposals.length }
    ];

    return (
        <div className="min-h-screen bg-background text-foreground font-sans selection:bg-primary/10 no-scrollbar transition-colors duration-300 pb-16">
            <div className="max-w-7xl mx-auto space-y-8 animate-in fade-in duration-700">
                {/* Header */}
                <div className="pt-8 space-y-6">
                    <Link
                        href="/dashboard/team"
                        className="inline-flex items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground transition-colors"
                    >
                        <ArrowLeft className="w-4 h-4" />
                        Back to Team
                    </Link>

                    <div className="flex flex-col md:flex-row gap-6 justify-between items-start md:items-end">
                        <div className="flex items-center gap-6">
                            <div className="w-20 h-20 rounded-full bg-primary/10 border border-border flex items-center justify-center text-3xl font-bold text-primary">
                                {targetUser.username?.[0]?.toUpperCase() || 'U'}
                            </div>
                            <div className="space-y-1">
                                <h1 className="text-3xl font-bold tracking-tight text-foreground">{targetUser.username}</h1>
                                <p className="text-sm text-muted-foreground">{targetUser.email}</p>
                                <div className="flex items-center gap-2 mt-2">
                                    <RoleBadge role={targetUser.role} />
                                    <StatusIndicator status={status} />
                                </div>
                            </div>
                        </div>
                        {!isEditing && (
                            <button
                                onClick={() => setIsEditing(true)}
                                className="h-10 px-5 bg-foreground text-background rounded-full text-sm font-semibold hover:opacity-90 transition-all flex items-center gap-2 shadow-sm shrink-0"
                            >
                                <Edit className="w-4 h-4" />
                                Edit Profile
                            </button>
                        )}
                    </div>
                </div>

                {isEditing && (
                    <div className="rounded-2xl border border-border bg-card p-6 shadow-sm animate-in fade-in slide-in-from-top-2">
                        <div className="flex items-center justify-between mb-6">
                            <h2 className="text-lg font-bold">Edit user configuration</h2>
                            <button onClick={() => setIsEditing(false)} className="text-sm font-medium text-muted-foreground hover:text-foreground">Cancel</button>
                        </div>
                        <form onSubmit={handleSave} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                            <div className="space-y-2">
                                <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Username</label>
                                <input
                                    type="text"
                                    value={form.username}
                                    onChange={(e) => setForm({ ...form, username: e.target.value })}
                                    className="w-full h-11 bg-background border border-border rounded-xl px-4 text-sm text-foreground focus:outline-none focus:border-primary transition-all"
                                    required
                                />
                            </div>
                            <div className="space-y-2">
                                <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Email</label>
                                <input
                                    type="email"
                                    value={form.email}
                                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                                    className="w-full h-11 bg-background border border-border rounded-xl px-4 text-sm text-foreground focus:outline-none focus:border-primary transition-all"
                                    required
                                />
                            </div>
                            <div className="space-y-2">
                                <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Phone Number</label>
                                <input
                                    type="tel"
                                    value={form.phoneNumber}
                                    onChange={(e) => setForm({ ...form, phoneNumber: e.target.value })}
                                    className="w-full h-11 bg-background border border-border rounded-xl px-4 text-sm text-foreground focus:outline-none focus:border-primary transition-all"
                                    placeholder="+91 98765 43210"
                                />
                            </div>
                            <div className="space-y-2">
                                <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Department</label>
                                <select
                                    value={form.department}
                                    onChange={(e) => setForm({ ...form, department: e.target.value })}
                                    className="w-full h-11 bg-background border border-border rounded-xl px-4 text-sm text-foreground focus:outline-none focus:border-primary transition-all"
                                >
                                    <option value="">— Not set —</option>
                                    {DEPARTMENTS.map(d => (
                                        <option key={d.value} value={d.value}>{d.label}</option>
                                    ))}
                                </select>
                            </div>
                            <div className="space-y-2">
                                <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Location / Office</label>
                                <input
                                    type="text"
                                    value={form.location}
                                    onChange={(e) => setForm({ ...form, location: e.target.value })}
                                    className="w-full h-11 bg-background border border-border rounded-xl px-4 text-sm text-foreground focus:outline-none focus:border-primary transition-all"
                                    placeholder="e.g. Building 2, Floor 3"
                                />
                            </div>
                            <div className="space-y-2">
                                <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Role</label>
                                <select
                                    value={form.role}
                                    onChange={(e) => setForm({ ...form, role: e.target.value })}
                                    className="w-full h-11 bg-background border border-border rounded-xl px-4 text-sm text-foreground focus:outline-none focus:border-primary transition-all"
                                >
                                    <option value="USER">USER</option>
                                    <option value="AGENT">AGENT</option>
                                    <option value="ADMIN">ADMIN</option>
                                </select>
                            </div>
                            <div className="flex items-end">
                                <button
                                    type="submit"
                                    disabled={loading}
                                    className="w-full h-11 bg-primary text-primary-foreground rounded-xl text-sm font-semibold hover:opacity-90 transition-all flex items-center justify-center gap-2 disabled:opacity-50"
                                >
                                    {loading ? 'Saving...' : 'Save Changes'}
                                    <Save className="w-4 h-4 ml-1" />
                                </button>
                            </div>
                        </form>
                    </div>
                )}

                {/* Info Display if not editing */}
                {!isEditing && (targetUser.phoneNumber || targetUser.department || targetUser.location) && (
                    <div className="flex flex-wrap items-center gap-4">
                        {targetUser.phoneNumber && (
                            <div className="flex items-center gap-2 text-sm text-muted-foreground">
                                <Phone className="w-4 h-4" />
                                <span className="font-medium">{targetUser.phoneNumber}</span>
                            </div>
                        )}
                        {targetUser.department && (
                            <div className="flex items-center gap-2 text-sm text-muted-foreground">
                                <Building2 className="w-4 h-4" />
                                <span className="font-medium">{getDepartmentLabel(targetUser.department)}</span>
                            </div>
                        )}
                        {targetUser.location && (
                            <div className="flex items-center gap-2 text-sm text-muted-foreground">
                                <MapPin className="w-4 h-4" />
                                <span className="font-medium">{targetUser.location}</span>
                            </div>
                        )}
                    </div>
                )}

                {/* Employment / access toggle */}
                <div className={`rounded-2xl border p-6 shadow-sm transition-colors ${hasLeft ? 'border-red-500/30 bg-red-500/5' : 'border-border bg-card'}`}>
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div className="space-y-1">
                            <h3 className="text-sm font-bold text-foreground uppercase tracking-wider flex items-center gap-2">
                                {hasLeft ? <UserX className="w-4 h-4 text-red-500" /> : <UserCheck className="w-4 h-4 text-emerald-500" />}
                                Left the company
                            </h3>
                            <p className="text-xs text-muted-foreground max-w-xl">
                                {hasLeft
                                    ? 'This account is turned off. They cannot sign in, and any existing session is rejected. Their tickets, devices and history are kept — switch this back on to restore access.'
                                    : 'Turn this on when someone leaves. Their account is switched off immediately — no sign-in, no active session — but nothing is deleted.'}
                            </p>
                            {isSelf && (
                                <p className="text-[11px] text-amber-600 dark:text-amber-400 font-semibold">
                                    You cannot turn off your own account.
                                </p>
                            )}
                        </div>

                        <button
                            type="button"
                            role="switch"
                            aria-checked={hasLeft}
                            aria-label="Left the company"
                            disabled={statusSaving || isSelf}
                            onClick={toggleLeftCompany}
                            className={`relative inline-flex h-7 w-14 shrink-0 items-center rounded-full transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40 disabled:cursor-not-allowed ${hasLeft ? 'bg-red-500' : 'bg-muted-foreground/30'}`}
                        >
                            <span
                                className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform duration-200 ${hasLeft ? 'translate-x-8' : 'translate-x-1'}`}
                            />
                        </button>
                    </div>

                    {hasLeft && targetUser.inventory.length > 0 && (
                        <p className="mt-4 text-xs text-amber-600 dark:text-amber-400 border-t border-red-500/20 pt-3">
                            Still holding {targetUser.inventory.length} device{targetUser.inventory.length > 1 ? 's' : ''}:{' '}
                            <b>{targetUser.inventory.map((i) => i.pid).join(', ')}</b> — reassign in Inventory if they have been returned.
                        </p>
                    )}
                </div>

                {/* Email Signature assignment */}
                <div className="rounded-2xl border border-border bg-card p-6 shadow-sm">
                    <div className="flex items-center justify-between mb-1">
                        <h3 className="text-sm font-bold text-foreground uppercase tracking-wider">Email Signature</h3>
                        {targetUser.signatureSlug ? (
                            <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-500 bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 rounded">Assigned</span>
                        ) : (
                            <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground bg-muted/60 border border-border px-2 py-0.5 rounded">None</span>
                        )}
                    </div>
                    <p className="text-xs text-muted-foreground mb-4">
                        Pick this member&apos;s signature. It powers their <code className="text-[11px]">/email-signature</code> page and the QR &ldquo;Email me the link&rdquo; button.
                    </p>

                    <div className="flex flex-col sm:flex-row gap-3">
                        <select
                            value={sigSlug}
                            onChange={(e) => setSigSlug(e.target.value)}
                            className="flex-1 bg-background border border-border rounded-xl px-4 h-11 text-sm text-foreground focus:outline-none focus:border-foreground/30 transition-all"
                        >
                            <option value="">— No signature —</option>
                            {signatures.map((s) => (
                                <option key={s.slug} value={s.slug}>{s.name}</option>
                            ))}
                        </select>
                        <button
                            type="button"
                            onClick={saveSignature}
                            disabled={sigSaving || sigSlug === (targetUser.signatureSlug || '')}
                            className="h-11 px-5 bg-primary text-primary-foreground rounded-xl text-sm font-semibold hover:opacity-90 transition-all flex items-center justify-center gap-2 disabled:opacity-40"
                        >
                            {sigSaving ? 'Saving…' : 'Save'}
                            <Save className="w-4 h-4" />
                        </button>
                    </div>

                    {/* Suggestion when nothing is assigned yet */}
                    {!targetUser.signatureSlug && suggestedSig && sigSlug !== suggestedSig.slug && (
                        <button
                            type="button"
                            onClick={() => setSigSlug(suggestedSig.slug)}
                            className="mt-3 text-xs text-blue-500 hover:underline"
                        >
                            Suggested match: <b>{suggestedSig.name}</b> — click to use
                        </button>
                    )}

                    {/* Preview of the selected signature */}
                    {selectedSig && (
                        <div className="mt-4 space-y-2">
                            <div className="overflow-x-auto rounded-xl border border-dashed border-border bg-background p-3">
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img src={sigImg} alt={selectedSig.name} style={{ display: 'block', width: 500, maxWidth: '100%' }} />
                            </div>
                            <div className="flex flex-wrap items-center gap-3">
                                <Link
                                    href={`/email-signature/${selectedSig.slug}`}
                                    target="_blank"
                                    className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
                                >
                                    Open signature page: /email-signature/{selectedSig.slug} ↗
                                </Link>
                                {selectedSig.source === 'upload' && (
                                    <span className="text-[10px] font-bold uppercase tracking-wider text-blue-500 bg-blue-500/10 border border-blue-500/20 px-2 py-0.5 rounded">
                                        Uploaded
                                    </span>
                                )}
                                {selectedSig.source === 'upload' && currentUser?.role === 'ADMIN' && (
                                    <button
                                        type="button"
                                        onClick={removeUploadedSignature}
                                        disabled={sigRemoving}
                                        className="inline-flex items-center gap-1 text-xs text-red-500 hover:underline disabled:opacity-40"
                                    >
                                        <Trash2 className="w-3.5 h-3.5" />
                                        {sigRemoving ? 'Removing…' : 'Delete uploaded image'}
                                    </button>
                                )}
                            </div>
                        </div>
                    )}

                    {/* Upload a new / replacement signature image */}
                    <form onSubmit={uploadSignature} className="mt-6 pt-6 border-t border-border space-y-4">
                        <div className="space-y-1">
                            <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Upload a signature image</h4>
                            <p className="text-xs text-muted-foreground">
                                Adds the image to the signature list and assigns it to this member straight away —
                                no need to drop files into the repo or run the generator.
                            </p>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div className="space-y-2">
                                <label htmlFor="sig-name" className="text-xs font-medium text-muted-foreground">Signature name</label>
                                <input
                                    id="sig-name"
                                    type="text"
                                    value={sigName}
                                    onChange={(e) => setSigName(e.target.value)}
                                    placeholder="e.g. Rashmi Manwani"
                                    className="w-full h-11 bg-background border border-border rounded-xl px-4 text-sm text-foreground focus:outline-none focus:border-foreground/30 transition-all"
                                />
                                {uploadSlug && (
                                    <p className="text-[11px] text-muted-foreground">
                                        Page: <code>/email-signature/{uploadSlug}</code>
                                    </p>
                                )}
                            </div>
                            <div className="space-y-2">
                                <label htmlFor="sig-file" className="text-xs font-medium text-muted-foreground">Image file</label>
                                <input
                                    id="sig-file"
                                    ref={fileInputRef}
                                    type="file"
                                    accept={SIGNATURE_TYPES.join(',')}
                                    onChange={pickFile}
                                    className="w-full h-11 bg-background border border-border rounded-xl px-3 py-2 text-xs text-muted-foreground file:mr-3 file:px-3 file:py-1.5 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-muted file:text-foreground hover:file:bg-muted/70 focus:outline-none focus:border-foreground/30 transition-all"
                                />
                                <p className="text-[11px] text-muted-foreground">JPG, PNG, GIF or WebP · max {SIGNATURE_MAX_MB} MB</p>
                            </div>
                        </div>

                        {overwrites && (
                            <p className="text-xs text-amber-600 dark:text-amber-400">
                                <b>{overwrites.name}</b> already uses this name — uploading replaces that signature&apos;s
                                image everywhere it is assigned.
                            </p>
                        )}

                        {sigPreview && (
                            <div className="space-y-2">
                                <div className="overflow-x-auto rounded-xl border border-dashed border-border bg-background p-3">
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img src={sigPreview} alt="Selected signature preview" style={{ display: 'block', width: 500, maxWidth: '100%' }} />
                                </div>
                                <button type="button" onClick={clearFile} className="text-xs text-muted-foreground hover:text-foreground">
                                    Choose a different file
                                </button>
                            </div>
                        )}

                        <button
                            type="submit"
                            disabled={sigUploading || !sigFile || !uploadSlug}
                            className="h-11 px-5 bg-foreground text-background rounded-xl text-sm font-semibold hover:opacity-90 transition-all inline-flex items-center justify-center gap-2 disabled:opacity-40"
                        >
                            <Upload className="w-4 h-4" />
                            {sigUploading ? 'Uploading…' : overwrites ? 'Upload & replace' : 'Upload & assign'}
                        </button>
                    </form>
                </div>

                {/* Content Tabs */}
                <div className="flex items-center gap-6 border-b border-border pb-px overflow-x-auto no-scrollbar">
                    {tabs.map((tab) => (
                        <button
                            key={tab.id}
                            onClick={() => setActiveTab(tab.id)}
                            className={`pb-4 text-sm font-medium transition-all relative flex items-center gap-2 whitespace-nowrap ${activeTab === tab.id ? 'text-foreground' : 'text-muted-foreground hover:text-foreground'}`}
                        >
                            {tab.icon}
                            {tab.label}
                            {tab.count > 0 && (
                                <span className="px-1.5 py-0.5 rounded-full bg-muted text-foreground text-[10px] font-bold">
                                    {tab.count}
                                </span>
                            )}
                            {activeTab === tab.id && (
                                <div className="absolute bottom-0 left-0 right-0 h-[2px] bg-foreground rounded-full animate-in fade-in slide-in-from-bottom-1 duration-300" />
                            )}
                        </button>
                    ))}
                </div>

                {/* Tab Views */}
                <div className="animate-in fade-in slide-in-from-bottom-4 duration-500">
                    {activeTab === 'tickets' && (
                        <div className="rounded-2xl border border-border bg-card/50 overflow-hidden shadow-sm">
                            <table className="w-full text-left border-collapse">
                                <thead>
                                    <tr className="border-b border-border bg-muted/30">
                                        <th className="px-6 py-4 text-xs font-bold text-muted-foreground uppercase tracking-wider">Ticket</th>
                                        <th className="px-6 py-4 text-xs font-bold text-muted-foreground uppercase tracking-wider">Status</th>
                                        <th className="px-6 py-4 text-xs font-bold text-muted-foreground uppercase tracking-wider">Priority</th>
                                        <th className="px-6 py-4 text-xs font-bold text-muted-foreground uppercase tracking-wider">Created</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-border/50">
                                    {targetUser.tickets.length === 0 ? (
                                        <EmptyRow colSpan="4" message="No tickets found for this user." />
                                    ) : (
                                        targetUser.tickets.map(t => (
                                            <tr key={t.id} className="hover:bg-muted/20 transition-colors cursor-pointer" onClick={() => router.push(`/dashboard/tickets/${t.id}`)}>
                                                <td className="px-6 py-4 font-medium text-sm text-foreground">{t.title}</td>
                                                <td className="px-6 py-4"><span className="text-xs bg-muted px-2 py-1 rounded-md">{t.status}</span></td>
                                                <td className="px-6 py-4"><span className="text-xs text-muted-foreground">{t.priority}</span></td>
                                                <td className="px-6 py-4 text-xs text-muted-foreground">{new Date(t.createdAt).toLocaleDateString()}</td>
                                            </tr>
                                        ))
                                    )}
                                </tbody>
                            </table>
                        </div>
                    )}

                    {activeTab === 'comments' && (
                        <div className="space-y-4">
                            {targetUser.comments.length === 0 ? (
                                <div className="p-12 text-center rounded-2xl border border-border bg-card/50"><p className="text-sm font-bold text-muted-foreground">No comments made.</p></div>
                            ) : (
                                targetUser.comments.map(c => (
                                    <div key={c.id} className="p-4 rounded-2xl border border-border bg-card shadow-sm group">
                                        <div className="flex justify-between items-start mb-2">
                                            <span className="text-xs font-semibold text-primary/80 uppercase tracking-widest cursor-pointer hover:underline" onClick={() => router.push(`/dashboard/tickets/${c.ticketId}`)}>
                                                Ticket: {c.ticket?.title || 'Unknown'}
                                            </span>
                                            <span className="text-xs text-muted-foreground">{new Date(c.createdAt).toLocaleDateString()}</span>
                                        </div>
                                        <p className="text-sm text-foreground/90">{c.content}</p>
                                    </div>
                                ))
                            )}
                        </div>
                    )}

                    {activeTab === 'inventory' && (
                        <div className="rounded-2xl border border-border bg-card/50 overflow-hidden shadow-sm">
                            <table className="w-full text-left border-collapse">
                                <thead>
                                    <tr className="border-b border-border bg-muted/30">
                                        <th className="px-6 py-4 text-xs font-bold text-muted-foreground uppercase tracking-wider">ID</th>
                                        <th className="px-6 py-4 text-xs font-bold text-muted-foreground uppercase tracking-wider">Type</th>
                                        <th className="px-6 py-4 text-xs font-bold text-muted-foreground uppercase tracking-wider">Status</th>
                                        <th className="px-6 py-4 text-xs font-bold text-muted-foreground uppercase tracking-wider">Assigned</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-border/50">
                                    {targetUser.inventory.length === 0 ? (
                                        <EmptyRow colSpan="4" message="No inventory items assigned." />
                                    ) : (
                                        targetUser.inventory.map(inv => (
                                            <tr key={inv.id} className="hover:bg-muted/20 transition-colors cursor-pointer">
                                                <td className="px-6 py-4 font-medium text-sm text-foreground">{inv.pid}</td>
                                                <td className="px-6 py-4 text-sm text-muted-foreground">{inv.type}</td>
                                                <td className="px-6 py-4"><span className="text-xs bg-muted px-2 py-1 rounded-md">{inv.status}</span></td>
                                                <td className="px-6 py-4 text-xs text-muted-foreground">{new Date(inv.assignedDate || inv.createdAt).toLocaleDateString()}</td>
                                            </tr>
                                        ))
                                    )}
                                </tbody>
                            </table>
                        </div>
                    )}

                    {activeTab === 'kb' && (
                        <div className="space-y-4">
                            {targetUser.knowledgeBaseArticles.length === 0 ? (
                                <div className="p-12 text-center rounded-2xl border border-border bg-card/50"><p className="text-sm font-bold text-muted-foreground">No KB articles written.</p></div>
                            ) : (
                                targetUser.knowledgeBaseArticles.map(kb => (
                                    <div key={kb.id} onClick={() => router.push(`/dashboard/kb/${kb.id}`)} className="p-4 rounded-2xl border border-border bg-card shadow-sm cursor-pointer hover:border-foreground/30 transition-all">
                                        <h3 className="font-semibold text-foreground mb-1">{kb.title}</h3>
                                        <p className="text-sm text-muted-foreground line-clamp-2">{kb.summary || kb.content}</p>
                                    </div>
                                ))
                            )}
                        </div>
                    )}

                    {activeTab === 'proposals' && (
                        <div className="space-y-4">
                            {targetUser.createdProposals.length === 0 && targetUser.assignedProposals.length === 0 ? (
                                <div className="p-12 text-center rounded-2xl border border-border bg-card/50"><p className="text-sm font-bold text-muted-foreground">No proposals directly tied to this user.</p></div>
                            ) : (
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    {targetUser.createdProposals.map(p => (
                                        <div key={p.id} onClick={() => router.push(`/dashboard/proposals`)} className="p-4 rounded-2xl border border-border bg-card shadow-sm cursor-pointer hover:border-foreground/30 transition-all">
                                            <div className="flex justify-between items-start mb-2">
                                                <span className="text-[10px] font-bold uppercase tracking-wider text-blue-500 bg-blue-500/10 px-2 py-0.5 rounded">Created By User</span>
                                                <span className="text-xs text-muted-foreground">{new Date(p.createdAt).toLocaleDateString()}</span>
                                            </div>
                                            <h3 className="font-semibold text-foreground mb-1">{p.title}</h3>
                                            <p className="text-sm text-muted-foreground mb-2 line-clamp-1">{p.description}</p>
                                            <span className="text-xs bg-muted px-2 py-1 rounded-md font-medium">{p.status}</span>
                                        </div>
                                    ))}
                                    {targetUser.assignedProposals.map(p => (
                                        <div key={p.id} onClick={() => router.push(`/dashboard/proposals`)} className="p-4 rounded-2xl border border-border bg-card shadow-sm cursor-pointer hover:border-foreground/30 transition-all">
                                            <div className="flex justify-between items-start mb-2">
                                                <span className="text-[10px] font-bold uppercase tracking-wider text-amber-500 bg-amber-500/10 px-2 py-0.5 rounded">Assigned To User</span>
                                                <span className="text-xs text-muted-foreground">{new Date(p.createdAt).toLocaleDateString()}</span>
                                            </div>
                                            <h3 className="font-semibold text-foreground mb-1">{p.title}</h3>
                                            <p className="text-sm text-muted-foreground mb-2 line-clamp-1">{p.description}</p>
                                            <span className="text-xs bg-muted px-2 py-1 rounded-md font-medium">{p.status}</span>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}

function RoleBadge({ role }) {
    const styles = {
        ADMIN: 'bg-primary/10 text-primary border-primary/20',
        AGENT: 'bg-blue-500/10 text-blue-500 border-blue-500/20',
        USER: 'bg-muted/50 text-muted-foreground border-border'
    };
    return (
        <span className={`px-2 py-0.5 rounded border text-[10px] font-bold uppercase tracking-wider inline-flex items-center justify-center ${styles[role] || styles.USER}`}>
            {role.replace('_', ' ')}
        </span>
    );
}

function StatusIndicator({ status }) {
    const active = status === 'ACTIVE' || status === 'APPROVED';
    return (
        <div className="flex items-center gap-1.5 px-2 py-0.5 rounded bg-card border border-border">
            <div className={`w-1.5 h-1.5 rounded-full ${active ? 'bg-green-500' : status === 'PENDING' ? 'bg-amber-500 animate-pulse' : 'bg-red-500'}`} />
            <span className={`text-[10px] font-bold uppercase tracking-wider ${active ? 'text-green-500' : status === 'PENDING' ? 'text-amber-500' : 'text-red-500'}`}>{status}</span>
        </div>
    );
}

function EmptyRow({ colSpan, message }) {
    return (
        <tr>
            <td colSpan={colSpan}>
                <div className="flex flex-col items-center justify-center p-12 text-center space-y-2">
                    <Activity className="w-6 h-6 text-muted-foreground/30 mb-2" />
                    <p className="text-sm font-bold text-foreground">{message}</p>
                </div>
            </td>
        </tr>
    );
}
