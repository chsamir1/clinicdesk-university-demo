import { useEffect } from 'react';

/**
 * Loads the Chatwoot website widget on public pages when VITE_CHATWOOT_TOKEN and
 * VITE_CHATWOOT_URL are set (A-R06). With an empty token nothing loads and no
 * error appears (A-T16).
 */
export function ChatwootWidget() {
  const url = (import.meta.env.VITE_CHATWOOT_URL || '').replace(/\/$/, '');
  const token = import.meta.env.VITE_CHATWOOT_TOKEN || '';
  useEffect(() => {
    if (!url || !token || window.chatwootSDK || document.getElementById('cw-sdk')) return;
    window.chatwootSettings = { position: 'right', type: 'standard', launcherTitle: 'Chat with us' };
    const s = document.createElement('script');
    s.id = 'cw-sdk';
    s.src = `${url}/packs/js/sdk.js`;
    s.defer = true;
    s.async = true;
    s.onload = () => window.chatwootSDK?.run({ websiteToken: token, baseUrl: url });
    s.onerror = () => {};
    document.body.appendChild(s);
  }, [url, token]);
  return null;
}
