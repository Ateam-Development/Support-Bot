'use client';

import React, { createContext, useContext, useState, useEffect, useMemo } from 'react';
import { chatbotAPI } from '../lib/api';
import { useAuth } from './AuthContext';
import { usePathname } from 'next/navigation';

const ChatbotContext = createContext();
const ORG_STORAGE_KEY = 'selected_organization_id';

const readStoredOrg = () => {
    try { return localStorage.getItem(ORG_STORAGE_KEY); } catch { return null; }
};
const storeOrg = (id) => {
    try { localStorage.setItem(ORG_STORAGE_KEY, id); } catch { /* storage unavailable */ }
};

export function ChatbotProvider({ children }) {
    const [allChatbots, setAllChatbots] = useState([]);
    const [organizations, setOrganizations] = useState([]);
    const [selectedOrganizationId, setSelectedOrganizationId] = useState(null);
    const [selectedChatbot, setSelectedChatbot] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);

    const { user, loading: authLoading } = useAuth();
    const pathname = usePathname();

    const selectedOrganization = organizations.find(o => o.id === selectedOrganizationId) || null;

    // Only the selected organization's bots are shown across the dashboard
    const chatbots = useMemo(
        () => allChatbots.filter(b => b.organizationId === selectedOrganizationId),
        [allChatbots, selectedOrganizationId]
    );

    useEffect(() => {
        if (!authLoading && user) {
            loadAll();
        } else if (!authLoading && !user) {
            setAllChatbots([]);
            setOrganizations([]);
            setSelectedChatbot(null);
            setLoading(false);
        }
    }, [user, authLoading]);

    // Keep the selected chatbot (and its organization) in sync with the URL
    useEffect(() => {
        if (!allChatbots.length || !pathname) return;

        const segments = pathname.split('/').filter(Boolean);
        if (segments.length >= 2) {
            const matchingBot = allChatbots.find(b => b.id === segments[1]);
            if (matchingBot) {
                if (selectedChatbot?.id !== matchingBot.id) setSelectedChatbot(matchingBot);
                if (matchingBot.organizationId !== selectedOrganizationId) {
                    setSelectedOrganizationId(matchingBot.organizationId);
                    storeOrg(matchingBot.organizationId);
                }
                return;
            }
        }

        if (!selectedChatbot || selectedChatbot.organizationId !== selectedOrganizationId) {
            setSelectedChatbot(chatbots[0] || null);
        }
    }, [pathname, allChatbots, chatbots, selectedChatbot, selectedOrganizationId]);

    const authHeaders = async () => ({ Authorization: `Bearer ${await user.getIdToken()}` });

    // Organizations first: that request also moves pre-organization bots into a default one
    const loadOrganizations = async () => {
        const res = await fetch('/api/organizations', { headers: await authHeaders() });
        const data = await res.json();
        if (!data.success) throw new Error(data.message || 'Failed to load organizations');
        setOrganizations(data.data);
        return data.data;
    };

    const loadAll = async () => {
        try {
            setLoading(true);
            setError(null);

            const orgs = await loadOrganizations();
            const token = await user.getIdToken();
            const response = await chatbotAPI.list(token);
            const bots = response.success && response.data ? response.data : [];
            setAllChatbots(bots);

            const segments = (pathname || '').split('/').filter(Boolean);
            const urlBot = segments.length >= 2 ? bots.find(b => b.id === segments[1]) : null;
            const stored = readStoredOrg();
            const orgId = urlBot?.organizationId
                || (orgs.some(o => o.id === stored) ? stored : null)
                || orgs[0]?.id
                || null;

            setSelectedOrganizationId(orgId);
            if (orgId) storeOrg(orgId);
            setSelectedChatbot(urlBot || bots.find(b => b.organizationId === orgId) || null);
        } catch (err) {
            console.error('Error loading organizations/chatbots:', err);
            setError(err.message);
        } finally {
            setLoading(false);
        }
    };

    const selectOrganization = (orgId) => {
        setSelectedOrganizationId(orgId);
        storeOrg(orgId);
        setSelectedChatbot(allChatbots.find(b => b.organizationId === orgId) || null);
    };

    const upsertOrganizationInState = (org) => {
        if (!org) return;
        setOrganizations(prev => prev.some(o => o.id === org.id)
            ? prev.map(o => o.id === org.id ? { ...o, ...org } : o)
            : [...prev, org]);
    };

    const removeOrganizationFromState = (orgId) => {
        setOrganizations(prev => {
            const remaining = prev.filter(o => o.id !== orgId);
            if (selectedOrganizationId === orgId) {
                const next = remaining[0]?.id || null;
                setSelectedOrganizationId(next);
                if (next) storeOrg(next);
            }
            return remaining;
        });
    };

    // Create new chatbot in the selected organization
    const createChatbot = async (chatbotData) => {
        const token = await user.getIdToken();
        const response = await chatbotAPI.create({ ...chatbotData, organizationId: selectedOrganizationId }, token);

        if (response.success && response.data) {
            addChatbotToState(response.data);
            return response.data;
        }
    };

    const addChatbotToState = (newChatbot) => {
        if (!newChatbot) return;
        setAllChatbots(prev => [newChatbot, ...prev.filter(b => b.id !== newChatbot.id)]);
        setOrganizations(prev => prev.map(o => o.id === newChatbot.organizationId ? { ...o, chatbotCount: (o.chatbotCount || 0) + 1 } : o));
        setSelectedChatbot(newChatbot);
    };

    // Update chatbot
    const updateChatbot = async (chatbotId, updates) => {
        try {
            const token = await user.getIdToken();
            const response = await chatbotAPI.update(chatbotId, updates, token);

            if (response.success && response.data) {
                const updatedChatbot = response.data;
                setAllChatbots(prev => prev.map(bot => bot.id === chatbotId ? updatedChatbot : bot));
                if (selectedChatbot?.id === chatbotId) setSelectedChatbot(updatedChatbot);
                return updatedChatbot;
            }
        } catch (err) {
            console.error('Error updating chatbot:', err);
            throw err;
        }
    };

    // Delete chatbot
    const deleteChatbot = async (chatbotId) => {
        try {
            const token = await user.getIdToken();
            await chatbotAPI.delete(chatbotId, token);

            const deleted = allChatbots.find(b => b.id === chatbotId);
            setAllChatbots(prev => prev.filter(bot => bot.id !== chatbotId));
            if (deleted) {
                setOrganizations(prev => prev.map(o => o.id === deleted.organizationId ? { ...o, chatbotCount: Math.max(0, (o.chatbotCount || 1) - 1) } : o));
            }
            if (selectedChatbot?.id === chatbotId) {
                setSelectedChatbot(chatbots.find(bot => bot.id !== chatbotId) || null);
            }
        } catch (err) {
            console.error('Error deleting chatbot:', err);
            throw err;
        }
    };

    const selectChatbot = (chatbot) => {
        setSelectedChatbot(chatbot);
    };

    const value = {
        chatbots,
        allChatbots,
        organizations,
        selectedOrganization,
        selectOrganization,
        loadOrganizations,
        upsertOrganizationInState,
        removeOrganizationFromState,
        selectedChatbot,
        loading,
        error,
        loadChatbots: loadAll,
        createChatbot,
        addChatbotToState,
        updateChatbot,
        deleteChatbot,
        selectChatbot
    };

    return (
        <ChatbotContext.Provider value={value}>
            {children}
        </ChatbotContext.Provider>
    );
}

export function useChatbot() {
    const context = useContext(ChatbotContext);

    if (!context) {
        throw new Error('useChatbot must be used within a ChatbotProvider');
    }

    return context;
}
