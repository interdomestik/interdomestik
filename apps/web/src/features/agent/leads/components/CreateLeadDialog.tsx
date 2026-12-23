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
import { useState, useRef } from 'react';
import { toast } from 'sonner';

import { leadContent, newLeadRequestKey } from './lead-request-key';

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
  // The key belongs to the content, not to the answer: the same contact always goes out under the
  // same key, however often and after whatever answer; another contact gets its own.
  const requestKeys = useRef(new Map<string, string>());

  const reset = () => {
    setKind('individual');
    setConsent(false);
    requestKeys.current.clear();
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!consent || pending) return;
    const formData = new FormData(e.currentTarget);
    setPending(true);
    const payload = {
      leadKind: kind,
      firstName: formData.get('firstName'),
      lastName: formData.get('lastName'),
      email: formData.get('email'),
      phone: formData.get('phone'),
      companyName: kind === 'company' ? readOptional(formData, 'companyName') : undefined,
      teamSize: kind === 'company' ? readOptional(formData, 'teamSize') : undefined,
      notes: readOptional(formData, 'notes'),
      consentConfirmed: consent,
    };
    const content = leadContent(payload);
    const requestKey = requestKeys.current.get(content) ?? newLeadRequestKey();
    requestKeys.current.set(content, requestKey);
    const res = await createLeadAction(payload, requestKey).catch(() => null);
    setPending(false);

    if (res?.success) {
      toast.success(t('success'));
      setOpen(false);
      reset();
      router.refresh();
      onSuccess?.();
      return;
    }
    if (res?.code === 'POSSIBLE_DUPLICATE') toast.error(t('errors.duplicate'));
    else if (DEFINITE_REFUSALS.has(res?.code ?? '')) toast.error(t('errors.generic'));
    // Anything else, also no answer: the contact may be saved.
    else toast.error(t('errors.unconfirmed'));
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
            {/* Kept in the form, so switching the kind and back loses nothing. */}
            <fieldset
              disabled={kind !== 'company'}
              hidden={kind !== 'company'}
              className="m-0 min-w-0 border-0 p-0"
            >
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
            </fieldset>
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
