import { ChatbotProvider } from "@/contexts/ChatbotContext";

import DashboardPresence from "@/components/DashboardPresence";
import DashboardShell from "@/components/DashboardShell";
import { Toaster } from 'sonner';
import NotificationListener from '@/components/NotificationListener';

export default function DashboardLayout({ children }) {
    return (
        <div className="flex w-full h-[100dvh] md:h-screen overflow-hidden">
            <ChatbotProvider>
                <NotificationListener />
                <Toaster richColors position="top-right" />
                <DashboardPresence />
                <DashboardShell>{children}</DashboardShell>
            </ChatbotProvider>
        </div>
    );
}
