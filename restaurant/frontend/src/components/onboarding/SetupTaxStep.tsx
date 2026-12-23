'use client';

import { useState } from 'react';
import { Percent } from 'lucide-react';
import toast from 'react-hot-toast';
import { useTranslations } from 'use-intl';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import api from '@/lib/api';
import { getCountryByCode } from '@/lib/countries';
import { parseSalesTaxRate, salesTaxPayload } from '@/lib/sales-tax';

/** Asked once, right after setup is saved, in countries that add tax to the menu price. */
export function SetupTaxStep({
  authToken,
  country,
  onDone,
}: {
  authToken: string;
  country: string;
  onDone: () => void;
}) {
  const t = useTranslations('setup');
  const tAccount = useTranslations('trivediAccount');
  const [typed, setTyped] = useState('');
  const [wrong, setWrong] = useState(false);
  const [saving, setSaving] = useState(false);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    const rate = parseSalesTaxRate(typed);
    setWrong(rate === null);
    if (rate === null) return;
    setSaving(true);
    try {
      const name = getCountryByCode(country)?.taxName || 'Sales Tax';
      await api.post('/tax-packs/manual-config', salesTaxPayload(name, rate), {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      onDone();
    } catch {
      toast.error(t('taxSaveFailed'));
      setSaving(false);
    }
  };

  return (
    <form onSubmit={save} className="space-y-6" data-testid="setup-tax-step" noValidate>
      <div className="text-center">
        <div className="mx-auto mb-3 flex size-11 items-center justify-center rounded-xl bg-primary/10">
          <Percent className="size-5 text-primary" aria-hidden />
        </div>
        <h2 className="mb-2 text-xl font-semibold">{t('taxTitle')}</h2>
        <p className="text-sm text-muted-foreground">{t('taxHint')}</p>
      </div>
      <div className="space-y-2">
        <Label htmlFor="setup-tax-rate">{t('taxLabel')}</Label>
        <Input
          id="setup-tax-rate"
          inputMode="decimal"
          autoComplete="off"
          autoFocus
          value={typed}
          onChange={(event) => {
            setTyped(event.target.value.slice(0, 8));
            setWrong(false);
          }}
          placeholder="8.25"
          aria-invalid={wrong}
          aria-describedby={wrong ? 'setup-tax-wrong' : undefined}
          dir="ltr"
          className="h-14 text-center text-2xl tabular-nums"
        />
        {wrong && (
          <p id="setup-tax-wrong" role="alert" className="text-sm font-medium text-rd-red-text">
            {t('taxInvalid')}
          </p>
        )}
      </div>
      <Button
        type="submit"
        size="lg"
        className="min-h-12 w-full"
        disabled={saving || !typed.trim()}
      >
        {t('continue')}
      </Button>
      <Button
        type="button"
        size="lg"
        variant="outline"
        className="min-h-12 w-full"
        disabled={saving}
        data-testid="setup-tax-later"
        onClick={onDone}
      >
        {tAccount('later')}
      </Button>
    </form>
  );
}
