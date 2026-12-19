/** Telegram's paper plane, drawn in currentColor. */
export function TelegramGlyph({ className = "size-6" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={className} fill="currentColor">
      <path d="M21.4 4.2 2.9 11.3c-1.3.5-1.2 1.2-.2 1.5l4.7 1.5 1.8 5.6c.2.6.4.8.9.8s.7-.2 1-.5l2.3-2.2 4.8 3.5c.9.5 1.5.2 1.7-.8l3.1-14.7c.3-1.3-.5-1.9-1.6-1.3Zm-3.3 3.4-8.6 7.8-.3 3.6-1.6-5 9.9-6.3c.5-.3.9-.1.6-.1Z" />
    </svg>
  );
}
