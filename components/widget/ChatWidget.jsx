"use client";
import React, { useState, useEffect, useRef } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Send, X, MessageCircle, Home, MessageSquare, Headset, CalendarDays } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import LinkedText from '../LinkedText';
import './widget.css';

// The widget runs in an iframe: without a new tab, links would load inside the chat window
const markdownComponents = {
    a: ({ href, title, children }) => (
        <a href={href} title={title} target="_blank" rel="noopener noreferrer">{children}</a>
    )
};

const LIVE_WELCOME = {
    id: 'live-welcome',
    role: 'assistant',
    content: 'Hello! A support agent will be with you shortly. How can we help you?'
};

const ChatWidget = ({ chatbotId }) => {
    const [isOpen, setIsOpen] = useState(false);
    const [activeTab, setActiveTab] = useState('home'); // 'home' (AI) or 'chat' (Live Agent)
    const [config, setConfig] = useState(null);

    // AI Chat State (Home)
    const [aiMessages, setAiMessages] = useState([]);
    const [aiInput, setAiInput] = useState('');
    const [isAiTyping, setIsAiTyping] = useState(false);
    const [aiConversationId, setAiConversationId] = useState(null);
    const [activeSection, setActiveSection] = useState(null); // Only for AI
    const aiMessagesEndRef = useRef(null);

    // Live Chat State (Chat)
    const [liveMessages, setLiveMessages] = useState([]);
    const [liveInput, setLiveInput] = useState('');
    const [isLiveTyping, setIsLiveTyping] = useState(false);
    const [liveConversationId, setLiveConversationId] = useState(null);
    const [pendingLive, setPendingLive] = useState([]); // sent, not yet confirmed by server
    const [liveRefresh, setLiveRefresh] = useState(0);
    const liveMessagesEndRef = useRef(null);

    // Mobile Detection
    const [isMobile, setIsMobile] = useState(false);

    // Color mapping
    const colorMap = {
        blue: '#2563eb',
        purple: '#9333ea',
        green: '#16a34a',
        orange: '#ea580c',
        red: '#dc2626',
    };

    const themeColors = {
        black: {
            '--w-bg': 'rgba(26, 26, 26, 0.95)',
            '--w-bg-sec': 'rgba(10, 10, 10, 0.6)',
            '--w-text': '#ffffff',
            '--w-text-sec': 'rgba(255,255,255,0.6)',
            '--w-border': 'rgba(255,255,255,0.08)',
            '--w-input-bg': 'rgba(255,255,255,0.08)',
            '--w-msg-ast-bg': 'rgba(255,255,255,0.95)',
            '--w-msg-ast-txt': '#1a1a1a',
            '--w-hover': 'rgba(255,255,255,0.1)',
            '--w-scroll': 'rgba(255,255,255,0.15)',
            '--w-shadow': '0 25px 50px -12px rgba(0, 0, 0, 0.5)'
        },
        white: {
            '--w-bg': '#ffffff', // Pure white, no transparency to avoid silver look
            '--w-bg-sec': '#fafafa', // Very light gray for sections/footer
            '--w-text': '#18181b',
            '--w-text-sec': '#71717a',
            '--w-border': '#cbd5e1', // Darker border for visibility
            '--w-input-bg': '#f4f4f5',
            '--w-msg-ast-bg': '#f4f4f5',
            '--w-msg-ast-txt': '#18181b',
            '--w-hover': '#f4f4f5',
            '--w-scroll': '#d4d4d8',
            '--w-shadow': '0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 8px 10px -6px rgba(0, 0, 0, 0.1)' // Softer shadow
        }
    };

    const [visitorId, setVisitorId] = useState('');

    useEffect(() => {
        // Initialize/retrieve permanent visitor ID
        let storedId = localStorage.getItem('oneminute_visitor_id');
        if (!storedId) {
            storedId = `visitor_${Math.random().toString(36).substr(2, 9)}_${Date.now()}`;
            localStorage.setItem('oneminute_visitor_id', storedId);
        }
        setVisitorId(storedId);

        // Restore active conversation ID for this chatbot
        if (chatbotId) {
            const savedConvId = localStorage.getItem(`oneminute_conv_${chatbotId}`);
            if (savedConvId) {
                setAiConversationId(savedConvId);
                setLiveConversationId(savedConvId);
            }
        }

        // Check mobile
        const checkMobile = () => setIsMobile(window.innerWidth <= 768);
        checkMobile();
        window.addEventListener('resize', checkMobile);
        return () => window.removeEventListener('resize', checkMobile);
    }, [chatbotId]);

    useEffect(() => {
        fetchConfig();
    }, [chatbotId]);

    // Initialize AI Chat Welcome Message OR Flow
    useEffect(() => {
        if (config) {
            // Check if we should initialize flow
            // Check if we should initialize flow
            const isFlowCompleted = localStorage.getItem(`oneminute_flow_complete_${chatbotId}`);

            if (config.hasFlow && !isFlowCompleted) {
                // If we have no messages, OR if we only have the default welcome message (fallback)
                // We should clear and Start Flow
                const hasOnlyWelcome = aiMessages.length === 1 && aiMessages[0].isWelcome;

                if (aiMessages.length === 0 || hasOnlyWelcome) {
                    // Clear previous welcome if it exists to make room for Flow Start
                    if (hasOnlyWelcome) setAiMessages([]);

                    // Trigger Flow Initialization
                    initFlow();
                }
            } else {
                // No Flow OR Flow Completed? Show Welcome if empty
                if (aiMessages.length === 0) {
                    setAiMessages([
                        {
                            id: 'welcome',
                            role: 'assistant',
                            content: config.welcomeMessage || "Hello!",
                            isWelcome: true
                        }
                    ]);
                }
            }
        }
    }, [config]);

    const initFlow = async () => {
        setIsAiTyping(true);
        try {
            const res = await fetch(`/api/widget/${chatbotId}/chat`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    trigger: 'init_flow',
                    conversationId: aiConversationId,
                    visitorId: visitorId
                })
            });

            const data = await res.json();

            if (data.success && data.data?.conversationId) {
                setAiConversationId(data.data.conversationId);
                localStorage.setItem(`oneminute_conv_${chatbotId}`, data.data.conversationId);

                // Check for completion
                if (data.data.isFlowComplete) {
                    localStorage.setItem(`oneminute_flow_complete_${chatbotId}`, 'true');
                }

                if (data.data.messages) {
                    const newMsgs = data.data.messages.map((m, i) => ({
                        id: `${Date.now()}-${i}`,
                        role: 'assistant',
                        content: m.text,
                        options: m.options,
                        type: m.type,
                        slots: m.slots,
                        // If this is the LAST message and flow is complete, show sections
                        showSections: (i === data.data.messages.length - 1) && data.data.isFlowComplete
                    }));
                    setAiMessages(prev => [...prev, ...newMsgs]);
                } else if (data.data.message) {
                    setAiMessages(prev => [...prev, {
                        id: Date.now(),
                        role: 'assistant',
                        content: data.data.message,
                        showSections: data.data.isFlowComplete
                    }]);
                }
            }
        } catch (error) {
            console.error('Flow init error:', error);
            // Fallback to welcome message if flow fails
            setAiMessages([
                {
                    id: 'welcome',
                    role: 'assistant',
                    content: config?.welcomeMessage || "Hello!",
                    isWelcome: true
                }
            ]);
        } finally {
            setIsAiTyping(false);
        }
    };

    // Live chat messages come from the server by polling: visitors aren't signed in,
    // so Realtime Database rules block them from reading it directly.
    useEffect(() => {
        if (!isOpen || activeTab !== 'chat' || !liveConversationId) return;
        let stopped = false;

        const load = async () => {
            try {
                const res = await fetch(
                    `/api/widget/${chatbotId}/live-chat?conversationId=${encodeURIComponent(liveConversationId)}&visitorId=${encodeURIComponent(visitorId)}`,
                    { cache: 'no-store' }
                );
                const data = await res.json();
                if (stopped || !data.success) return;
                const serverMessages = data.data.messages;
                setLiveMessages(serverMessages);
                // Drop optimistic copies once the server has them
                setPendingLive(prev => prev.filter(p => p.failed || !serverMessages.some(m => m.role === 'user' && m.content === p.content)));
            } catch (error) {
                console.error('Live chat poll error:', error);
            }
        };

        load();
        const timer = setInterval(load, 3000);
        return () => {
            stopped = true;
            clearInterval(timer);
        };
    }, [isOpen, activeTab, liveConversationId, chatbotId, visitorId, liveRefresh]);

    useEffect(() => {
        scrollToBottom();
    }, [aiMessages, liveMessages, pendingLive, isAiTyping, isLiveTyping, activeTab, activeSection]);

    // Notify parent window about resize needs
    useEffect(() => {
        if (typeof window !== 'undefined') {
            if (isOpen) {
                // Open immediately
                window.parent.postMessage({
                    type: 'oneminute-widget-resize',
                    isOpen: true
                }, '*');
            } else {
                // Delay close to allow exit animation to finish
                // Increased delay to 400ms to allow 300ms animation to complete fully without flicker
                const timer = setTimeout(() => {
                    window.parent.postMessage({
                        type: 'oneminute-widget-resize',
                        isOpen: false
                    }, '*');
                }, 400);
                return () => clearTimeout(timer);
            }
        }
    }, [isOpen]);

    const fetchConfig = async () => {
        try {
            const res = await fetch(`/api/widget/${chatbotId}`);
            const data = await res.json();
            if (data.success) {
                setConfig(data.data);
            }
        } catch (error) {
            console.error('Failed to fetch config:', error);
        }
    };

    const scrollToBottom = () => {
        const scroll = () => {
            if (activeTab === 'home') {
                const container = aiMessagesEndRef.current?.parentElement;
                if (container) {
                    container.scrollTop = container.scrollHeight;
                }
            } else {
                const container = liveMessagesEndRef.current?.parentElement;
                if (container) {
                    container.scrollTop = container.scrollHeight;
                }
            }
        };
        // Multi-stage scroll to catch layout shifts
        scroll();
        setTimeout(scroll, 100);
        setTimeout(scroll, 500);
    };

    const handleOptionClick = async (optionText, displayText = optionText) => {
        const userMsg = { id: Date.now(), role: 'user', content: displayText };
        setAiMessages(prev => [...prev, userMsg]);
        setIsAiTyping(true);

        try {
            const res = await fetch(`/api/widget/${chatbotId}/chat`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    message: optionText,
                    sectionId: activeSection?.id || null,
                    conversationId: aiConversationId,
                    visitorId: visitorId
                })
            });

            const data = await res.json();

            if (data.success) {
                setAiConversationId(data.data.conversationId);
                localStorage.setItem(`oneminute_conv_${chatbotId}`, data.data.conversationId);

                if (data.data.isFlowComplete) {
                    localStorage.setItem(`oneminute_flow_complete_${chatbotId}`, 'true');
                }

                if (data.data.messages) {
                    const newMsgs = data.data.messages.map((m, i) => ({
                        id: `${Date.now()}-${i}`, // Ensure unique ID
                        role: 'assistant',
                        content: m.text,
                        options: m.options,
                        type: m.type,
                        slots: m.slots,
                        showSections: (i === data.data.messages.length - 1) && data.data.isFlowComplete
                    }));
                    setAiMessages(prev => [...prev, ...newMsgs]);
                } else if (data.data.message) {
                    setAiMessages(prev => [...prev, {
                        id: Date.now() + 1,
                        role: 'assistant',
                        content: data.data.message
                    }]);
                }
            }
        } catch (error) {
            console.error('Chat error:', error);
        } finally {
            setIsAiTyping(false);
        }
    };

    const handleAiSend = async () => {
        if (!aiInput.trim()) return;

        const userMsg = { id: Date.now(), role: 'user', content: aiInput };
        setAiMessages(prev => [...prev, userMsg]);
        const currentInput = aiInput;
        setAiInput('');
        setIsAiTyping(true);

        try {
            const res = await fetch(`/api/widget/${chatbotId}/chat`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    message: currentInput,
                    sectionId: activeSection?.id || null,
                    conversationId: aiConversationId,
                    visitorId: visitorId
                })
            });

            const data = await res.json();

            if (data.success && data.data?.conversationId) {
                setAiConversationId(data.data.conversationId);
                localStorage.setItem(`oneminute_conv_${chatbotId}`, data.data.conversationId);

                if (data.data.isFlowComplete) {
                    localStorage.setItem(`oneminute_flow_complete_${chatbotId}`, 'true');
                }

                if (data.data.messages) {
                    const newMsgs = data.data.messages.map((m, i) => ({
                        id: `${Date.now()}-${i}`,
                        role: 'assistant',
                        content: m.text,
                        options: m.options,
                        type: m.type,
                        slots: m.slots,
                        showSections: (i === data.data.messages.length - 1) && data.data.isFlowComplete
                    }));
                    setAiMessages(prev => [...prev, ...newMsgs]);
                } else if (data.data.message) {
                    setAiMessages(prev => [...prev, {
                        id: Date.now() + 1,
                        role: 'assistant',
                        content: data.data.message,
                        showSections: data.data.isFlowComplete
                    }]);
                }
            }
        } catch (error) {
            console.error('Chat error:', error);
        } finally {
            setIsAiTyping(false);
        }
    };

    const handleLiveSend = async () => {
        if (!liveInput.trim()) return;

        const currentInput = liveInput;
        setLiveInput('');

        // Show the message immediately
        const pendingId = `pending-${Date.now()}`;
        setPendingLive(prev => [...prev, { id: pendingId, role: 'user', content: currentInput }]);

        try {
            const res = await fetch(`/api/widget/${chatbotId}/live-chat`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    message: currentInput,
                    conversationId: liveConversationId || aiConversationId,
                    visitorId: visitorId
                })
            });

            const data = await res.json();

            if (data.success && data.data?.conversationId) {
                setLiveConversationId(data.data.conversationId);
                localStorage.setItem(`oneminute_conv_${chatbotId}`, data.data.conversationId);
                setLiveRefresh(n => n + 1); // fetch right away instead of waiting for the next poll
            } else {
                throw new Error(data.message || 'Send failed');
            }
        } catch (error) {
            console.error('Live chat error:', error);
            setPendingLive(prev => prev.map(p => p.id === pendingId ? { ...p, failed: true } : p));
        }
    };

    const handleSectionClick = (section) => {
        if (activeSection?.id === section.id) {
            setActiveSection(null);
        } else {
            setActiveSection(section);
        }
    };

    const primaryColor = config ? colorMap[config.primaryColor] || colorMap.blue : colorMap.blue;
    const currentTheme = config ? themeColors[(config.theme || 'black').toLowerCase()] || themeColors.black : themeColors.black;
    const isWhiteTheme = (config?.theme || 'black').toLowerCase() === 'white';

    // Animation Variants
    const desktopVariants = {
        hidden: { opacity: 0, scale: 0.9, y: 20 },
        visible: { opacity: 1, scale: 1, y: 0 },
        exit: { opacity: 0, scale: 0.9, y: 20 }
    };

    const mobileVariants = {
        hidden: { opacity: 0, y: '100%' },
        visible: { opacity: 1, y: 0 },
        exit: { opacity: 0, y: '100%' }
    };

    if (!config) return null;

    const lastBookingId = [...aiMessages].reverse().find(m => m.type === 'booking')?.id;

    return (
        <div className="widget-container" style={currentTheme}>
            <AnimatePresence mode="wait">
                {!isOpen && (
                    <motion.button
                        key="chat-button"
                        // No entrance animation: it can stall at scale 0 when the frame starts hidden (phones)
                        initial={false}
                        animate={{ scale: 1, rotate: 0 }}
                        exit={{ scale: 0, rotate: 90 }}
                        whileHover={{ scale: 1.05 }}
                        whileTap={{ scale: 0.95 }}
                        onClick={() => setIsOpen(true)}
                        className="widget-button"
                        style={{ backgroundColor: primaryColor }}
                    >
                        <div className="widget-button-content">
                            <MessageCircle size={32} color="white" strokeWidth={2.5} />
                            {/* Notification Dot */}
                            <span className="widget-notification-dot"></span>
                        </div>
                    </motion.button>
                )}

                {isOpen && (
                    <motion.div
                        key="chat-window"
                        initial="hidden"
                        animate="visible"
                        exit="exit"
                        variants={isMobile ? mobileVariants : desktopVariants}
                        transition={{ duration: 0.3, ease: [0.34, 1.56, 0.64, 1] }}
                        className="widget-chat-window"
                    >
                        {/* Header */}
                        <div className="widget-header">
                            <div className="widget-header-content">
                                <div className="widget-avatar-small">
                                    {activeTab === 'home' && config.branding?.logoUrl ? (
                                        <img src={config.branding.logoUrl} alt={config.branding.name} className="widget-avatar-logo" />
                                    ) : activeTab === 'home' ?
                                        <MessageCircle size={22} color={isWhiteTheme ? primaryColor : "white"} strokeWidth={2} /> :
                                        <Headset size={22} color={isWhiteTheme ? primaryColor : "white"} strokeWidth={2} />
                                    }
                                </div>
                                <div className="widget-header-text">
                                    <div className="widget-header-title">{activeTab === 'home' ? config.name : 'Live Support'}</div>
                                    <div className="widget-header-status">
                                        <span className="status-dot-small" style={{ backgroundColor: '#10b981' }}></span>
                                        Online
                                    </div>
                                </div>
                            </div>
                            <button onClick={() => setIsOpen(false)} className="widget-close-btn">
                                <X size={20} />
                            </button>
                        </div>

                        {/* Content Area */}
                        <div className="widget-content">

                            {/* ============ AI TAB (HOME) ============ */}
                            {activeTab === 'home' && (
                                <motion.div
                                    key="home-tab"
                                    initial={{ opacity: 0, x: -20 }}
                                    animate={{ opacity: 1, x: 0 }}
                                    exit={{ opacity: 0, x: -20 }}
                                    transition={{ duration: 0.2 }}
                                    style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, overflow: 'hidden' }}
                                >
                                    <div className="widget-messages">
                                        {aiMessages.map((msg) => (
                                            <div key={msg.id} className={`widget-message ${msg.role}`}>
                                                {msg.role === 'assistant' && (
                                                    <div className="widget-message-avatar" style={{ backgroundColor: primaryColor }}>
                                                        <MessageCircle size={15} color="white" />
                                                    </div>
                                                )}
                                                <div className="widget-message-content">
                                                    <div className={`widget-message-bubble ${msg.role} markdown-content`} style={msg.role === 'user' ? { backgroundColor: primaryColor } : {}}>
                                                        {msg.role === 'assistant' ? (
                                                            <ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownComponents}>
                                                                {msg.content}
                                                            </ReactMarkdown>
                                                        ) : (
                                                            <LinkedText text={msg.content} />
                                                        )}
                                                    </div>

                                                    {/* Show Flow Options if available */}
                                                    {msg.options && msg.options.length > 0 && (
                                                        <div className="widget-options">
                                                            {msg.options.map((option, idx) => (
                                                                <button
                                                                    key={idx}
                                                                    onClick={() => handleOptionClick(option)}
                                                                    disabled={isAiTyping}
                                                                    className="widget-option-btn"
                                                                    style={{
                                                                        borderColor: primaryColor,
                                                                        color: primaryColor,
                                                                        opacity: isAiTyping ? 0.5 : 1,
                                                                        cursor: isAiTyping ? 'not-allowed' : 'pointer'
                                                                    }}
                                                                >
                                                                    {option}
                                                                </button>
                                                            ))}
                                                        </div>
                                                    )}

                                                    {/* Show Email Form if type is email */}
                                                    {msg.type === 'email' && (
                                                        <div className="widget-email-form">
                                                            <input
                                                                type="email"
                                                                placeholder="name@example.com"
                                                                className="widget-form-input"
                                                                onKeyDown={(e) => {
                                                                    if (e.key === 'Enter') {
                                                                        if (e.target.checkValidity() && e.target.value.trim()) {
                                                                            handleOptionClick(e.target.value);
                                                                        } else {
                                                                            e.target.reportValidity();
                                                                        }
                                                                    }
                                                                }}
                                                            />
                                                            <button
                                                                onClick={(e) => {
                                                                    const input = e.target.previousElementSibling;
                                                                    if (input) {
                                                                        if (input.checkValidity() && input.value.trim()) {
                                                                            handleOptionClick(input.value);
                                                                        } else {
                                                                            input.reportValidity();
                                                                        }
                                                                    }
                                                                }}
                                                                className="widget-form-submit"
                                                                style={{ backgroundColor: primaryColor }}
                                                            >
                                                                Submit
                                                            </button>
                                                        </div>
                                                    )}

                                                    {msg.type === 'booking' && (
                                                        <BookingPicker
                                                            slots={msg.slots || []}
                                                            primaryColor={primaryColor}
                                                            disabled={isAiTyping || msg.id !== lastBookingId}
                                                            onBook={(date, time, label) => handleOptionClick(`${date} ${time}`, `📅 ${label}`)}
                                                        />
                                                    )}

                                                    {/* Show Sections on Welcome Message OR when explicitly requested */}
                                                    {(msg.isWelcome || msg.showSections) && config.sections && config.sections.length > 0 && (
                                                        <div className="widget-sections">
                                                            {config.sections.map(section => (
                                                                <button
                                                                    key={section.id}
                                                                    onClick={() => handleSectionClick(section)}
                                                                    className={`widget-section-chip ${activeSection?.id === section.id ? 'active' : ''}`}
                                                                    style={activeSection?.id === section.id ? { backgroundColor: primaryColor, color: 'white', borderColor: primaryColor } : {}}
                                                                >
                                                                    {section.name}
                                                                </button>
                                                            ))}
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                        ))}

                                        {isAiTyping && (
                                            <div className="widget-message assistant">
                                                <div className="widget-message-avatar" style={{ backgroundColor: primaryColor }}>
                                                    <MessageCircle size={15} color="white" />
                                                </div>
                                                <div className="widget-typing">
                                                    <span></span><span></span><span></span>
                                                </div>
                                            </div>
                                        )}
                                        {/* Spacer to guarantee the last message is fully above the input area */}
                                        <div style={{ height: '80px', flexShrink: 0 }} />
                                        <div ref={aiMessagesEndRef} />
                                    </div>

                                    {/* AI Input */}
                                    <div className="widget-input-container">
                                        {/* Persistent Topic Chips Selector */}
                                        {config?.sections && config.sections.length > 0 && (
                                            <div className="widget-chips-bar">
                                                <span className="widget-chips-label">Topics:</span>
                                                <div className="widget-chips-scroll">
                                                    <button
                                                        type="button"
                                                        onClick={() => setActiveSection(null)}
                                                        className={`widget-chip-pill ${!activeSection ? 'active' : ''}`}
                                                        style={!activeSection ? { backgroundColor: primaryColor, color: 'white', borderColor: primaryColor } : {}}
                                                    >
                                                        🌐 All
                                                    </button>
                                                    {config.sections.map(section => (
                                                        <button
                                                            key={`bar-chip-${section.id}`}
                                                            type="button"
                                                            onClick={() => handleSectionClick(section)}
                                                            className={`widget-chip-pill ${activeSection?.id === section.id ? 'active' : ''}`}
                                                            style={activeSection?.id === section.id ? { backgroundColor: primaryColor, color: 'white', borderColor: primaryColor } : {}}
                                                        >
                                                            {section.name}
                                                        </button>
                                                    ))}
                                                </div>
                                            </div>
                                        )}

                                        {activeSection && (
                                            <div className="widget-input-section-badge">
                                                <span>Topic: <strong>{activeSection.name}</strong></span>
                                                <button onClick={() => setActiveSection(null)} title="Clear topic filter"><X size={12} /></button>
                                            </div>
                                        )}
                                        <div className="widget-input-wrapper">
                                            <input
                                                type="text"
                                                value={aiInput}
                                                onChange={(e) => setAiInput(e.target.value)}
                                                onKeyDown={(e) => e.key === 'Enter' && handleAiSend()}
                                                placeholder={activeSection ? `Ask about ${activeSection.name}...` : "Ask AI anything..."}
                                                className="widget-input"
                                            />
                                            <button
                                                onClick={handleAiSend}
                                                disabled={!aiInput.trim() || isAiTyping}
                                                className="widget-send-btn"
                                            >
                                                <Send size={18} color={aiInput.trim() ? (isWhiteTheme ? primaryColor : "white") : (isWhiteTheme ? "rgba(0,0,0,0.3)" : "rgba(255,255,255,0.4)")} />
                                            </button>
                                        </div>
                                    </div>
                                </motion.div>
                            )}

                            {/* ============ LIVE TAB (CHAT) ============ */}
                            {activeTab === 'chat' && (
                                <motion.div
                                    key="live-tab"
                                    initial={{ opacity: 0, x: 20 }}
                                    animate={{ opacity: 1, x: 0 }}
                                    exit={{ opacity: 0, x: 20 }}
                                    transition={{ duration: 0.2 }}
                                    style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}
                                >
                                    <div className="widget-messages">
                                        {[LIVE_WELCOME, ...liveMessages, ...pendingLive].map((msg) => (
                                            <div key={msg.id} className={`widget-message ${msg.role}`}>
                                                {msg.role === 'assistant' && (
                                                    <div className="widget-message-avatar" style={{ backgroundColor: '#10b981' }}> {/* Green for live agent */}
                                                        <Headset size={15} color="white" />
                                                    </div>
                                                )}
                                                <div className="widget-message-content">
                                                    <div className={`widget-message-bubble ${msg.role}`} style={msg.role === 'user' ? { backgroundColor: primaryColor, opacity: msg.failed ? 0.5 : 1 } : {}}>
                                                        <LinkedText text={msg.content} markdown={msg.role === 'assistant'} />
                                                    </div>
                                                    {msg.failed && <div className="widget-message-failed">Not sent. Check your connection and try again.</div>}
                                                </div>
                                            </div>
                                        ))}

                                        {isLiveTyping && (
                                            <div className="widget-message assistant">
                                                <div className="widget-message-avatar" style={{ backgroundColor: '#10b981' }}>
                                                    <Headset size={15} color="white" />
                                                </div>
                                                <div className="widget-typing">
                                                    <span></span><span></span><span></span>
                                                </div>
                                            </div>
                                        )}
                                        <div ref={liveMessagesEndRef} />
                                    </div>

                                    {/* Live Input */}
                                    <div className="widget-input-container">
                                        <div className="widget-input-wrapper">
                                            <input
                                                type="text"
                                                value={liveInput}
                                                onChange={(e) => setLiveInput(e.target.value)}
                                                onKeyDown={(e) => e.key === 'Enter' && handleLiveSend()}
                                                placeholder="Message support agent..."
                                                className="widget-input"
                                            />
                                            <button
                                                onClick={handleLiveSend}
                                                disabled={!liveInput.trim() || isLiveTyping}
                                                className="widget-send-btn"
                                            >
                                                <Send size={18} color={liveInput.trim() ? (isWhiteTheme ? primaryColor : "white") : (isWhiteTheme ? "rgba(0,0,0,0.3)" : "rgba(255,255,255,0.4)")} />
                                            </button>
                                        </div>
                                    </div>
                                </motion.div>
                            )}
                        </div>

                        {/* Bottom Tab Bar */}
                        <div className="widget-tab-bar">
                            <button
                                className={`widget-tab-btn ${activeTab === 'home' ? 'active' : ''}`}
                                onClick={() => setActiveTab('home')}
                                style={activeTab === 'home' ? { color: primaryColor } : {}}
                            >
                                <Home size={20} />
                                <span>Home</span>
                            </button>
                            <button
                                className={`widget-tab-btn ${activeTab === 'chat' ? 'active' : ''}`}
                                onClick={() => setActiveTab('chat')}
                                style={activeTab === 'chat' ? { color: primaryColor } : {}}
                            >
                                <MessageSquare size={20} />
                                <span>Chat</span>
                            </button>
                        </div>

                        {/* Footer (white-label aware) */}
                        {!config.branding?.hidePoweredBy && (
                            <div className="widget-footer">
                                Powered by{' '}
                                {config.branding?.url ? (
                                    <a href={config.branding.url} target="_blank" rel="noopener noreferrer" className="widget-footer-link">
                                        {config.branding.name}
                                    </a>
                                ) : (
                                    config.branding?.name || 'Adeptimize Solutions'
                                )}
                            </div>
                        )}
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    );
};

export default ChatWidget;

const formatTime = (hhmm) => {
    const [h, m] = hhmm.split(':').map(Number);
    return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};

function BookingPicker({ slots, primaryColor, disabled, onBook }) {
    const [dayIndex, setDayIndex] = useState(0);
    const [time, setTime] = useState(null);

    if (slots.length === 0) {
        return <div className="widget-booking-empty"><CalendarDays size={16} /> No open slots right now. Please check back later.</div>;
    }

    const day = slots[Math.min(dayIndex, slots.length - 1)];

    return (
        <div className={`widget-booking ${disabled ? 'is-disabled' : ''}`}>
            <div className="widget-booking-days">
                {slots.map((s, i) => {
                    const [weekday, ...rest] = s.label.split(' ');
                    const active = i === dayIndex;
                    return (
                        <button
                            key={s.date}
                            type="button"
                            disabled={disabled}
                            onClick={() => { setDayIndex(i); setTime(null); }}
                            className={`widget-booking-day ${active ? 'active' : ''}`}
                            style={active ? { backgroundColor: primaryColor, borderColor: primaryColor, color: 'white' } : {}}
                        >
                            <span>{weekday.replace(',', '')}</span>
                            <strong>{rest.join(' ')}</strong>
                        </button>
                    );
                })}
            </div>
            <div className="widget-booking-times">
                {day.times.map(t => (
                    <button
                        key={t}
                        type="button"
                        disabled={disabled}
                        onClick={() => setTime(t)}
                        className={`widget-booking-time ${time === t ? 'active' : ''}`}
                        style={time === t ? { backgroundColor: primaryColor, borderColor: primaryColor, color: 'white' } : {}}
                    >
                        {formatTime(t)}
                    </button>
                ))}
            </div>
            <button
                type="button"
                disabled={disabled || !time}
                onClick={() => onBook(day.date, time, `${day.label}, ${formatTime(time)}`)}
                className="widget-form-submit"
                style={{ backgroundColor: primaryColor, opacity: disabled || !time ? 0.5 : 1 }}
            >
                {time ? `Book ${day.label}, ${formatTime(time)}` : 'Select a time'}
            </button>
        </div>
    );
}
