import { ExternalLink } from 'lucide-react';
import { RESTAURANT_TERMS_PAGE } from '@shared/trivedi-account';
import { Ltr } from '@/components/layout/Ltr';
import { openRestaurantPage } from '@/lib/trivedi-account';

/** Where the terms can be read: shown as an address, so it can also be typed on a phone. */
export function TermsLink() {
  return (
    <a
      href={RESTAURANT_TERMS_PAGE}
      target="_blank"
      rel="noopener noreferrer"
      data-testid="setup-terms-link"
      className="ms-6 inline-flex min-h-8 items-center gap-1.5 text-sm font-medium text-foreground underline underline-offset-2"
      onClick={(event) => {
        event.preventDefault();
        openRestaurantPage(RESTAURANT_TERMS_PAGE);
      }}
    >
      <Ltr>{RESTAURANT_TERMS_PAGE.replace('https://', '')}</Ltr>
      <ExternalLink className="size-3.5" aria-hidden />
    </a>
  );
}
