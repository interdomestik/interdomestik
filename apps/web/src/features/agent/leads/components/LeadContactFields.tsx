import { Input, Label } from '@interdomestik/ui';
import { useTranslations } from 'next-intl';

const REGISTRATION_FIELDS = ['phone', 'email'] as const;
const CONTACT_FIELDS = ['email', 'phone'] as const;
const TEAM_SIZES = ['1-10', '11-25', '26-50', '51-100', '100+'] as const;
export type LeadKind = 'individual' | 'company';

export function LeadContactFields({
  kind,
  onKindChange,
  registration,
}: Readonly<{
  kind: LeadKind;
  onKindChange: (kind: LeadKind) => void;
  registration: boolean;
}>) {
  const t = useTranslations('agent.leads_pro.create');
  const tHome = useTranslations('agent.home.registration');
  const kindField = (
    <fieldset
      className="m-0 grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))] gap-2 p-0"
      data-testid="lead-form-kind"
    >
      <legend className="mb-2 text-sm font-medium">{t('kind.label')}</legend>
      {(['individual', 'company'] as const).map(option => (
        <label
          key={option}
          className="flex min-h-[44px] cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm has-[:checked]:border-primary"
        >
          <input
            type="radio"
            name="leadKind"
            value={option}
            checked={kind === option}
            onChange={() => onKindChange(option)}
            data-testid={`lead-form-kind-${option}`}
          />
          {t(`kind.${option}`)}
        </label>
      ))}
    </fieldset>
  );
  // Keep the inputs mounted when their kind or disclosure changes.
  const companyFields = (
    <fieldset
      disabled={kind !== 'company'}
      hidden={kind !== 'company'}
      className="m-0 min-w-0 border-0 p-0"
    >
      <div className="grid min-w-0 gap-4 sm:grid-cols-2">
        <div className="grid min-w-0 gap-2">
          <Label htmlFor="companyName">{t('fields.companyName')}</Label>
          <Input id="companyName" name="companyName" required data-testid="lead-form-company" />
        </div>
        <div className="grid min-w-0 gap-2">
          <Label htmlFor="teamSize">{t('fields.teamSize')}</Label>
          <select
            id="teamSize"
            name="teamSize"
            defaultValue=""
            className="flex min-h-[44px] w-full min-w-0 rounded-md border bg-background px-3 text-sm"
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
  );
  const notesField = (
    <div className="grid min-w-0 gap-2">
      <Label htmlFor="notes">{t('fields.notes')}</Label>
      <Input id="notes" name="notes" data-testid="lead-form-notes" />
    </div>
  );
  const requiredFields = (
    <div className={registration ? 'grid min-w-0 gap-3' : 'grid min-w-0 gap-4 sm:grid-cols-2'}>
      <div
        className={
          registration
            ? 'grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,7rem),1fr))] gap-3'
            : 'contents'
        }
      >
        <div className="grid min-w-0 gap-2">
          <Label htmlFor="firstName">{t('fields.firstName')}</Label>
          <Input id="firstName" name="firstName" required data-testid="lead-form-firstname" />
        </div>
        <div className="grid min-w-0 gap-2">
          <Label htmlFor="lastName">{t('fields.lastName')}</Label>
          <Input id="lastName" name="lastName" required data-testid="lead-form-lastname" />
        </div>
      </div>
      {(registration ? REGISTRATION_FIELDS : CONTACT_FIELDS).map(field => (
        <div className="grid min-w-0 gap-2" key={field}>
          <Label htmlFor={field}>{t(`fields.${field}`)}</Label>
          <Input
            id={field}
            name={field}
            type={field === 'email' ? 'email' : 'tel'}
            required
            data-testid={`lead-form-${field}`}
          />
        </div>
      ))}
    </div>
  );

  return registration ? (
    <>
      {requiredFields}
      <details
        className="min-w-0 rounded-md border px-3 pb-1 [overflow-wrap:anywhere]"
        data-testid="lead-form-details"
        onInvalidCapture={event => {
          // Reveal invalid company fields so native validation can focus them.
          event.currentTarget.open = true;
        }}
      >
        <summary className="min-h-11 cursor-pointer py-3 font-semibold text-primary">
          {tHome('details')}
        </summary>
        <div className="space-y-3 pb-2">
          {kindField}
          {companyFields}
          {notesField}
        </div>
      </details>
    </>
  ) : (
    <>
      {kindField}
      {companyFields}
      {requiredFields}
      {notesField}
    </>
  );
}
