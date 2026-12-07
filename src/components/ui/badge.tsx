import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-xs font-semibold tracking-tight transition-colors',
  {
    variants: {
      variant: {
        default: 'border-primary/20 bg-primary text-primary-foreground',
        secondary: 'border-border bg-secondary text-secondary-foreground',
        outline: 'border-border bg-card text-foreground',
        available:
          'border-emerald-700/30 bg-emerald-50 text-emerald-900',
        booked: 'border-slate-700/30 bg-slate-200 text-slate-900',
        locked: 'border-amber-700/30 bg-amber-50 text-amber-900',
        femaleOnly: 'border-rose-700/30 bg-rose-50 text-rose-900',
        maleOnly: 'border-sky-700/30 bg-sky-50 text-sky-900',
        destructive: 'border-red-700/30 bg-red-50 text-red-900',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <span className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}

export { badgeVariants };
