(function () {
    // Get the script tag that loaded this file
    var currentScript = document.currentScript;

    // Fallback for older browsers or async loaders: find our own tag by src + data-id
    if (!currentScript) {
        var scripts = document.querySelectorAll('script[data-id]');
        for (var i = scripts.length - 1; i >= 0; i--) {
            if (/\/widget\.js(\?|$)/.test(scripts[i].src)) { currentScript = scripts[i]; break; }
        }
    }
    var chatbotId = currentScript && currentScript.getAttribute('data-id');

    if (!chatbotId) {
        console.error('Adeptimize Solutions Widget: data-id attribute is required');
        return;
    }
    if (document.getElementById('oneminute-widget-container')) return; // already embedded

    // Get the base URL from the script src
    var scriptSrc = currentScript.src;
    var baseUrl = scriptSrc.substring(0, scriptSrc.lastIndexOf('/'));

    // Inline !important styles: mobile themes often have rules like `iframe { height: auto !important }`
    // or `div { position: relative }` that would otherwise hide or move the widget
    function setStyles(el, styles) {
        for (var key in styles) el.style.setProperty(key, styles[key], 'important');
    }

    var CLOSED = { top: 'auto', left: 'auto', bottom: '10px', right: '10px', width: '120px', height: '120px' };

    var container = document.createElement('div');
    container.id = 'oneminute-widget-container';
    // Start at the closed (button) size: a 0x0 frame can stop the chat button from appearing on phones
    setStyles(container, {
        position: 'fixed', 'z-index': '2147483647', 'pointer-events': 'none', overflow: 'visible',
        margin: '0', padding: '0', border: '0', 'max-width': 'none', 'max-height': 'none',
        transform: 'none', display: 'block', visibility: 'visible', opacity: '1'
    });
    setStyles(container, CLOSED);

    var iframe = document.createElement('iframe');
    iframe.src = baseUrl + '/widget/' + chatbotId;
    iframe.title = 'Chat';
    setStyles(iframe, {
        border: '0', width: '100%', height: '100%', 'max-width': 'none', 'max-height': 'none', 'min-height': '0',
        margin: '0', padding: '0', 'pointer-events': 'auto', background: 'transparent', display: 'block',
        visibility: 'visible', opacity: '1', 'color-scheme': 'normal'
    });
    iframe.setAttribute('allow', 'clipboard-write');
    iframe.setAttribute('allowtransparency', 'true');

    container.appendChild(iframe);

    // Handle Resize Messages
    window.addEventListener('message', function (event) {
        if (!event.data || event.data.type !== 'oneminute-widget-resize') return;

        if (!event.data.isOpen) {
            // Closed State (Button only), sized to avoid shadow clipping
            setStyles(container, CLOSED);
        } else if (window.innerWidth <= 768) {
            // Mobile: full screen; top/bottom 0 follows the visible area even when browser bars show
            setStyles(container, { top: '0', bottom: '0', left: '0', right: '0', width: '100%', height: 'auto' });
        } else {
            // Desktop: Widget size
            setStyles(container, { top: 'auto', left: 'auto', bottom: '20px', right: '20px', width: '400px', height: '700px' });
        }
    });

    // Inject into page when DOM is ready
    function mount() {
        (document.body || document.documentElement).appendChild(container);
    }
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', mount);
    } else {
        mount();
    }
})();
