import * as React from 'react';
import { cn } from '@/lib/utils';
import { DateTimeInput12, TimeInput12 } from './TimeInput12';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  error?: string;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, error, ...props }, ref) => {
    // Times are always entered on the 12-hour clock, whatever the computer's language settings.
    if (props.type === 'time') return <TimeInput12 ref={ref} className={className} error={error} {...(props as any)} />;
    if (props.type === 'datetime-local') return <DateTimeInput12 ref={ref} className={className} error={error} {...(props as any)} />;
    return (
      <div className="w-full">
        <input
          ref={ref}
          className={cn(
            'flex h-10 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500 disabled:opacity-75 transition-colors dark:bg-slate-800 dark:text-slate-100 dark:border-slate-700 dark:placeholder:text-slate-500 dark:disabled:bg-slate-900',
            error && 'border-red-500 focus:ring-red-500 focus:border-red-500',
            className
          )}
          {...props}
        />
        {error && <p className="mt-1 text-xs text-red-600 font-medium">{error}</p>}
      </div>
    );
  }
);
Input.displayName = 'Input';
