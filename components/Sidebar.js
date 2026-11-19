"use client";
import React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
    LayoutDashboard,
    BookOpen,
    Layers,
    MessageSquare,
    History,
    Settings,
    LogOut,
    GitBranch,
    Users,
    CalendarDays,
    BarChart3,
    Building2,
    X
} from 'lucide-react';
import AnimatedLogo from '@/components/AnimatedLogo';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import ChatbotSelector from './ChatbotSelector';
import OrganizationSwitcher from './OrganizationSwitcher';
import { useAuth } from '@/contexts/AuthContext';
import { useChatbot } from '@/contexts/ChatbotContext';
import { subscribeToChatbotStats } from '@/lib/firebase-realtime';

const Sidebar = ({ mobileOpen = false, onClose }) => {
    const pathname = usePathname();
    const router = useRouter();
    const { user, logout } = useAuth();
    const { selectedChatbot } = useChatbot();
    const [unreadCount, setUnreadCount] = React.useState(0);

    React.useEffect(() => {
        if (!selectedChatbot) return;

        const unsubscribe = subscribeToChatbotStats(selectedChatbot.id, (stats) => {
            setUnreadCount(stats?.unreadCount || 0);
        });

        return () => unsubscribe();
    }, [selectedChatbot]);

    const handleLogout = async () => {
        try {
            await logout();
            router.push('/login');
        } catch (error) {
            console.error('Logout failed:', error);
        }
    };

    const menuItems = [
        {
            name: 'Dashboard',
            icon: LayoutDashboard,
            path: selectedChatbot ? `/dashboard/${selectedChatbot.id}` : '/'
        },
        {
            name: 'Knowledge',
            icon: BookOpen,
            path: selectedChatbot ? `/knowledge/${selectedChatbot.id}` : '/knowledge',
            disabled: !selectedChatbot
        },
        {
            name: 'Sections',
            icon: Layers,
            path: selectedChatbot ? `/sections/${selectedChatbot.id}` : '/sections',
            disabled: !selectedChatbot
        },
        {
            name: 'Chatbot',
            icon: MessageSquare,
            path: selectedChatbot ? `/chatbot/${selectedChatbot.id}` : '/chatbot',
            disabled: !selectedChatbot
        },
        {
            name: 'Conversations',
            icon: History,
            path: selectedChatbot ? `/conversations/${selectedChatbot.id}` : '/conversations',
            disabled: !selectedChatbot,
            badge: unreadCount > 0 ? unreadCount : null
        },
        {
            name: 'Leads',
            icon: Users,
            path: selectedChatbot ? `/leads/${selectedChatbot.id}` : '/leads',
            disabled: !selectedChatbot
        },
        {
            name: 'Bookings',
            icon: CalendarDays,
            path: selectedChatbot ? `/bookings/${selectedChatbot.id}` : '/bookings',
            disabled: !selectedChatbot
        },
        {
            name: 'Analytics',
            icon: BarChart3,
            path: selectedChatbot ? `/analytics/${selectedChatbot.id}` : '/analytics',
            disabled: !selectedChatbot
        },
        {
            name: 'Flow',
            icon: GitBranch, // You'll need to import this
            path: selectedChatbot ? `/flow/${selectedChatbot.id}` : '/flow',
            disabled: !selectedChatbot
        },
        {
            name: 'Organizations',
            icon: Building2,
            path: '/organizations'
        },
        {
            name: 'Settings',
            icon: Settings,
            path: selectedChatbot ? `/settings/${selectedChatbot.id}` : '/settings',
            disabled: !selectedChatbot
        },
    ];

    function cn(...inputs) {
        return twMerge(clsx(inputs));
    }

    return (
        <div
            className={cn(
                // Phones: slide-in drawer. Desktop: fixed column.
                "fixed inset-y-0 left-0 w-72 max-w-[85vw] h-[100dvh] bg-[#0a0a0a] border-r border-white/5 flex flex-col z-50 transition-transform duration-200",
                "md:static md:w-64 md:max-w-none md:h-screen md:flex-none md:translate-x-0",
                mobileOpen ? "translate-x-0" : "-translate-x-full"
            )}
        >
            {/* Header */}
            <div className="p-4 md:p-6 flex items-center gap-3 border-b border-white/5">
                <div className="w-12 h-12 flex items-center justify-center">
                    <AnimatedLogo />
                </div>
                <span className="text-white font-bold tracking-wide flex-1">Adeptimize Solutions</span>
                <button onClick={onClose} className="md:hidden p-2 -mr-2 text-gray-400 hover:text-white" aria-label="Close menu">
                    <X className="w-5 h-5" />
                </button>
            </div>

            {/* Chatbot Selector */}
            <div className="p-4 border-b border-white/5 space-y-2">
                <OrganizationSwitcher />
                <ChatbotSelector />
            </div>

            {/* Navigation */}
            <nav className="flex-1 px-4 py-2 space-y-1 overflow-y-auto custom-scrollbar">
                {menuItems.map((item) => {
                    const isActive = pathname === item.path || pathname.startsWith(item.path + '/');

                    if (item.disabled) {
                        return (
                            <div
                                key={item.name}
                                className="flex items-center gap-3 px-4 py-3 rounded-xl text-gray-600 cursor-not-allowed opacity-50"
                            >
                                <item.icon className="w-5 h-5" />
                                <span className="font-medium text-sm">{item.name}</span>
                            </div>
                        );
                    }

                    return (
                        <Link
                            key={item.name}
                            href={item.path}
                            className={cn(
                                "flex items-center gap-3 px-4 py-3 rounded-xl transition-all duration-200 group",
                                isActive
                                    ? "bg-blue-600/10 text-blue-500"
                                    : "text-gray-400 hover:bg-white/5 hover:text-white"
                            )}
                        >
                            <item.icon className={cn("w-5 h-5", isActive ? "text-blue-500" : "text-gray-500 group-hover:text-white")} />
                            <span className="font-medium text-sm flex-1">{item.name}</span>
                            {item.badge && (
                                <span className="bg-red-500 text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full min-w-[18px] text-center">
                                    {item.badge > 99 ? '99+' : item.badge}
                                </span>
                            )}
                        </Link>
                    );
                })}
            </nav>

            {/* Footer / User */}
            <div className="p-4 border-t border-white/5">
                <div
                    onClick={handleLogout}
                    className="flex items-center gap-3 p-2 rounded-xl hover:bg-white/5 cursor-pointer transition-colors group"
                >
                    <div className="w-8 h-8 rounded-full bg-gradient-to-tr from-yellow-400 to-orange-500 flex items-center justify-center text-white font-bold text-xs">
                        {user?.email?.[0]?.toUpperCase() || 'U'}
                    </div>
                    <div className="flex-1 overflow-hidden">
                        <p className="text-sm font-medium text-white truncate">{user?.displayName || user?.email?.split('@')[0] || 'User'}</p>
                        <p className="text-xs text-gray-500 truncate">{user?.email || 'No email'}</p>
                    </div>
                    <LogOut className="w-4 h-4 text-gray-500 group-hover:text-white transition-colors" />
                </div>
            </div>
        </div>
    );
};

export default Sidebar;
