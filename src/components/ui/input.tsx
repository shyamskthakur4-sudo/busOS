import * as React from 'react';
import { cn } from '@/lib/utils';

export type InputProps = React.InputHTMLAttributes<HTMLInputElement>;

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type = 'text', ...props }, ref) => {
    return (
      <input
        type={type}
        ref={ref}
        className={cn(
          'flex h-9 w-full rounded-lg border border-zinc-200/90 bg-white px-3 py-1.5 text-sm text-zinc-950 shadow-[0_1px_2px_rgba(0,0,0,0.02)] transition-colors placeholder:text-zinc-400 hover:border-zinc-300 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-zinc-950 disabled:cursor-not-allowed disabled:bg-zinc-50 disabled:text-zinc-500 aria-invalid:border-red-500',
          className,
        )}
        {...props}
      />
    );
  },
);
Input.displayName = 'Input';
