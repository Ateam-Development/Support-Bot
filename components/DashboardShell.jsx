"use client";
import React, { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Menu } from 'lucide-react';
import Sidebar from '@/components/Sidebar';
import AnimatedLogo from '@/components/AnimatedLogo';
import { useChatbot } from '@/contexts/ChatbotContext';

/**
 * Sidebar + main area. On phones the sidebar becomes a drawer opened from a top bar.
 */
export default function DashboardShell({ children }) {
    const [menuOpen, setMenuOpen] = useState(false);
    const pathname = usePathname();
    const { selectedChatbot, selectedOrganization } = useChatbot();

    // Close the drawer after navigating
    useEffect(() => { setMenuOpen(false); }, [pathname]);

    return (
        <>
            {menuOpen && (
                <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-40 md:hidden" onClick={() => setMenuOpen(false)} />
            )}
            <Sidebar mobileOpen={menuOpen} onClose={() => setMenuOpen(false)} />

            <main className="flex-1 min-w-0 h-[100dvh] md:h-screen overflow-hidden bg-gradient-to-br from-gray-900 via-black to-gray-950 relative flex flex-col">
                {/* Global Background Effects */}
                <div className="absolute inset-0 overflow-hidden pointer-events-none">
                    <div className="absolute top-0 right-0 w-[800px] h-[800px] bg-purple-600/5 rounded-full blur-[120px] -translate-y-1/2 translate-x-1/2"></div>
                    <div className="absolute bottom-0 left-0 w-[600px] h-[600px] bg-blue-600/5 rounded-full blur-[100px] translate-y-1/2 -translate-x-1/3"></div>
                </div>

                {/* Phone top bar */}
                <header className="md:hidden relative z-20 flex-none flex items-center gap-3 px-3 h-14 border-b border-white/5 bg-[#0a0a0a]/90 backdrop-blur">
                    <button onClick={() => setMenuOpen(true)} className="p-2 -ml-1 text-gray-300 hover:text-white" aria-label="Open menu">
                        <Menu className="w-6 h-6" />
                    </button>
                    <div className="w-8 h-8 flex items-center justify-center flex-none">
                        <AnimatedLogo />
                    </div>
                    <div className="min-w-0 flex-1">
                        <div className="text-sm font-semibold text-white truncate">{selectedChatbot?.name || 'Adeptimize Solutions'}</div>
                        {selectedOrganization && <div className="text-[11px] text-gray-500 truncate">{selectedOrganization.name}</div>}
                    </div>
                </header>

                <div className="relative z-10 w-full flex-1 min-h-0 flex flex-col">
                    {children}
                </div>
            </main>
        </>
    );
}
