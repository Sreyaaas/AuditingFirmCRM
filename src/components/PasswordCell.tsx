import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy, Eye, EyeOff } from 'lucide-react';
import type { PortalCredential } from '../types/crm';
import { revealCredential } from '../services/vaultService';
import { IconButton } from './ui';

/** A shown password hides itself again after this long. */
const HIDE_AFTER_MS = 20_000;

const toast = (message: string) => window.dispatchEvent(new CustomEvent('app-toast', { detail: { message, error: true } }));

export const CopyText: React.FC<{ text?: string; label: string }> = ({ text, label }) => {
  const [copied, setCopied] = useState(false);
  if (!text) return <span className="text-fg-faint">—</span>;
  return (
    <span className="inline-flex items-center gap-1">
      <span className="ident text-fg">{text}</span>
      <IconButton
        size="sm"
        icon={copied ? Check : Copy}
        label={copied ? 'Copied' : `Copy ${label}`}
        className={copied ? 'h-6 w-6 text-success' : 'h-6 w-6 text-fg-faint hover:text-fg'}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1500);
          } catch {
            toast('Copying is blocked in this browser. Select the text and copy it by hand.');
          }
        }}
      />
    </span>
  );
};

/**
 * A saved password: hidden, with show and copy. It is fetched only when one of the two is pressed,
 * is kept on this screen for a few seconds, and the database records who opened it.
 */
export const PasswordCell: React.FC<{ credential?: PortalCredential; name: string }> = ({ credential, name }) => {
  const [shown, setShown] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const timer = useRef<number>();
  const id = credential?.id;

  useEffect(() => {
    setShown(null);
    return () => window.clearTimeout(timer.current);
  }, [id, credential?.passwordUpdatedAt]);

  if (!credential?.hasPassword) return <span className="text-fg-faint">—</span>;

  const show = (password: string) => {
    setShown(password);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setShown(null), HIDE_AFTER_MS);
  };

  const fetchOne = async (action: 'viewed' | 'copied') => {
    setBusy(true);
    const res = await revealCredential(credential.id, action);
    setBusy(false);
    if (res.error || !res.password) {
      toast(res.error || 'No password is saved here.');
      return null;
    }
    return res.password;
  };

  return (
    <span className="inline-flex items-center gap-1">
      <span className="ident text-fg min-w-[72px]">{shown ?? '••••••••'}</span>
      <IconButton
        size="sm"
        icon={shown ? EyeOff : Eye}
        label={shown ? `Hide password for ${name}` : `Show password for ${name}`}
        disabled={busy}
        className="h-6 w-6 text-fg-faint hover:text-fg"
        onClick={async () => {
          if (shown) return setShown(null);
          const password = await fetchOne('viewed');
          if (password) show(password);
        }}
      />
      <IconButton
        size="sm"
        icon={copied ? Check : Copy}
        label={copied ? 'Copied' : `Copy password for ${name}`}
        disabled={busy}
        className={copied ? 'h-6 w-6 text-success' : 'h-6 w-6 text-fg-faint hover:text-fg'}
        onClick={async () => {
          const password = shown ?? (await fetchOne('copied'));
          if (!password) return;
          try {
            await navigator.clipboard.writeText(password);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1500);
          } catch {
            show(password);
            toast('Copying is blocked in this browser, so the password is shown for you to copy by hand.');
          }
        }}
      />
    </span>
  );
};
