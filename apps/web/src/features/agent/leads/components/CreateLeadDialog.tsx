'use client';

import { createLeadAction } from '@/actions/leads/create';
import officeList from '@/components/ops/office-list.module.css';
import { Link } from '@/i18n/routing';
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Label,
} from '@interdomestik/ui';
import { Plus, UserRoundPlus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

import { LeadContactFields, type LeadKind } from './LeadContactFields';
import { leadContent, newLeadRequestKey } from './lead-request-key';

const DEFINITE_REFUSALS = new Set([
  'INVALID_PAYLOAD',
  'FORBIDDEN',
  'BRANCH_REQUIRED',
  'UNAUTHORIZED',
  'IDEMPOTENCY_KEY_REQUIRED',
]);

function readOptional(formData: FormData, key: string): string | undefined {
  const value = formData.get(key);
  return typeof value === 'string' && value.trim() ? value : undefined;
}

export function CreateLeadDialog({
  onSuccess,
  inline = false,
  registration = false,
}: Readonly<{ onSuccess?: () => void; inline?: boolean; registration?: boolean }>) {
  const t = useTranslations('agent.leads_pro.create');
  const tAgent = useTranslations('agent');
  const tHome = useTranslations('agent.home.registration');
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState<{ leadId?: string } | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  const [kind, setKind] = useState<LeadKind>('individual');
  const [consent, setConsent] = useState(false);
  const [pending, setPending] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  // The key belongs to the content, not to the answer: the same contact always goes out under the
  // same key, however often and after whatever answer; another contact gets its own.
  const requestKeys = useRef(new Map<string, string>());

  useEffect(() => {
    if (!registration || !open) return;
    dialogRef.current
      ?.querySelector<HTMLElement>(saved ? '[data-slot="dialog-title"]' : '[name="firstName"]')
      ?.focus();
  }, [open, registration, saved]);

  const reset = () => {
    setKind('individual');
    setConsent(false);
    setSaveError(null);
    requestKeys.current.clear();
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!consent || pending) return;
    const formData = new FormData(e.currentTarget);
    setSaveError(null);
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
      if (registration) {
        // The legacy wrapper passes action results through at runtime.
        const data = res.data;
        const leadId =
          data && 'leadId' in data && typeof data.leadId === 'string' ? data.leadId : undefined;
        setSaved({ leadId });
      } else {
        toast.success(t('success'));
        setOpen(false);
      }
      reset();
      router.refresh();
      onSuccess?.();
      return;
    }
    if (res?.code === 'POSSIBLE_DUPLICATE') setSaveError(t('errors.duplicate'));
    else if (DEFINITE_REFUSALS.has(res?.code ?? '')) setSaveError(t('errors.generic'));
    // Anything else, also no answer: the contact may be saved.
    else setSaveError(t('errors.unconfirmed'));
  };

  const form = (
    <form
      className={inline ? officeList.targets : undefined}
      onSubmit={handleSubmit}
      data-testid="create-lead-form"
    >
      <fieldset disabled={pending} className="m-0 min-w-0 space-y-4 border-0 p-0 py-2">
        <LeadContactFields kind={kind} onKindChange={setKind} registration={registration} />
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
            className="inline-flex min-h-11 items-center break-all underline"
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
        {saveError && (
          <p role="alert" className="text-sm text-destructive">
            {saveError}
          </p>
        )}
        <Button
          type="submit"
          className="h-auto min-h-11 w-full whitespace-normal py-2"
          disabled={!consent || pending}
          data-testid="lead-form-submit"
        >
          {pending ? t('submitting') : t('submit')}
        </Button>
      </fieldset>
    </form>
  );

  if (inline) return form;

  function dialogTitle() {
    if (saved) return tHome('saved');
    return registration ? tHome('start') : t('title');
  }

  return (
    <Dialog
      open={open}
      onOpenChange={next => {
        // The answer to a running save belongs to this contact, not to the next one.
        if (pending) return;
        setOpen(next);
        if (!next) {
          setSaved(null);
          reset();
        }
      }}
    >
      <DialogTrigger asChild>
        <Button
          className={
            registration
              ? 'h-auto min-h-[52px] w-full max-w-full gap-2.5 whitespace-normal py-2 text-base font-semibold'
              : 'h-auto min-h-11 max-w-full whitespace-normal py-2'
          }
          data-testid="new-lead-button"
        >
          {registration ? (
            <UserRoundPlus className="size-5 shrink-0" aria-hidden="true" />
          ) : (
            <Plus className="mr-2 size-4 shrink-0" aria-hidden="true" />
          )}
          {registration ? tHome('start') : t('trigger')}
        </Button>
      </DialogTrigger>
      <DialogContent
        ref={dialogRef}
        className={`${officeList.targets} max-h-[calc(100dvh_-_2_*_max(1rem,env(safe-area-inset-top),env(safe-area-inset-bottom)))] max-w-[min(32rem,calc(100%_-_2_*_max(0.5rem,env(safe-area-inset-left),env(safe-area-inset-right))))] overflow-y-auto rounded-lg p-4 [overflow-wrap:anywhere] [&>button]:grid [&>button]:place-items-center`}
        closeLabel={tAgent('activity_dialog.close')}
      >
        <DialogHeader className="pr-12 text-start">
          <DialogTitle tabIndex={registration ? -1 : undefined} className="leading-snug">
            {dialogTitle()}
          </DialogTitle>
          <DialogDescription className={saved ? 'sr-only' : undefined}>
            {t('description')}
          </DialogDescription>
        </DialogHeader>
        {saved ? (
          <div className="flex min-w-0 flex-wrap gap-2">
            <Button
              type="button"
              className="h-auto min-h-11 min-w-0 flex-[1_1_8rem] whitespace-normal py-2 text-center"
              data-testid="lead-form-again"
              onClick={() => setSaved(null)}
            >
              {tHome('again')}
            </Button>
            {saved.leadId && (
              <Button
                asChild
                variant="outline"
                className="h-auto min-h-11 min-w-0 flex-[1_1_8rem] whitespace-normal py-2 text-center"
              >
                <Link
                  href={{ pathname: '/agent/leads', query: { selected: saved.leadId } }}
                  prefetch={false}
                >
                  {tAgent('followUps.openLead')}
                </Link>
              </Button>
            )}
          </div>
        ) : (
          form
        )}
      </DialogContent>
    </Dialog>
  );
}
