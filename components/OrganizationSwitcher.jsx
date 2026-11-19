"use client";
import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Building2, ChevronDown, Check, Settings2, AlertTriangle, Plus } from 'lucide-react';
import { useChatbot } from '@/contexts/ChatbotContext';

export default function OrganizationSwitcher() {
    const { organizations, selectedOrganization, selectOrganization, allChatbots, loading } = useChatbot();
    const [isOpen, setIsOpen] = useState(false);
    const router = useRouter();

    if (loading) {
        return <div className="h-11 bg-white/5 rounded-xl border border-white/10 animate-pulse" />;
    }

    if (organizations.length === 0) {
        return (
            <Link
                href="/organizations"
                className="w-full px-4 py-3 bg-blue-600/10 hover:bg-blue-600/20 border border-blue-500/30 rounded-xl flex items-center gap-2 text-sm font-medium text-blue-300 transition-colors"
            >
                <Plus className="w-4 h-4" /> Create organization
            </Link>
        );
    }

    const handleSelect = (org) => {
        selectOrganization(org.id);
        setIsOpen(false);
        const firstBot = allChatbots.find(b => b.organizationId === org.id);
        router.push(firstBot ? `/dashboard/${firstBot.id}` : '/');
    };

    return (
        <div className="relative">
            <button
                onClick={() => setIsOpen(!isOpen)}
                className="w-full px-3 py-2.5 bg-white/5 hover:bg-white/10 border border-white/10 rounded-xl flex items-center gap-2.5 transition-colors"
            >
                <Building2 className="w-4 h-4 text-gray-400 flex-none" />
                <div className="flex-1 min-w-0 text-left">
                    <div className="text-[10px] uppercase tracking-wider text-gray-500 leading-none mb-1">Organization</div>
                    <div className="text-sm text-white font-medium truncate">{selectedOrganization?.name || 'Select organization'}</div>
                </div>
                {selectedOrganization && !selectedOrganization.emailConfigured && (
                    <AlertTriangle className="w-4 h-4 text-amber-400 flex-none" title="Email not set up" />
                )}
                <ChevronDown className={`w-4 h-4 text-gray-400 flex-none transition-transform ${isOpen ? 'rotate-180' : ''}`} />
            </button>

            {isOpen && (
                <>
                    <div className="fixed inset-0 z-40" onClick={() => setIsOpen(false)} />
                    <div className="absolute top-full left-0 right-0 mt-2 bg-[#0a0a0a] border border-white/10 rounded-xl shadow-xl z-[100] max-h-80 overflow-y-auto custom-scrollbar">
                        <div className="py-1">
                            {organizations.map(org => (
                                <button
                                    key={org.id}
                                    onClick={() => handleSelect(org)}
                                    className={`w-full px-4 py-2.5 text-left hover:bg-white/5 transition-colors flex items-center gap-2 ${selectedOrganization?.id === org.id ? 'text-blue-400' : 'text-gray-300'}`}
                                >
                                    <div className="flex-1 min-w-0">
                                        <div className="font-medium truncate text-sm">{org.name}</div>
                                        <div className={`text-xs truncate ${org.emailConfigured ? 'text-gray-500' : 'text-amber-400'}`}>
                                            {org.emailConfigured ? org.email : 'Email not set up'}
                                        </div>
                                    </div>
                                    {selectedOrganization?.id === org.id && <Check className="w-4 h-4 flex-none" />}
                                </button>
                            ))}
                        </div>
                        <Link
                            href="/organizations"
                            onClick={() => setIsOpen(false)}
                            className="flex items-center gap-2 px-4 py-3 border-t border-white/10 text-sm text-gray-400 hover:text-white hover:bg-white/5 transition-colors"
                        >
                            <Settings2 className="w-4 h-4" /> Manage organizations
                        </Link>
                    </div>
                </>
            )}
        </div>
    );
}
