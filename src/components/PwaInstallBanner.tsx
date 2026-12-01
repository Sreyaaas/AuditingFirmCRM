import React, { useState, useEffect } from 'react';
import { Download, X } from 'lucide-react';
import { Button } from './ui';
import { usePwa } from '../hooks/usePwa';
import { PwaInstallModal } from './PwaInstallModal';

const DISMISS_KEY = 'sa_pwa_prompt_dismissed';

export const PwaInstallBanner: React.FC = () => {
  const { isInstalled, isInstallable, isIOS, promptInstall } = usePwa();
  const [dismissed, setDismissed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(DISMISS_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [showInstructions, setShowInstructions] = useState(false);

  useEffect(() => {
    if (isInstalled) {
      setShowInstructions(false);
    }
  }, [isInstalled]);

  const handleDismiss = () => {
    setDismissed(true);
    try {
      localStorage.setItem(DISMISS_KEY, '1');
    } catch {
      // ignore storage errors
    }
  };

  const handleInstallClick = async () => {
    if (isInstallable) {
      const outcome = await promptInstall();
      if (outcome === 'accepted') {
        handleDismiss();
      }
    } else {
      setShowInstructions(true);
    }
  };

  if (isInstalled || dismissed) {
    return null;
  }

  return (
    <>
      <div
        role="dialog"
        aria-label="Download S&A CRM app"
        className="fixed bottom-5 right-5 z-40 w-[340px] max-w-[calc(100vw-2rem)] bg-surface border border-line rounded-[8px] shadow-lg p-3.5"
      >
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-[6px] bg-ink text-ink-fg font-semibold text-xs flex items-center justify-center shrink-0">
            SA
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-2">
              <div className="text-sm font-semibold text-fg leading-snug">
                Download S&amp;A CRM
              </div>
              <button
                type="button"
                onClick={handleDismiss}
                aria-label="Close download prompt"
                className="p-0.5 rounded-[4px] text-fg-subtle hover:text-fg hover:bg-hover transition-colors shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-fg-subtle mt-0.5 leading-snug">
              Install this app on your device for a dedicated window and faster launch.
            </p>
            <div className="flex items-center justify-end gap-2 mt-3">
              <Button variant="ghost" size="sm" onClick={handleDismiss}>
                Not Now
              </Button>
              <Button
                variant="primary"
                size="sm"
                icon={Download}
                onClick={handleInstallClick}
              >
                Download App
              </Button>
            </div>
          </div>
        </div>
      </div>

      <PwaInstallModal
        isOpen={showInstructions}
        onClose={() => setShowInstructions(false)}
        isIOS={isIOS}
        canNativeInstall={isInstallable}
        onNativeInstall={promptInstall}
      />
    </>
  );
};
