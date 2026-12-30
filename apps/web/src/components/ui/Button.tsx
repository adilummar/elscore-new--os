import * as React from 'react';
import { cn } from '@/lib/utils';
import { Loader2 } from 'lucide-react';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  isLoading?: boolean;
  /** Why the button cannot be pressed. Text turns the button off and is shown under it, so it can be read on a phone too. */
  blockedReason?: string | false | null;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = 'primary', size = 'md', isLoading, blockedReason, children, disabled, ...props }, ref) => {
    const reasonId = React.useId();
    const variants = {
      primary: 'bg-brand-600 text-white hover:bg-brand-700 shadow-sm border border-transparent focus:ring-2 focus:ring-brand-500 focus:ring-offset-2',
      secondary: 'bg-slate-100 text-slate-800 hover:bg-slate-200 border border-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700',
      outline: 'bg-white text-slate-700 border border-slate-300 hover:bg-slate-50 hover:text-slate-900 focus:ring-2 focus:ring-brand-500 focus:ring-offset-2 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700 dark:hover:bg-slate-700',
      ghost: 'bg-transparent text-slate-700 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100',
      danger: 'bg-red-600 text-white hover:bg-red-700 shadow-sm border border-transparent focus:ring-2 focus:ring-red-500 focus:ring-offset-2',
    };
    const sizes = {
      sm: 'h-8 px-3 text-sm',
      md: 'h-10 px-4 py-2 text-sm',
      lg: 'h-12 px-6 text-base',
    };

    // While it is working the button says so itself; the reason is only for a button that waits on the person.
    const reason = !isLoading && blockedReason ? blockedReason : null;
    const button = (
      <button
        ref={ref}
        disabled={disabled || isLoading || !!blockedReason}
        aria-describedby={reason ? reasonId : undefined}
        className={cn(
          'inline-flex items-center justify-center rounded-md font-medium transition-colors focus:outline-none disabled:opacity-50 disabled:cursor-not-allowed disabled:pointer-events-none',
          variants[variant],
          sizes[size],
          className
        )}
        {...props}
      >
        {isLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
        {children}
      </button>
    );
    if (!reason) return button;
    return (
      <span className={cn('inline-flex max-w-full flex-col gap-1', /\bw-full\b/.test(className ?? '') && 'w-full', /\bflex-1\b/.test(className ?? '') && 'flex-1')}>
        {button}
        <span id={reasonId} className="max-w-64 text-left text-xs font-normal text-slate-600 dark:text-slate-300">{reason}</span>
      </span>
    );
  }
);
Button.displayName = 'Button';
