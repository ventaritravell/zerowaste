/** Top of a page for someone new: a picture, the page's name and one sentence on what it's for. */
export function PageIntro({ picture, title, children }: { picture: string; title: string; children: React.ReactNode }) {
  return (
    <header className="flex items-center gap-4">
      <span aria-hidden className="grid size-16 shrink-0 place-items-center rounded-[1.25rem] bg-white shadow-sm">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={picture} alt="" className="size-11" />
      </span>
      <div className="min-w-0">
        <h1 className="font-display text-3xl font-black tracking-tight lg:text-4xl">{title}</h1>
        <p className="mt-0.5 max-w-3xl text-ink-soft">{children}</p>
      </div>
    </header>
  );
}
