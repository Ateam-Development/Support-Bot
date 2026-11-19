"use client";
import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Building2, Mail, Plus, CheckCircle2, AlertTriangle, Loader2, Send, Trash2, ExternalLink, KeyRound, X } from 'lucide-react';
import { toast } from 'sonner';
import Loader from '@/components/Loader';
import { useAuth } from '@/contexts/AuthContext';
import { useChatbot } from '@/contexts/ChatbotContext';

const inputClass = 'w-full bg-white/5 border border-white/10 rounded-xl p-3 text-sm text-white placeholder-gray-600 focus:outline-none focus:border-blue-500/50 transition-colors';

function AppPasswordHelp() {
    return (
        <div className="text-xs text-gray-500 bg-white/[0.03] border border-white/5 rounded-xl p-3 space-y-1">
            <p className="text-gray-400 font-medium flex items-center gap-1.5"><KeyRound className="w-3.5 h-3.5" /> How to get a Google App Password</p>
            <p>1. Turn on 2-Step Verification for the Google account.</p>
            <p>
                2. Open{' '}
                <a href="https://myaccount.google.com/apppasswords" target="_blank" rel="noopener noreferrer" className="text-blue-400 hover:underline inline-flex items-center gap-0.5">
                    myaccount.google.com/apppasswords <ExternalLink className="w-3 h-3" />
                </a>, create one named e.g. "Chatbot", and paste the 16-character code here.
            </p>
        </div>
    );
}

/** Name + mailbox form, used to create an organization or change its email */
function OrganizationForm({ initial, mode, onSubmit, onCancel }) {
    const [name, setName] = useState(initial?.name || '');
    const [email, setEmail] = useState(initial?.email || '');
    const [fromName, setFromName] = useState(initial?.fromName || '');
    const [appPassword, setAppPassword] = useState('');
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');

    const handleSubmit = async (e) => {
        e.preventDefault();
        setSaving(true);
        setError('');
        try {
            await onSubmit({ name, email, fromName: fromName || name, appPassword });
        } catch (err) {
            setError(err.message);
        } finally {
            setSaving(false);
        }
    };

    return (
        <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                    <label className="text-xs font-medium text-gray-400 block mb-2">Organization name</label>
                    <input required maxLength={80} className={inputClass} value={name} onChange={(e) => setName(e.target.value)} placeholder="Acme Corp" />
                </div>
                <div>
                    <label className="text-xs font-medium text-gray-400 block mb-2">Sender name (shown in inbox)</label>
                    <input maxLength={80} className={inputClass} value={fromName} onChange={(e) => setFromName(e.target.value)} placeholder={name || 'Acme Support'} />
                </div>
                <div>
                    <label className="text-xs font-medium text-gray-400 block mb-2">Gmail address</label>
                    <input required type="email" className={inputClass} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="support@acme.com" autoComplete="off" />
                </div>
                <div>
                    <label className="text-xs font-medium text-gray-400 block mb-2">Google App Password</label>
                    <input
                        required={mode === 'create' || email.trim().toLowerCase() !== (initial?.email || '')}
                        type="password"
                        className={inputClass}
                        value={appPassword}
                        onChange={(e) => setAppPassword(e.target.value)}
                        placeholder={mode === 'create' ? 'xxxx xxxx xxxx xxxx' : 'Leave empty to keep the current one'}
                        autoComplete="new-password"
                    />
                </div>
            </div>

            <AppPasswordHelp />

            {error && <div className="text-sm text-red-400 bg-red-500/10 border border-red-500/20 rounded-xl px-4 py-3">{error}</div>}

            <div className="flex justify-end gap-3">
                {onCancel && (
                    <button type="button" onClick={onCancel} className="px-4 py-2 text-sm text-gray-400 hover:text-white transition-colors">Cancel</button>
                )}
                <button
                    type="submit"
                    disabled={saving}
                    className="px-5 py-2.5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-sm font-semibold flex items-center gap-2 disabled:opacity-50 transition-colors"
                >
                    {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                    {saving ? 'Checking Gmail login…' : mode === 'create' ? 'Create organization' : 'Save'}
                </button>
            </div>
        </form>
    );
}

export default function OrganizationsPage() {
    const { user } = useAuth();
    const router = useRouter();
    const { organizations, selectedOrganization, selectOrganization, upsertOrganizationInState, removeOrganizationFromState, loading } = useChatbot();
    const [creating, setCreating] = useState(false);
    const [editingId, setEditingId] = useState(null);
    const [testingId, setTestingId] = useState(null);

    const call = async (url, options = {}) => {
        const token = await user.getIdToken();
        const res = await fetch(url, {
            ...options,
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...options.headers }
        });
        const data = await res.json().catch(() => ({ success: false, message: `Server error (${res.status})` }));
        if (!data.success) throw new Error(data.message || 'Request failed');
        return data.data;
    };

    const handleCreate = async (form) => {
        const org = await call('/api/organizations', { method: 'POST', body: JSON.stringify(form) });
        upsertOrganizationInState(org);
        selectOrganization(org.id);
        setCreating(false);
        toast.success(`${org.name} created. Emails will come from ${org.email}`);
        router.push('/');
    };

    const handleUpdate = async (orgId, form) => {
        const org = await call(`/api/organizations/${orgId}`, { method: 'PATCH', body: JSON.stringify(form) });
        upsertOrganizationInState(org);
        setEditingId(null);
        toast.success('Organization saved');
    };

    const handleTest = async (org) => {
        setTestingId(org.id);
        try {
            const result = await call(`/api/organizations/${org.id}/test-email`, { method: 'POST' });
            toast.success(`Test email sent to ${result.sentTo}`);
        } catch (err) {
            toast.error(err.message);
        } finally {
            setTestingId(null);
        }
    };

    const handleDelete = async (org) => {
        if (!confirm(`Delete "${org.name}"? This cannot be undone.`)) return;
        try {
            await call(`/api/organizations/${org.id}`, { method: 'DELETE' });
            removeOrganizationFromState(org.id);
            toast.success('Organization deleted');
        } catch (err) {
            toast.error(err.message);
        }
    };

    if (loading) {
        return (
            <div className="h-full flex items-center justify-center">
                <Loader />
            </div>
        );
    }

    const showCreate = creating || organizations.length === 0;

    return (
        <div className="p-4 md:p-8 h-full overflow-y-auto custom-scrollbar">
            <header className="flex flex-wrap items-start justify-between gap-4 mb-8">
                <div>
                    <h1 className="text-2xl md:text-3xl font-bold text-white mb-2">Organizations</h1>
                    <p className="text-gray-400 max-w-2xl">
                        Each organization sends every lead alert, live chat notification and booking invite from its own Gmail address.
                        Set up the email first, then create chatbots inside it.
                    </p>
                </div>
                {!showCreate && (
                    <button
                        onClick={() => setCreating(true)}
                        className="flex items-center gap-2 px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-xl transition-colors"
                    >
                        <Plus className="w-4 h-4" /> New organization
                    </button>
                )}
            </header>

            {showCreate && (
                <div className="bg-[#0a0a0a] border border-blue-500/30 rounded-2xl p-6 mb-6">
                    <div className="flex items-center justify-between mb-5">
                        <h2 className="text-lg font-semibold text-white flex items-center gap-2"><Building2 className="w-5 h-5 text-blue-400" /> Create organization</h2>
                        {organizations.length > 0 && (
                            <button onClick={() => setCreating(false)} className="text-gray-500 hover:text-white"><X className="w-5 h-5" /></button>
                        )}
                    </div>
                    <OrganizationForm mode="create" onSubmit={handleCreate} />
                </div>
            )}

            <div className="space-y-4">
                {organizations.map(org => (
                    <div key={org.id} className={`bg-[#0a0a0a] border rounded-2xl p-6 ${selectedOrganization?.id === org.id ? 'border-blue-500/30' : 'border-white/10'}`}>
                        <div className="flex flex-wrap items-start gap-4">
                            <div className="w-11 h-11 rounded-xl bg-blue-600/10 border border-blue-500/20 flex items-center justify-center flex-none">
                                <Building2 className="w-5 h-5 text-blue-400" />
                            </div>
                            <div className="flex-1 min-w-[220px]">
                                <div className="flex items-center gap-2">
                                    <h3 className="text-lg font-semibold text-white">{org.name}</h3>
                                    {selectedOrganization?.id === org.id && <span className="text-[10px] uppercase tracking-wider text-blue-400 bg-blue-500/10 px-2 py-0.5 rounded-full">Current</span>}
                                </div>
                                <div className="text-sm text-gray-500">{org.chatbotCount || 0} chatbot{org.chatbotCount === 1 ? '' : 's'}</div>
                                {org.emailConfigured ? (
                                    <div className="mt-2 flex items-center gap-1.5 text-sm text-green-400">
                                        <CheckCircle2 className="w-4 h-4" /> Sending from <span className="text-white">{org.fromName ? `${org.fromName} <${org.email}>` : org.email}</span>
                                    </div>
                                ) : (
                                    <div className="mt-2 flex items-center gap-1.5 text-sm text-amber-400">
                                        <AlertTriangle className="w-4 h-4" /> Email not set up: no notifications are sent and new chatbots can't be created.
                                    </div>
                                )}
                            </div>
                            <div className="flex flex-wrap gap-2">
                                {selectedOrganization?.id !== org.id && (
                                    <button onClick={() => { selectOrganization(org.id); router.push('/'); }} className="px-3 py-2 text-sm rounded-lg bg-white/5 hover:bg-white/10 text-gray-300 border border-white/10 transition-colors">
                                        Switch to
                                    </button>
                                )}
                                {org.emailConfigured && (
                                    <button onClick={() => handleTest(org)} disabled={testingId === org.id} className="px-3 py-2 text-sm rounded-lg bg-white/5 hover:bg-white/10 text-gray-300 border border-white/10 flex items-center gap-1.5 disabled:opacity-50 transition-colors">
                                        {testingId === org.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} Send test
                                    </button>
                                )}
                                <button
                                    onClick={() => setEditingId(editingId === org.id ? null : org.id)}
                                    className={`px-3 py-2 text-sm rounded-lg border flex items-center gap-1.5 transition-colors ${org.emailConfigured ? 'bg-white/5 hover:bg-white/10 text-gray-300 border-white/10' : 'bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border-amber-500/30'}`}
                                >
                                    <Mail className="w-4 h-4" /> {org.emailConfigured ? 'Edit' : 'Set up email'}
                                </button>
                                {!org.chatbotCount && (
                                    <button onClick={() => handleDelete(org)} title="Delete organization" className="p-2 rounded-lg bg-white/5 hover:bg-red-500/10 text-gray-500 hover:text-red-400 border border-white/10 transition-colors">
                                        <Trash2 className="w-4 h-4" />
                                    </button>
                                )}
                            </div>
                        </div>

                        {editingId === org.id && (
                            <div className="mt-6 pt-6 border-t border-white/5">
                                <OrganizationForm
                                    mode="edit"
                                    initial={org}
                                    onSubmit={(form) => handleUpdate(org.id, form)}
                                    onCancel={() => setEditingId(null)}
                                />
                            </div>
                        )}
                    </div>
                ))}
            </div>
        </div>
    );
}
