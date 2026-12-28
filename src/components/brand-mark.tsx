import { cn } from "@/lib/utils";

/** The public SVG is the single source for the web and installed-app mark. */
export function BrandMark({ className, size = 40 }: { className?: string; size?: number }) {
  return (
    <img
      data-ne-brand="lazo"
      src="/brand-mark.svg?v=3"
      alt=""
      aria-hidden="true"
      width={size}
      height={size}
      className={cn("brand-mark shrink-0", className)}
      decoding="async"
    />
  );
}
