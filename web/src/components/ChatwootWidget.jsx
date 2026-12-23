import { useEffect, useRef, useState } from 'react';
import { MessageCircle } from 'lucide-react';

let widgetPromise;

/** Load Chatwoot only after a visitor chooses to chat. */
function loadWidget(url, token) {
  if (window.$chatwoot?.hasLoaded) return Promise.resolve();
  if (widgetPromise) return widgetPromise;

  widgetPromise = new Promise((resolve, reject) => {
    let timeout;
    const cleanup = () => {
      clearTimeout(timeout);
      window.removeEventListener('chatwoot:ready', ready);
    };
    const ready = () => {
      cleanup();
      resolve();
    };
    const fail = () => {
      if (!window.chatwootSDK) document.getElementById('cw-sdk')?.remove();
      cleanup();
      reject(new Error('Chat did not load'));
    };
    const run = () => {
      try {
        if (window.$chatwoot?.hasLoaded) return ready();
        if (!window.$chatwoot) window.chatwootSDK.run({ websiteToken: token, baseUrl: url });
      } catch {
        fail();
      }
    };

    window.addEventListener('chatwoot:ready', ready);
    timeout = setTimeout(fail, 30000);
    window.chatwootSettings = {
      position: 'right',
      type: 'standard',
      launcherTitle: 'Chat with us',
      hideMessageBubble: true,
    };

    if (window.chatwootSDK) {
      run();
    } else {
      const script = document.createElement('script');
      script.id = 'cw-sdk';
      script.src = url + '/packs/js/sdk.js';
      script.async = true;
      script.onload = run;
      script.onerror = () => {
        script.remove();
        fail();
      };
      document.body.appendChild(script);
    }
  }).catch((error) => {
    widgetPromise = undefined;
    throw error;
  });
  return widgetPromise;
}

/** The visible launcher also stays clear of mobile navigation. */
export function ChatwootWidget() {
  const url = (import.meta.env.VITE_CHATWOOT_URL || '').replace(/\/$/, '');
  const token = import.meta.env.VITE_CHATWOOT_TOKEN || '';
  const button = useRef(null);
  const [open, setOpen] = useState(() => Boolean(window.$chatwoot?.isOpen));
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const opened = () => setOpen(true);
    const closed = () => {
      setOpen(false);
      setTimeout(() => button.current?.focus(), 0);
    };
    window.addEventListener('chatwoot:opened', opened);
    window.addEventListener('chatwoot:closed', closed);
    return () => {
      window.removeEventListener('chatwoot:opened', opened);
      window.removeEventListener('chatwoot:closed', closed);
    };
  }, []);

  if (!url || !token) return null;

  async function toggleChat() {
    if (loading) return;
    if (window.$chatwoot?.hasLoaded) {
      window.$chatwoot.toggle(window.$chatwoot.isOpen ? 'close' : 'open');
      return;
    }
    setLoading(true);
    setFailed(false);
    try {
      await loadWidget(url, token);
      window.$chatwoot.toggle('open');
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }

  return (
    <button ref={button} type="button" className="btn btn-primary clinic-chat-trigger no-print"
      aria-expanded={open} aria-busy={loading} disabled={loading} onClick={toggleChat}>
      <MessageCircle size={20} aria-hidden="true" />
      <span aria-live="polite">{loading ? 'Opening chat...' : failed ? 'Retry chat' : open ? 'Close chat' : 'Chat with us'}</span>
    </button>
  );
}
