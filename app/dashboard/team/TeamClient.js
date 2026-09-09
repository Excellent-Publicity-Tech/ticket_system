'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
    ChevronDown, Check, Users, MailOpen, UserRoundX, Inbox, Download, Search,
    MoreVertical, Link2, ShieldCheck, ShieldOff, Trash2, Copy, Plus, X,
} from 'lucide-react';
import { toast } from 'sonner';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import BulkTeamUpload from '@/components/BulkTeamUpload';
import { DEPARTMENTS, DEPARTMENT_VALUES, getDepartmentLabel, normalizeDepartment } from '@/lib/departments';
import { formatFullName } from '@/lib/user';

export default function TeamClient({ user, initialUsers = [], initialRequests = [] }) {
    const router = useRouter();
    const [activeTab, setActiveTab] = useState('members');
    const [users, setUsers] = useState(initialUsers);
    const [requests, setRequests] = useState(initialRequests);
    const [loading, setLoading] = useState(false);
    const [search, setSearch] = useState('');
    const [inviteEmail, setInviteEmail] = useState('');
    const [inviteRole, setInviteRole] = useState('USER');
    const [roleFilter, setRoleFilter] = useState('ALL');
    const [statusFilter, setStatusFilter] = useState('ALL');
    const [deptFilter, setDeptFilter] = useState('ALL');
    const [showAddUser, setShowAddUser] = useState(false);
    const [addUserLoading, setAddUserLoading] = useState(false);

    useEffect(() => {
        setUsers(initialUsers);
    }, [initialUsers]);

    useEffect(() => {
        setRequests(initialRequests);
    }, [initialRequests]);

    const fetchRequests = async () => {
        try {
            const res = await fetch('/api/access-requests');
            if (res.ok) {
                const data = await res.json();
                setRequests(data);
            }
        } catch (error) {
            console.error("Failed to fetch requests", error);
        }
    };

    const handleInvite = async (e) => {
        e.preventDefault();
        setLoading(true);

        try {
            const emails = inviteEmail.split(',').map(e => e.trim()).filter(Boolean);
            const endpoint = emails.length > 1 ? '/api/admin/bulk-invite' : '/api/admin/invite';
            const body = emails.length > 1 ? { emails, role: inviteRole } : { email: emails[0], role: inviteRole };

            const res = await fetch(endpoint, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body)
            });

            const data = await res.json();
            if (res.ok) {
                const failed = data.results?.failed || [];
                const succeeded = data.results?.successful?.length ?? 1;

                if (failed.length > 0) {
                    toast.error(`Failed for: ${failed.map(f => f.email).join(', ')}`);
                } else {
                    toast.success(`Invitation${emails.length > 1 ? 's' : ''} sent successfully.`);
                    setInviteEmail('');
                }
                // Refresh whenever at least one user was actually created —
                // a partial failure used to leave the new rows off the roster
                // until a manual reload.
                if (succeeded > 0) router.refresh();
            } else {
                toast.error(data.error || 'Failed to send invite.');
            }
        } catch (error) {
            toast.error(error.message || 'An unexpected error occurred.');
        } finally {
            setLoading(false);
        }
    };

    // Quick single-user add from the Fleet Members tab — same invite
    // mechanism as "Provision Access" (creates a PENDING user + emails a
    // setup link), just without switching tabs, and with department
    // set up front so the roster reads correctly right away.
    const handleAddUser = async (form) => {
        setAddUserLoading(true);
        try {
            const res = await fetch('/api/admin/invite', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    email: form.email.trim(),
                    username: form.username.trim() || undefined,
                    role: form.role,
                    department: form.department || undefined,
                }),
            });
            const data = await res.json();
            if (!res.ok) {
                toast.error(data.error || 'Failed to add user.');
                return;
            }
            toast.success('User added — invite email sent.');
            setShowAddUser(false);
            router.refresh();
        } catch (error) {
            toast.error('An unexpected error occurred.');
        } finally {
            setAddUserLoading(false);
        }
    };

    const handleAction = async (id, action, type) => {
        if (!confirm('Are you sure?')) return;
        setLoading(true);
        try {
            let res;
            if (type === 'user-delete') {
                res = await fetch(`/api/admin/users/${id}`, { method: 'DELETE' });
            } else if (type === 'request') {
                res = await fetch(`/api/users/access-requests/${id}`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ action })
                });
            }

            if (res.ok) {
                if (type === 'user-delete') {
                    setUsers(users.filter(u => u.id !== id));
                    toast.success('User revoked successfully.');
                }
                if (type === 'request') {
                    await fetchRequests();
                    toast.success(`Request ${action === 'APPROVE' ? 'approved' : 'denied'} successfully.`);
                    if (action === 'APPROVE') router.refresh(); // Fetch new users list
                }
            } else {
                const data = await res.json();
                toast.error(data.error || 'Operation failed.');
            }
        } catch (error) {
            toast.error('An unexpected error occurred.');
        } finally {
            setLoading(false);
        }
    };

    // Change a user's status (ACTIVE / SUSPENDED / PENDING).
    const handleSetStatus = async (id, nextStatus) => {
        const verb =
            nextStatus === 'ACTIVE' ? 'activate' : nextStatus === 'SUSPENDED' ? 'suspend' : 'set as pending';
        if (!confirm(`Are you sure you want to ${verb} this user?`)) return;
        setLoading(true);
        try {
            const res = await fetch(`/api/admin/users/${id}/status`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ status: nextStatus }),
            });
            const data = await res.json();
            if (!res.ok) {
                toast.error(data.error || 'Could not change status.');
                return;
            }
            setUsers((curr) => curr.map((u) => (u.id === id ? { ...u, status: nextStatus } : u)));
            toast.success(
                nextStatus === 'ACTIVE'
                    ? 'Account activated.'
                    : nextStatus === 'SUSPENDED'
                        ? 'Account suspended.'
                        : 'Status updated.',
            );
        } catch (err) {
            toast.error('Network error while updating status.');
        } finally {
            setLoading(false);
        }
    };

    // Generate a fresh invite + copy the setup link to clipboard for sharing.
    const handleResendInvite = async (id) => {
        setLoading(true);
        try {
            const res = await fetch(`/api/admin/users/${id}/resend-invite`, { method: 'POST' });
            const data = await res.json();
            if (!res.ok) {
                toast.error(data.error || 'Could not generate invite.');
                return;
            }
            // Update row to PENDING locally — the server moved them there.
            setUsers((curr) => curr.map((u) => (u.id === id ? { ...u, status: 'PENDING' } : u)));
            try {
                await navigator.clipboard.writeText(data.inviteLink);
                toast.success('Invite link copied to clipboard. Email sent too.');
            } catch {
                toast.success(`Invite sent. Link: ${data.inviteLink}`);
            }
        } catch (err) {
            toast.error('Network error while sending invite.');
        } finally {
            setLoading(false);
        }
    };

    const filteredUsers = users.filter(u => {
        const query = search.toLowerCase().trim();
        // Match on the same name we display — bulk-imported / invited users
        // often have no `username`, so searching that alone missed them.
        const matchesSearch = !query ||
            formatFullName(u).toLowerCase().includes(query) ||
            u.username?.toLowerCase().includes(query) ||
            u.email?.toLowerCase().includes(query);

        const matchesRole = roleFilter === 'ALL' || u.role === roleFilter;
        const matchesStatus = statusFilter === 'ALL' || u.status === statusFilter;
        // Compare on the normalized slug so legacy values ("Team", "coders")
        // still match the department they now belong to.
        const matchesDept =
            deptFilter === 'ALL' ||
            (deptFilter === 'NONE'
                ? !u.department
                : normalizeDepartment(u.department) === deptFilter);

        return matchesSearch && matchesRole && matchesStatus && matchesDept;
    });

    const isFiltersActive =
        search || roleFilter !== 'ALL' || statusFilter !== 'ALL' || deptFilter !== 'ALL';

    const clearAllFilters = () => {
        setSearch('');
        setRoleFilter('ALL');
        setStatusFilter('ALL');
        setDeptFilter('ALL');
    };

    const deptFilterLabel =
        deptFilter === 'NONE' ? 'Not set' : getDepartmentLabel(deptFilter) || deptFilter;

    const handleExport = async () => {
        // Hit the server-side endpoint so the CSV roundtrips with the
        // /api/team/bulk importer — same columns, including Phone /
        // Department / Location / Linked Device PIDs.
        try {
            const res = await fetch('/api/team/export');
            if (!res.ok) throw new Error('Export failed');
            const blob = await res.blob();
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `team-export-${new Date().toISOString().split('T')[0]}.csv`;
            a.click();
            URL.revokeObjectURL(url);
            toast.success('Team data exported.');
        } catch (err) {
            toast.error(err.message || 'Could not export.');
        }
    };

    return (
        <div className="min-h-screen bg-background text-foreground font-sans selection:bg-primary/10 no-scrollbar transition-colors duration-300">
            <div className="max-w-7xl mx-auto space-y-10 animate-in fade-in duration-700 pb-16">
                {/* Header */}
                <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-8 pt-8">
                    <div className="space-y-1">
                        <div className="flex items-center gap-3 mb-2">
                            <div className="w-8 h-8 rounded-full bg-primary/10 border border-border flex items-center justify-center text-[10px] font-bold text-primary">
                                {user?.username?.[0]?.toUpperCase() || 'U'}
                            </div>
                            <span className="text-xs font-medium text-muted-foreground uppercase tracking-widest">{user?.role} Workspace</span>
                        </div>
                        <h1 className="text-4xl md:text-5xl font-bold tracking-tighter text-foreground">Team Management</h1>
                    </div>
                    {activeTab === 'members' && (
                        <div className="flex flex-wrap items-center gap-3">
                            <button
                                onClick={() => setShowAddUser(true)}
                                className="h-10 px-5 bg-primary text-primary-foreground rounded-full text-sm font-semibold hover:opacity-90 transition-all flex items-center gap-2 shadow-lg shadow-black/5 active:scale-95 whitespace-nowrap"
                            >
                                <Plus className="w-4 h-4" />
                                Add User
                            </button>
                            <BulkTeamUpload />
                            <button
                                onClick={handleExport}
                                className="h-10 px-5 bg-foreground text-background rounded-full text-sm font-semibold hover:opacity-90 transition-all flex items-center gap-2 shadow-lg shadow-black/5 active:scale-95 whitespace-nowrap"
                            >
                                <Download className="w-4 h-4" />
                                Export
                            </button>
                        </div>
                    )}
                </div>

                {/* Tabs */}
                <div className="flex items-center gap-8 border-b border-border pb-px">
                    {[
                        { id: 'members', label: 'Fleet Members' },
                        { id: 'invite', label: 'Provision Access' },
                        { id: 'requests', label: 'Entrance Requests', count: requests.length }
                    ].map((tab) => (
                        <button
                            key={tab.id}
                            onClick={() => setActiveTab(tab.id)}
                            className={`pb-4 text-sm font-medium transition-all relative flex items-center gap-2 ${activeTab === tab.id ? 'text-foreground' : 'text-muted-foreground hover:text-foreground'}`}
                        >
                            {tab.label}
                            {tab.count > 0 && (
                                <span className="px-1.5 py-0.5 rounded-full bg-blue-500/10 text-blue-500 text-[10px] font-bold">
                                    {tab.count}
                                </span>
                            )}
                            {activeTab === tab.id && (
                                <div className="absolute bottom-0 left-0 right-0 h-[2px] bg-foreground rounded-full animate-in fade-in slide-in-from-bottom-1 duration-300" />
                            )}
                        </button>
                    ))}
                </div>

                {/* Dynamic Views */}
                <div className="animate-in fade-in slide-in-from-bottom-4 duration-500">
                    {activeTab === 'members' && (
                        <div className="space-y-6">
                            <div className="flex flex-col gap-4">
                                <div className="relative group max-w-md">
                                    <input
                                        type="text"
                                        placeholder="Search by username or email..."
                                        className="w-full h-11 bg-card border border-border rounded-xl px-11 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-foreground/30 transition-all shadow-sm"
                                        value={search}
                                        onChange={(e) => setSearch(e.target.value)}
                                    />
                                    <div className="absolute inset-y-0 left-4 flex items-center pointer-events-none text-muted-foreground/50">
                                        <Search className="w-4 h-4" />
                                    </div>
                                </div>

                                {isFiltersActive && (
                                    <div className="flex items-center gap-3">
                                        <span className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Filters:</span>
                                        <div className="flex flex-wrap gap-2">
                                            {search && <FilterTag label={`Search: ${search}`} onClear={() => setSearch('')} />}
                                            {roleFilter !== 'ALL' && <FilterTag label={`Role: ${roleFilter}`} onClear={() => setRoleFilter('ALL')} />}
                                            {statusFilter !== 'ALL' && <FilterTag label={`Status: ${statusFilter}`} onClear={() => setStatusFilter('ALL')} />}
                                            {deptFilter !== 'ALL' && <FilterTag label={`Department: ${deptFilterLabel}`} onClear={() => setDeptFilter('ALL')} />}
                                        </div>
                                        <button
                                            onClick={clearAllFilters}
                                            className="text-xs font-bold text-primary hover:text-primary/80 transition-colors ml-2"
                                        >
                                            Clear All
                                        </button>
                                    </div>
                                )}
                            </div>

                            <div className="rounded-2xl border border-border bg-card/50 overflow-hidden shadow-sm">
                                <table className="w-full text-left border-collapse">
                                    <thead>
                                        <tr className="border-b border-border bg-muted/30">
                                            <th className="px-6 py-4 text-xs font-bold text-muted-foreground uppercase tracking-wider">Personnel</th>
                                            <th className="px-6 py-4">
                                                <HeaderFilter
                                                    label="Department"
                                                    value={deptFilter}
                                                    onChange={setDeptFilter}
                                                    options={[...DEPARTMENT_VALUES, 'NONE']}
                                                    optionLabel={(v) => (v === 'NONE' ? 'Not set' : getDepartmentLabel(v))}
                                                />
                                            </th>
                                            <th className="px-6 py-4">
                                                <HeaderFilter
                                                    label="Role"
                                                    value={roleFilter}
                                                    onChange={setRoleFilter}
                                                    options={['ADMIN', 'AGENT', 'USER']}
                                                />
                                            </th>
                                            <th className="px-6 py-4">
                                                <HeaderFilter
                                                    label="Status"
                                                    value={statusFilter}
                                                    onChange={setStatusFilter}
                                                    options={['ACTIVE', 'PENDING', 'SUSPENDED']}
                                                />
                                            </th>
                                            <th className="px-6 py-4 text-xs font-bold text-muted-foreground uppercase tracking-wider text-right">Actions</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-border/50">
                                        {filteredUsers.length === 0 ? (
                                            <tr>
                                                <td colSpan="5">
                                                    <div className="flex flex-col items-center justify-center p-12 text-center space-y-4">
                                                        <div className="w-12 h-12 rounded-full bg-muted/50 flex items-center justify-center">
                                                            <UserRoundX className="w-6 h-6 text-muted-foreground/50" />
                                                        </div>
                                                        <div className="space-y-1">
                                                            <p className="text-sm font-bold text-foreground">No personnel found</p>
                                                            <p className="text-xs text-muted-foreground">We couldn&apos;t find any team members matching your specific criteria.</p>
                                                        </div>
                                                        {isFiltersActive ? (
                                                            <button
                                                                onClick={clearAllFilters}
                                                                className="h-9 px-4 rounded-full bg-primary/10 text-primary text-xs font-bold hover:bg-primary/20 transition-all"
                                                            >
                                                                Clear Filters
                                                            </button>
                                                        ) : (
                                                            <button
                                                                onClick={() => setActiveTab('invite')}
                                                                className="h-9 px-4 rounded-full bg-primary/10 text-primary text-xs font-bold hover:bg-primary/20 transition-all"
                                                            >
                                                                Provision Access
                                                            </button>
                                                        )}
                                                    </div>
                                                </td>
                                            </tr>
                                        ) : (
                                            filteredUsers.map(u => {
                                                const displayName = formatFullName(u);
                                                return (
                                                <tr key={u.id} className="hover:bg-muted/20 transition-colors group">
                                                    <td className="px-6 py-4">
                                                        <div className="flex items-center gap-3">
                                                            <div className="w-8 h-8 rounded-full bg-primary/10 border border-border flex items-center justify-center text-[10px] font-bold text-primary transition-transform group-hover:scale-110">
                                                                {displayName[0]?.toUpperCase() || 'U'}
                                                            </div>
                                                            <div>
                                                                <p className="text-sm font-semibold text-foreground">{displayName}</p>
                                                                <p className="text-xs text-muted-foreground">{u.email}</p>
                                                            </div>
                                                        </div>
                                                    </td>
                                                    <td className="px-6 py-4">
                                                        {u.department ? (
                                                            <span className="text-xs font-medium bg-muted/60 border border-border px-2.5 py-0.5 rounded-full text-foreground whitespace-nowrap">
                                                                {getDepartmentLabel(u.department)}
                                                            </span>
                                                        ) : (
                                                            <span className="text-[10px] text-muted-foreground/50 italic">—</span>
                                                        )}
                                                    </td>
                                                    <td className="px-6 py-4"><RoleBadge role={u.role} /></td>
                                                    <td className="px-6 py-4"><StatusIndicator status={u.status} /></td>
                                                    <td className="px-6 py-4 text-right">
                                                        <div className="flex items-center justify-end gap-2">
                                                            <Link
                                                                href={`/dashboard/team/${u.id}`}
                                                                className="h-8 px-3 rounded-lg bg-blue-500/10 text-blue-500 text-[10px] flex items-center justify-center font-bold uppercase tracking-wider border border-blue-500/20 opacity-0 group-hover:opacity-100 hover:bg-blue-500 hover:text-white transition-all active:scale-95"
                                                            >
                                                                Profile
                                                            </Link>
                                                            <UserRowActions
                                                                u={u}
                                                                isSelf={u.id === user?.id}
                                                                disabled={loading}
                                                                onSetStatus={handleSetStatus}
                                                                onResend={handleResendInvite}
                                                                onDelete={() => handleAction(u.id, null, 'user-delete')}
                                                            />
                                                        </div>
                                                    </td>
                                                </tr>
                                                );
                                            })
                                        )}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    )}

                    {activeTab === 'invite' && (
                        <div className="max-w-xl py-8">
                            <div className="rounded-2xl p-8 space-y-8">
                                <div className="space-y-1">
                                    <h2 className="text-xl font-bold text-foreground tracking-tight">Provision Access</h2>
                                    <p className="text-sm text-muted-foreground">Issue operational access to new team members.</p>
                                </div>

                                <form onSubmit={handleInvite} className="space-y-6">
                                    <div className="space-y-3">
                                        <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Email Addresses</label>
                                        <textarea
                                            placeholder="alias.one@example.com, alias.two@example.com"
                                            className="w-full bg-card border border-border rounded-xl p-4 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-foreground/30 transition-all h-24"
                                            value={inviteEmail}
                                            onChange={(e) => setInviteEmail(e.target.value)}
                                            required
                                        />
                                        <p className="text-[11px] text-muted-foreground">Separate multiple emails using commas.</p>
                                    </div>

                                    <div className="space-y-4">
                                        <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Assigned Role</label>
                                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                                            {[
                                                { id: 'USER', label: 'USER', desc: 'Standard access' },
                                                { id: 'AGENT', label: 'AGENT', desc: 'Manage tickets' },
                                                { id: 'ADMIN', label: 'ADMIN', desc: 'Full control' }
                                            ].map(r => (
                                                <button
                                                    key={r.id} type="button"
                                                    onClick={() => setInviteRole(r.id)}
                                                    className={`p-4 text-left rounded-xl border transition-all flex flex-col justify-between h-full min-h-[100px] ${inviteRole === r.id ? 'bg-primary/5 border-primary shadow-sm' : 'bg-card border-border hover:border-foreground/20'}`}
                                                >
                                                    <div>
                                                        <span className={`block font-bold text-sm ${inviteRole === r.id ? 'text-primary' : 'text-foreground'}`}>{r.label}</span>
                                                        <span className="text-xs text-muted-foreground mt-2 block">{r.desc}</span>
                                                    </div>
                                                    <div className={`mt-3 w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${inviteRole === r.id ? 'border-primary' : 'border-muted-foreground/30'}`}>
                                                        {inviteRole === r.id && <div className="w-2 h-2 rounded-full bg-primary" />}
                                                    </div>
                                                </button>
                                            ))}
                                        </div>
                                    </div>

                                    <button
                                        type="submit"
                                        disabled={loading || !inviteEmail}
                                        className="w-full h-11 bg-foreground text-background rounded-full text-sm font-semibold hover:opacity-90 transition-all flex items-center justify-center gap-2 active:scale-[0.98] disabled:opacity-50 mt-4"
                                    >
                                        {loading ? 'Transmitting...' : 'Dispatch Invitations'}
                                        <span className="opacity-40">→</span>
                                    </button>
                                </form>
                            </div>
                        </div>
                    )}

                    {activeTab === 'requests' && (
                        <div className="rounded-2xl border border-border bg-card/50 overflow-hidden shadow-sm">
                            <table className="w-full text-left border-collapse">
                                <thead className="border-b border-border bg-muted/30">
                                    <tr>
                                        <th className="px-6 py-4 text-xs font-bold text-muted-foreground uppercase tracking-wider">Requester</th>
                                        <th className="px-6 py-4 text-xs font-bold text-muted-foreground uppercase tracking-wider">Department</th>
                                        <th className="px-6 py-4 text-xs font-bold text-muted-foreground uppercase tracking-wider">Status</th>
                                        <th className="px-6 py-4 text-xs font-bold text-muted-foreground uppercase tracking-wider text-right">Actions</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-border/50">
                                    {requests.length === 0 ? (
                                        <tr>
                                            <td colSpan="4">
                                                <div className="flex flex-col items-center justify-center p-12 text-center space-y-4">
                                                    <div className="w-12 h-12 rounded-full bg-muted/50 flex items-center justify-center">
                                                        <Inbox className="w-6 h-6 text-muted-foreground/50" />
                                                    </div>
                                                    <div className="space-y-1">
                                                        <p className="text-sm font-bold text-foreground">No pending requests</p>
                                                        <p className="text-xs text-muted-foreground">All infrastructure access vectors are currently clear.</p>
                                                    </div>
                                                </div>
                                            </td>
                                        </tr>
                                    ) : (
                                        requests.map(req => (
                                            <tr key={req.id} className="hover:bg-muted/20 transition-colors">
                                                <td className="px-6 py-4">
                                                    <p className="text-sm font-semibold text-foreground">{req.name}</p>
                                                    <p className="text-xs text-muted-foreground">{req.email}</p>
                                                </td>
                                                <td className="px-6 py-4">
                                                    <span className="text-xs font-medium bg-card px-2.5 py-1 rounded-md border border-border">
                                                        {req.department}
                                                    </span>
                                                </td>
                                                <td className="px-6 py-4"><StatusIndicator status={req.status} /></td>
                                                <td className="px-6 py-4 text-right">
                                                    {req.status === 'PENDING' && (
                                                        <div className="flex items-center justify-end gap-2">
                                                            <ActionBtn label="Grant" color="green" onClick={() => handleAction(req.id, 'APPROVE', 'request')} />
                                                            <ActionBtn label="Deny" color="red" onClick={() => handleAction(req.id, 'REJECT', 'request')} />
                                                        </div>
                                                    )}
                                                </td>
                                            </tr>
                                        ))
                                    )}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
            </div>

            {showAddUser && (
                <AddUserModal
                    loading={addUserLoading}
                    onClose={() => setShowAddUser(false)}
                    onSubmit={handleAddUser}
                />
            )}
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
        <div className="flex items-center gap-2">
            <div className={`w-1.5 h-1.5 rounded-full ${active ? 'bg-green-500' : status === 'PENDING' ? 'bg-amber-500 animate-pulse' : 'bg-red-500'}`} />
            <span className={`text-[10px] font-bold uppercase tracking-wider ${active ? 'text-green-500' : status === 'PENDING' ? 'text-amber-500' : 'text-red-500'}`}>{status}</span>
        </div>
    );
}

/**
 * Per-row actions menu shown on hover.
 *   - Activate         → ACTIVE      (visible unless user is already ACTIVE)
 *   - Suspend          → SUSPENDED   (visible unless user is already SUSPENDED or is self)
 *   - Resend / Share   → fresh invite token + copy setup link to clipboard
 *   - Delete           → existing destructive action
 */
function UserRowActions({ u, isSelf, disabled, onSetStatus, onResend, onDelete }) {
    return (
        <DropdownMenu.Root>
            <DropdownMenu.Trigger asChild>
                <button
                    type="button"
                    disabled={disabled}
                    aria-label="More actions"
                    className="h-8 w-8 rounded-lg border border-border bg-card text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-all flex items-center justify-center opacity-0 group-hover:opacity-100 focus:opacity-100 active:scale-95 disabled:opacity-30"
                >
                    <MoreVertical className="w-4 h-4" />
                </button>
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
                <DropdownMenu.Content
                    align="end"
                    sideOffset={6}
                    className="min-w-[220px] rounded-xl border border-border bg-card shadow-2xl p-1 animate-in fade-in slide-in-from-top-2 z-50"
                >
                    {/* Resend / share invite — most useful for PENDING + SUSPENDED */}
                    <DropdownMenu.Item
                        onSelect={() => onResend(u.id)}
                        className="flex items-center gap-2.5 px-3 py-2 text-sm text-foreground rounded-md cursor-pointer outline-none hover:bg-muted/60 data-[highlighted]:bg-muted/60"
                    >
                        <Link2 className="w-3.5 h-3.5 text-blue-500" />
                        <span className="flex-1">Resend &amp; copy invite link</span>
                        <Copy className="w-3 h-3 text-muted-foreground" />
                    </DropdownMenu.Item>

                    <DropdownMenu.Separator className="h-px bg-border/50 my-1 mx-2" />

                    {/* Activate */}
                    {u.status !== 'ACTIVE' && (
                        <DropdownMenu.Item
                            onSelect={() => onSetStatus(u.id, 'ACTIVE')}
                            className="flex items-center gap-2.5 px-3 py-2 text-sm text-foreground rounded-md cursor-pointer outline-none hover:bg-muted/60 data-[highlighted]:bg-muted/60"
                        >
                            <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                            Activate account
                        </DropdownMenu.Item>
                    )}

                    {/* Suspend — never on self */}
                    {!isSelf && u.status !== 'SUSPENDED' && (
                        <DropdownMenu.Item
                            onSelect={() => onSetStatus(u.id, 'SUSPENDED')}
                            className="flex items-center gap-2.5 px-3 py-2 text-sm text-amber-600 dark:text-amber-400 rounded-md cursor-pointer outline-none hover:bg-amber-500/10 data-[highlighted]:bg-amber-500/10"
                        >
                            <ShieldOff className="w-3.5 h-3.5" />
                            Suspend account
                        </DropdownMenu.Item>
                    )}

                    {!isSelf && (
                        <>
                            <DropdownMenu.Separator className="h-px bg-border/50 my-1 mx-2" />
                            <DropdownMenu.Item
                                onSelect={onDelete}
                                className="flex items-center gap-2.5 px-3 py-2 text-sm text-red-600 dark:text-red-400 rounded-md cursor-pointer outline-none hover:bg-red-500/10 data-[highlighted]:bg-red-500/10"
                            >
                                <Trash2 className="w-3.5 h-3.5" />
                                Delete user
                            </DropdownMenu.Item>
                        </>
                    )}
                </DropdownMenu.Content>
            </DropdownMenu.Portal>
        </DropdownMenu.Root>
    );
}

function ActionBtn({ label, color, onClick }) {
    const colors = {
        green: 'bg-green-500/10 text-green-500 border-green-500/20 hover:bg-green-500 hover:text-white',
        red: 'bg-red-500/10 text-red-500 border-red-500/20 hover:bg-red-500 hover:text-white'
    };
    return (
        <button onClick={onClick} className={`h-8 px-3 rounded-lg text-[10px] font-bold uppercase tracking-wider border transition-all active:scale-95 ${colors[color]}`}>
            {label}
        </button>
    );
}

function HeaderFilter({ label, value, onChange, options, optionLabel }) {
    const render = optionLabel || ((v) => v.replace('_', ' '));
    const selectedLabel = value === 'ALL' ? label : render(value);

    return (
        <DropdownMenu.Root>
            <DropdownMenu.Trigger asChild>
                <button
                    type="button"
                    className="flex items-center gap-1.5 group/filter transition-colors text-muted-foreground hover:text-foreground data-[state=open]:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
                >
                    <span className="text-xs font-bold uppercase tracking-wider">{selectedLabel}</span>
                    <ChevronDown className="w-3 h-3 transition-transform duration-300 group-data-[state=open]/filter:rotate-180 text-muted-foreground group-hover/filter:text-foreground" />
                    {value !== 'ALL' && (
                        <div className="absolute -top-1 -right-2 w-1.5 h-1.5 bg-primary rounded-full shadow-sm" />
                    )}
                </button>
            </DropdownMenu.Trigger>

            <DropdownMenu.Portal>
                <DropdownMenu.Content
                    className="min-w-[180px] max-h-[320px] overflow-y-auto bg-card border border-border/50 rounded-xl shadow-lg p-1.5 z-50 animate-in fade-in zoom-in-95 data-[state=closed]:animate-out data-[state=closed]:fade-out data-[state=closed]:zoom-out-95"
                    sideOffset={8}
                    align="start"
                >
                    <DropdownMenu.Item
                        onClick={() => onChange('ALL')}
                        className={`w-full text-left px-3 py-2 rounded-lg text-[11px] font-semibold flex items-center justify-between transition-all cursor-pointer outline-none ${value === 'ALL' ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground'}`}
                    >
                        <span>{label} (ALL)</span>
                        {value === 'ALL' && <Check className="w-3 h-3" />}
                    </DropdownMenu.Item>

                    <DropdownMenu.Separator className="h-px bg-border/50 my-1 mx-2" />

                    {options.map(opt => (
                        <DropdownMenu.Item
                            key={opt}
                            onClick={() => onChange(opt)}
                            className={`w-full text-left px-3 py-2 rounded-lg text-[11px] font-semibold flex items-center justify-between transition-all cursor-pointer outline-none group ${value === opt ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground'}`}
                        >
                            <span>{render(opt)}</span>
                            {value === opt && <Check className="w-3 h-3" />}
                        </DropdownMenu.Item>
                    ))}
                </DropdownMenu.Content>
            </DropdownMenu.Portal>
        </DropdownMenu.Root>
    );
}

function FilterTag({ label, onClear }) {
    return (
        <div className="flex items-center gap-1.5 px-2 py-1 bg-muted/30 border border-border rounded-md text-[10px] font-semibold text-muted-foreground">
            <span>{label}</span>
            <button onClick={onClear} className="hover:text-foreground transition-colors focus:outline-none focus:ring-1 focus:ring-ring rounded-full p-0.5" type="button">✕</button>
        </div>
    );
}

/**
 * Quick "Add User" modal on the Fleet Members tab. Creates a PENDING user
 * and emails a setup link — same mechanism as the "Provision Access" tab,
 * just reachable in one click without leaving the roster view.
 */
function AddUserModal({ loading, onClose, onSubmit }) {
    const [email, setEmail] = useState('');
    const [username, setUsername] = useState('');
    const [role, setRole] = useState('USER');
    const [department, setDepartment] = useState('');

    const handleSubmit = (e) => {
        e.preventDefault();
        if (!email.trim()) return;
        onSubmit({ email, username, role, department });
    };

    return (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200"
            onClick={onClose}
        >
            <div
                className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-2xl animate-in zoom-in-95 duration-200"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="flex items-start justify-between mb-6">
                    <div className="space-y-1">
                        <h2 className="text-lg font-bold text-foreground tracking-tight">Add User</h2>
                        <p className="text-xs text-muted-foreground">Creates the account and emails a setup link.</p>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="h-8 w-8 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-all"
                        aria-label="Close"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>

                <form onSubmit={handleSubmit} className="space-y-5">
                    <div className="space-y-2">
                        <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Email</label>
                        <input
                            type="email"
                            required
                            autoFocus
                            placeholder="name@excellentpublicity.com"
                            className="w-full h-11 bg-background border border-border rounded-xl px-4 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-foreground/30 transition-all"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                        />
                    </div>

                    <div className="space-y-2">
                        <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Username <span className="normal-case font-normal text-muted-foreground/70">— optional</span></label>
                        <input
                            type="text"
                            placeholder="e.g. karan.sharma"
                            className="w-full h-11 bg-background border border-border rounded-xl px-4 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-foreground/30 transition-all"
                            value={username}
                            onChange={(e) => setUsername(e.target.value)}
                        />
                    </div>

                    <div className="space-y-2">
                        <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Department <span className="normal-case font-normal text-muted-foreground/70">— optional</span></label>
                        <select
                            className="w-full h-11 bg-background border border-border rounded-xl px-4 text-sm text-foreground focus:outline-none focus:border-foreground/30 transition-all"
                            value={department}
                            onChange={(e) => setDepartment(e.target.value)}
                        >
                            <option value="">—</option>
                            {DEPARTMENTS.map((d) => (
                                <option key={d.value} value={d.value}>{d.label}</option>
                            ))}
                        </select>
                    </div>

                    <div className="space-y-3">
                        <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Role</label>
                        <div className="grid grid-cols-3 gap-2">
                            {['USER', 'AGENT', 'ADMIN'].map((r) => (
                                <button
                                    key={r}
                                    type="button"
                                    onClick={() => setRole(r)}
                                    className={`h-10 rounded-xl border text-xs font-bold transition-all ${role === r ? 'bg-primary/5 border-primary text-primary' : 'bg-background border-border text-muted-foreground hover:border-foreground/20'}`}
                                >
                                    {r}
                                </button>
                            ))}
                        </div>
                    </div>

                    <div className="flex items-center gap-3 pt-2">
                        <button
                            type="button"
                            onClick={onClose}
                            className="flex-1 h-11 rounded-full border border-border text-sm font-semibold text-foreground hover:bg-muted/60 transition-all"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            disabled={loading || !email.trim()}
                            className="flex-1 h-11 bg-foreground text-background rounded-full text-sm font-semibold hover:opacity-90 transition-all disabled:opacity-50 flex items-center justify-center gap-2"
                        >
                            {loading ? 'Adding…' : 'Add User'}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
}
