import { cn } from "@/lib/utils";

/**
 * Presentational: the ViTAH wordmark and its descriptor ("TECNOLOGÍA PARA
 * VIVIR MEJOR") on the grafito pages (the login, a page-wide notice, choosing
 * one's password). `as="h1"` when the wordmark is the page's heading; `large`
 * on the pages that are a form.
 */
export default function BrandMark({
  descriptor,
  as: Tag = "p",
  large = false,
}: {
  descriptor?: string;
  as?: "h1" | "p";
  large?: boolean;
}) {
  return (
    <div className="flex flex-col items-center text-center">
      <Tag
        className={cn(
          "font-sans leading-none font-light tracking-[0.15em]",
          large ? "text-[40px] sm:text-[56px]" : "text-[32px] sm:text-[40px]",
        )}
      >
        ViTAH
      </Tag>
      {descriptor && <p className="mt-3 text-xs tracking-[0.25em] text-verde-oliva-light uppercase">{descriptor}</p>}
    </div>
  );
}

/** The grafito page those stand on, always dark, its content centred. */
export function BrandScreen({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <main
      className={cn(
        "dark flex min-h-svh flex-col items-center justify-center bg-grafito px-6 py-10 text-blanco-calido",
        className,
      )}
    >
      {children}
    </main>
  );
}
