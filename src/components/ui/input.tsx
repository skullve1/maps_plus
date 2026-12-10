import { forwardRef, type InputHTMLAttributes } from "react";
import { cn } from "@/lib/cn";

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  function Input({ className, ...props }, ref) {
    return (
      <input
        ref={ref}
        className={cn(
          "flex h-11 w-full rounded-xl border border-line bg-raised px-4 py-2 text-sm text-fg placeholder:text-fg-faint focus-visible:border-brand-fg",
          className
        )}
        {...props}
      />
    );
  }
);
