'use client';

import { createLeadAction } from '@/actions/leads/create';
import officeList from '@/components/ops/office-list.module.css';
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Input,
  Label,
} from '@interdomestik/ui';
import { Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';

import { newLeadRequestKey } from './lead-request-key';

const TEAM_SIZES = ['1-10', '11-25', '26-50', '51-100', '100+'] as const;
const DEFINITE_REFUSALS = new Set([
  'INVALID_PAYLOAD',
  'FORBIDDEN',
  'BRANCH_REQUIRED',
  'UNAUTHORIZED',
  'IDEMPOTENCY_KEY_REQUIRED',
]);
type LeadKind = 'individual' | 'company';

function readOptional(formData: FormData, key: string): string | undefined {
  const value = formData.get(key);
  return typeof value === 'string' && value.trim() ? value : undefined;
}

export function CreateLeadDialog({ onSuccess }: Readonly<{ onSuccess?: () => void }>) {
  const t = useTranslations('agent.leads_pro.create');
  const tAgent = useTranslations('agent');
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<LeadKind>('individual');
  const [consent, setConsent] = useState(false);
  const [pending, setPending] = useState(false);
  // One key per dialog session: a double submit or a retry replays the same result.
  const [requestKey, setRequestKey] = useState(newLeadRequestKey);

  const reset = () => {
    setKind('individual');
    setConsent(false);
    setRequestKey(newLeadRequestKey());
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!consent || pending) return;
    const formData = new FormData(e.currentTarget);
    setPending(true);
    const res = await createLeadAction(
      {
        leadKind: kind,
        firstName: formData.get('firstName'),
        lastName: formData.get('lastName'),
        email: formData.get('email'),
        phone: formData.get('phone'),
        companyName: kind === 'company' ? readOptional(formData, 'companyName') : undefined,
        teamSize: kind === 'company' ? readOptional(formData, 'teamSize') : undefined,
        notes: readOptional(formData, 'notes'),
        consentConfirmed: consent,
      },
      requestKey
    )
      .catch(() => {
        toast.error(t('errors.unconfirmed'));
        return null;
      })
      .finally(() => setPending(false));

    if (!res) return;
    if (res.success) {
      toast.success(t('success'));
      setOpen(false);
      reset();
      router.refresh();
      onSuccess?.();
      return;
    }
    if (res.code === 'POSSIBLE_DUPLICATE') {
      // Already referred for review. The same key maps a repeat to that one review.
      toast.error(t('errors.duplicate'));
      return;
    }
    if (!DEFINITE_REFUSALS.has(res.code ?? '')) {
      // The contact may be saved: a retry keeps the key, so it cannot save it twice.
      // Only a changed form gets a new one: the server refused it because the key belongs to the
      // earlier contact, which may be saved.
      if (res.code === 'IDEMPOTENCY_KEY_REUSED') setRequestKey(newLeadRequestKey());
      toast.error(t('errors.unconfirmed'));
      return;
    }
    // A refusal ends this submission; an edited resubmission gets a new key.
    setRequestKey(newLeadRequestKey());
    toast.error(t('errors.generic'));
  };

  return (
    <Dialog
      open={open}
      onOpenChange={next => {
        // The answer to a running save belongs to this contact, not to the next one.
        if (pending) return;
        setOpen(next);
        if (!next) reset();
      }}
    >
      <DialogTrigger asChild>
        <Button
          className="h-auto min-h-11 max-w-full whitespace-normal py-2"
          data-testid="new-lead-button"
        >
          <Plus className="w-4 h-4 mr-2" aria-hidden="true" /> {t('trigger')}
        </Button>
      </DialogTrigger>
      <DialogContent
        className={`${officeList.targets} max-h-[calc(100dvh_-_2_*_max(1rem,env(safe-area-inset-top),env(safe-area-inset-bottom)))] max-w-[min(32rem,calc(100%_-_2_*_max(0.5rem,env(safe-area-inset-left),env(safe-area-inset-right))))] overflow-y-auto rounded-lg p-4 [overflow-wrap:anywhere] [&>button]:grid [&>button]:place-items-center`}
        closeLabel={tAgent('activity_dialog.close')}
      >
        <DialogHeader className="pr-12 text-start">
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{t('description')}</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} data-testid="create-lead-form">
          <fieldset disabled={pending} className="m-0 min-w-0 space-y-4 border-0 p-0 py-2">
            <fieldset className="grid grid-cols-2 gap-2" data-testid="lead-form-kind">
              <legend className="mb-2 text-sm font-medium">{t('kind.label')}</legend>
              {(['individual', 'company'] as const).map(option => (
                <label
                  key={option}
                  className="flex min-h-[44px] cursor-pointer items-center gap-2 rounded-md border px-3 text-sm has-[:checked]:border-primary"
                >
                  <input
                    type="radio"
                    name="leadKind"
                    value={option}
                    checked={kind === option}
                    onChange={() => setKind(option)}
                    data-testid={`lead-form-kind-${option}`}
                  />
                  {t(`kind.${option}`)}
                </label>
              ))}
            </fieldset>
            {kind === 'company' && (
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="grid gap-2">
                  <Label htmlFor="companyName">{t('fields.companyName')}</Label>
                  <Input
                    id="companyName"
                    name="companyName"
                    required
                    data-testid="lead-form-company"
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="teamSize">{t('fields.teamSize')}</Label>
                  <select
                    id="teamSize"
                    name="teamSize"
                    defaultValue=""
                    className="flex min-h-[44px] w-full rounded-md border bg-background px-3 text-sm"
                    data-testid="lead-form-team-size"
                  >
                    <option value="">{t('fields.teamSizePlaceholder')}</option>
                    {TEAM_SIZES.map(size => (
                      <option key={size} value={size}>
                        {size}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-2">
                <Label htmlFor="firstName">{t('fields.firstName')}</Label>
                <Input id="firstName" name="firstName" required data-testid="lead-form-firstname" />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="lastName">{t('fields.lastName')}</Label>
                <Input id="lastName" name="lastName" required data-testid="lead-form-lastname" />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="email">{t('fields.email')}</Label>
                <Input
                  id="email"
                  name="email"
                  type="email"
                  required
                  data-testid="lead-form-email"
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="phone">{t('fields.phone')}</Label>
                <Input id="phone" name="phone" type="tel" required data-testid="lead-form-phone" />
              </div>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="notes">{t('fields.notes')}</Label>
              <Input id="notes" name="notes" data-testid="lead-form-notes" />
            </div>
            <section
              aria-labelledby="lead-notice-title"
              className="space-y-2 rounded-md border bg-muted/40 p-3 text-sm"
              data-testid="lead-form-notice"
            >
              <h3 id="lead-notice-title" className="font-medium">
                {t('notice.title')}
              </h3>
              <p id="lead-notice-body">{t('notice.body')}</p>
              <a
                href="mailto:privacy@interdomestik.com"
                className="inline-flex items-center underline"
              >
                privacy@interdomestik.com
              </a>
              {kind === 'company' && <p>{t('notice.company')}</p>}
            </section>
            <div className="flex items-start gap-3">
              <Checkbox
                id="leadConsent"
                className="size-11 shrink-0"
                checked={consent}
                onCheckedChange={value => setConsent(value === true)}
                aria-required="true"
                aria-describedby="lead-notice-body"
                data-testid="lead-form-consent"
              />
              <Label htmlFor="leadConsent" className="text-sm leading-snug">
                {t('notice.attestation')}
              </Label>
            </div>
            <Button
              type="submit"
              className="w-full"
              disabled={!consent || pending}
              data-testid="lead-form-submit"
            >
              {pending ? t('submitting') : t('submit')}
            </Button>
          </fieldset>
        </form>
      </DialogContent>
    </Dialog>
  );
}
