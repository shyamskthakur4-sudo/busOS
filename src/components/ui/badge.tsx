import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium tracking-tight transition-colors',
  {
    variants: {
      variant: {
        default: 'bg-zinc-950 text-white',
        secondary: 'bg-zinc-100 text-zinc-700',
        outline: 'bg-zinc-50 text-zinc-700 ring-1 ring-inset ring-black/[0.08]',
        available: 'bg-emerald-50 text-emerald-700',
        booked: 'bg-zinc-100 text-zinc-600',
        locked: 'bg-amber-50 text-amber-800',
        femaleOnly: 'bg-rose-50 text-rose-700',
        maleOnly: 'bg-sky-50 text-sky-700',
        destructive: 'bg-red-50 text-red-700',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
);

const DOT_COLOR_MAP: Record<string, string> = {
  default: 'bg-white',
  secondary: 'bg-zinc-400',
  outline: 'bg-zinc-500',
  available: 'bg-emerald-500',
  booked: 'bg-zinc-400',
  locked: 'bg-amber-500',
  femaleOnly: 'bg-rose-500',
  maleOnly: 'bg-sky-500',
  destructive: 'bg-red-500',
};

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {
  dot?: boolean;
}

export function Badge({
  className,
  variant = 'default',
  dot = false,
  children,
  ...props
}: BadgeProps) {
  return (
    <span className={cn(badgeVariants({ variant }), className)} {...props}>
      {dot && (
        <span
          className={cn(
            'size-1.5 shrink-0 rounded-full',
            DOT_COLOR_MAP[variant ?? 'default'] ?? 'bg-zinc-400',
          )}
          aria-hidden="true"
        />
      )}
      {children}
    </span>
  );
}

export { badgeVariants };
