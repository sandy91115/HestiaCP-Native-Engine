import React, { useEffect, useRef, useState } from 'react';

interface DropdownMenuProps {
  trigger: (isOpen: boolean) => React.ReactNode;
  align?: 'left' | 'right';
  direction?: 'down' | 'up';
  widthClass?: string;
  children: (close: () => void) => React.ReactNode;
}

export const DropdownMenu: React.FC<DropdownMenuProps> = ({
  trigger,
  align = 'right',
  direction = 'down',
  widthClass = 'w-64',
  children,
}) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;

    const handleClickOutside = (ev: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(ev.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setOpen(false);
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      <div
        onClick={() => setOpen((v) => !v)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setOpen((v) => !v);
          }
        }}
        role="button"
        tabIndex={0}
        aria-expanded={open}
        aria-haspopup="menu"
      >
        {trigger(open)}
      </div>

      {open && (
        <div
          role="menu"
          className={`absolute z-40 ${widthClass} rounded-2xl border border-[#2A2A30] bg-[#19191C] py-1.5 shadow-2xl ${
            align === 'right' ? 'right-0' : 'left-0'
          } ${direction === 'up' ? 'bottom-full mb-2' : 'top-full mt-2'}`}
        >
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
};
