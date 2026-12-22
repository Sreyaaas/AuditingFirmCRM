import React, { useState } from 'react';
import { Flag } from 'lucide-react';
import { Menu, cn } from './ui';

const TONE: Record<string, string> = {
  Urgent: 'text-danger border-danger/40',
  High: 'text-danger border-danger/40',
  Medium: 'text-warning border-warning/40',
};

/** Small outlined tag for high (red) and medium (orange) work. Normal work shows nothing. */
export const PriorityTag: React.FC<{ priority?: string; className?: string }> = ({ priority, className }) =>
  priority && TONE[priority] ? (
    <span
      className={cn('inline-flex items-center gap-1 h-5 px-1.5 rounded-sm border text-2xs font-semibold whitespace-nowrap shrink-0', TONE[priority], className)}
      title={`${priority} priority`}
    >
      <Flag className="w-3 h-3" strokeWidth={2.25} fill="currentColor" />
      {priority}
    </span>
  ) : null;

/** The tag, or a faint flag when there is none; click to change it. */
export const PriorityPicker: React.FC<{
  priority?: string;
  options?: string[];
  onChange: (priority: string) => void;
  label: string;
}> = ({ priority = 'Normal', options = ['High', 'Medium', 'Normal'], onChange, label }) => {
  const [open, setOpen] = useState(false);
  return (
    <span className="relative inline-flex shrink-0">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        aria-label={`Priority for ${label}: ${priority}. Change`}
        title="Set priority"
        className="inline-flex items-center rounded-sm focus-visible:ring-2 focus-visible:ring-accent/40"
      >
        {TONE[priority] ? (
          <PriorityTag priority={priority} />
        ) : (
          <span className="h-5 w-5 inline-flex items-center justify-center text-fg-faint hover:text-fg-muted">
            <Flag className="w-3.5 h-3.5" strokeWidth={1.75} />
          </span>
        )}
      </button>
      <Menu
        open={open}
        onClose={() => setOpen(false)}
        title="Priority"
        width="w-36"
        items={options.map((p) => ({ value: p, label: p, selected: p === priority }))}
        onSelect={(p) => {
          setOpen(false);
          if (p !== priority) onChange(p);
        }}
      />
    </span>
  );
};
