import { readPublicContactCountry } from '@/lib/public-contact-country';
import { getSupportContacts } from '@/lib/support-contacts';
import { Button } from '@interdomestik/ui';
import { MessageCircle, Phone } from 'lucide-react';
import { getServicesPageContactModel } from './_core';

type OfficeActionProps = Readonly<{ label: string; locale: string }>;

async function readOfficeContact(locale: string) {
  const { phoneDisplay, whatsappHref } = getSupportContacts({
    locale,
    tenantId: await readPublicContactCountry(),
  });
  return getServicesPageContactModel({ phone: phoneDisplay, whatsapp: whatsappHref });
}

export async function OfficeCall({ label, locale }: OfficeActionProps) {
  const contact = await readOfficeContact(locale);
  return (
    <a href={contact.telHref}>
      <Button variant="outline" size="xl" className="h-14 px-10 font-bold border-2">
        <Phone className="mr-2 h-5 w-5" />
        {label}
      </Button>
    </a>
  );
}

export async function OfficeWhatsapp({ label, locale }: OfficeActionProps) {
  const contact = await readOfficeContact(locale);
  if (!contact.whatsapp) return null;
  return (
    <a href={contact.whatsapp}>
      <Button
        size="xl"
        variant="outline"
        className="h-14 px-10 border-white/70 bg-transparent text-white hover:bg-white/10 font-bold"
      >
        <MessageCircle className="mr-2 h-5 w-5" />
        {label}
      </Button>
    </a>
  );
}
