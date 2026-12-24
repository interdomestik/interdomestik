import type { Meta, StoryObj } from '@storybook/react';
import { FileText, MessageCircle, Scale } from 'lucide-react';

import { Alert, AlertDescription } from './alert';
import { Button } from './button';
import { Card } from './card';
import { FilterBar } from './filter-bar';
import { Input } from './input';
import { MembershipCard } from './membership-card';
import { PageHead } from './page-head';
import { PublicBenefits, PublicClosing, PublicMembership, PublicTrust } from './public-sections';
import { Row, RowList } from './row';
import { StateBlock } from './state-block';
import { Status } from './status';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './tabs';

type Language = 'sq' | 'mk';

/* The words are examples. Sentences about the service are placeholders, not claims. */
function words(language: Language) {
  return (sq: string, mk: string) => (language === 'sq' ? sq : mk);
}

export function OfficeParts({ language }: Readonly<{ language: Language }>) {
  const t = words(language);
  const mine = t('Radha ime', 'Моја редица');
  return (
    <div data-wp18-theme="staff" data-density="work" lang={language} className="bg-background p-5">
      <PageHead
        title={t('Aksident rrugor', 'Сообраќајна незгода')}
        back={{ href: '#', label: t('Rastet', 'Случаи') }}
        status={<Status tone="turn">{t('Radha juaj', 'Ваш ред')}</Status>}
        description={t('Kontrolloni dokumentet e reja.', 'Проверете ги новите документи.')}
        action={<Button size="xl">{t('Hapni detyrën', 'Отворете ја задачата')}</Button>}
      />
      <FilterBar
        search={{ name: 'q', label: t('Rasti ose anëtari', 'Случај или член'), value: 'Arta' }}
        clear={{ href: '#', label: t('Pastroni', 'Исчистете') }}
        filters={[
          {
            name: 'queue',
            label: t('Caktimi', 'Доделување'),
            value: 'mine',
            options: [
              { value: '', label: t('Të gjitha', 'Сите') },
              { value: 'mine', label: mine },
            ],
          },
          {
            name: 'status',
            label: t('Statusi', 'Статус'),
            value: '',
            options: [{ value: '', label: t('Të gjitha statuset', 'Сите статуси') }],
          },
        ]}
        filtersLabel={t('Filtrat', 'Филтри')}
        submitLabel={t('Zbatoni', 'Применете')}
      />
      <Tabs defaultValue="a" className="mb-4">
        <TabsList>
          <TabsTrigger value="a">{t('Detyra', 'Задача')}</TabsTrigger>
          <TabsTrigger value="b">{t('Dokumentet', 'Документи')}</TabsTrigger>
        </TabsList>
        <TabsContent value="a">{t('Një detyrë e hapur.', 'Една отворена задача.')}</TabsContent>
        <TabsContent value="b">{t('Dy dokumente.', 'Два документа.')}</TabsContent>
      </Tabs>
      <div className="grid gap-4">
        <Card className="overflow-hidden">
          <Table scrollLabel={t('Rastet', 'Случаи')}>
            <TableHeader>
              <TableRow>
                <TableHead>{t('Rasti', 'Случај')}</TableHead>
                <TableHead>{t('Statusi', 'Статус')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow>
                <TableCell>Arta Shembull</TableCell>
                <TableCell>
                  <Status tone="waiting">{t('Në pritje', 'Се чека')}</Status>
                </TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </Card>
        <Card>
          <RowList>
            <Row
              title={t('Fatura e servisit', 'Фактура од сервис')}
              detail={t('U ngarkua sot', 'Поставена денес')}
              icon={<FileText />}
              status={<Status tone="done">{t('U pranua', 'Прифатена')}</Status>}
              href="#"
            />
            <Row title={t('Mesazhet', 'Пораки')} icon={<MessageCircle />} href="#" />
          </RowList>
        </Card>
        <div className="flex flex-wrap gap-3">
          <Button>{t('Ruani', 'Зачувајте')}</Button>
          <Button variant="secondary">{t('Shtoni dokument', 'Додајте документ')}</Button>
          <Button variant="outline">{t('Kthehuni', 'Назад')}</Button>
          <Button variant="destructive">{t('Refuzoni', 'Одбијте')}</Button>
          <Button loading loadingLabel={t('Po ruhet', 'Се зачувува')}>
            {t('Ruani ndryshimet', 'Зачувајте ги промените')}
          </Button>
        </div>
        <Input aria-label={t('Emri', 'Име')} placeholder={t('Emri', 'Име')} />
        <Alert variant="warning">
          <AlertDescription className="text-base">
            {t('Afati ende i pakonfirmuar.', 'Рокот сè уште не е потврден.')}
          </AlertDescription>
        </Alert>
        <Alert variant="destructive">
          <AlertDescription className="text-base">
            {t('Nuk u ruajt. Teksti juaj është këtu.', 'Не е зачувано. Вашиот текст е тука.')}
          </AlertDescription>
        </Alert>
        <div className="flex flex-wrap gap-2">
          <Status tone="attention">{t('Shikoni', 'Погледнете')}</Status>
          <Status tone="failed">{t('Dështoi', 'Не успеа')}</Status>
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          <StateBlock
            kind="empty"
            title={t('Asnjë rast', 'Нема случаи')}
            description={t('Ndryshoni filtrat.', 'Променете ги филтрите.')}
          />
          <StateBlock
            kind="error"
            title={t('Lista nuk u hap', 'Списокот не се отвори')}
            description={t('Asgjë nuk humbi.', 'Ништо не е изгубено.')}
            action={
              <Button variant="outline">{t('Provoni përsëri', 'Обидете се повторно')}</Button>
            }
          />
          <StateBlock kind="waiting" title={t('Po hapet lista', 'Списокот се отвора')} />
        </div>
      </div>
    </div>
  );
}

export function PublicParts({ language }: Readonly<{ language: Language }>) {
  const t = words(language);
  const line = t('Një rresht i konfirmuar.', 'Еден потврден ред.');
  return (
    <div data-wp18-theme="public" lang={language} className="grid gap-12 bg-card p-5">
      <PublicBenefits
        title={t('Përfitimet: çfarë fiton personi', 'Придобивки: што добива лицето')}
        intro={t('Një fjali me fjalë konkrete.', 'Една реченица со конкретни зборови.')}
        items={[
          { icon: <Scale />, title: t('Përfitimi 1', 'Придобивка 1'), text: line },
          { icon: <FileText />, title: t('Përfitimi 2', 'Придобивка 2'), text: line },
          { icon: <MessageCircle />, title: t('Përfitimi 3', 'Придобивка 3'), text: line },
        ]}
      />
      <PublicMembership
        title={t('Anëtarësia: çfarë përfshin', 'Членство: што вклучува')}
        facts={[
          t('Fakti i konfirmuar 1', 'Потврден факт 1'),
          t('Fakti i konfirmuar 2', 'Потврден факт 2'),
        ]}
        action={{ href: '#', label: t('Shikoni anëtarësinë', 'Погледнете го членството') }}
        card={{
          label: t('Anëtarësia', 'Членство'),
          title: t('Emri i anëtarit', 'Име на член'),
          detail: t('Karta vlen sa zgjat anëtarësia', 'Картичката важи додека трае членството'),
          sampleLabel: t('Shembull', 'Пример'),
        }}
      />
      <PublicTrust
        title={t('Çfarë mund të kontrollohet', 'Што може да се провери')}
        facts={[
          { title: t('Kush jemi', 'Кои сме'), text: line },
          { title: t('Çfarë nuk bëjmë', 'Што не правиме'), text: line },
        ]}
      />
      <PublicClosing
        title={t('Një fjali dhe një veprim.', 'Една реченица и едно дејство.')}
        action={{ href: '#', label: t('Nisni një rast', 'Започнете случај') }}
        contact={{ href: '#', label: t('Na kontaktoni', 'Контактирајте нè') }}
      />
      <div className="grid gap-4 md:grid-cols-2">
        <MembershipCard
          tone="attention"
          label={t('Anëtarësia', 'Членство')}
          title={t('Përfundon së shpejti', 'Наскоро завршува')}
          href="#"
        />
        <MembershipCard
          tone="inactive"
          label={t('Anëtarësia', 'Членство')}
          title={t('Nuk është aktive', 'Не е активно')}
        />
      </div>
    </div>
  );
}

const meta = {
  title: 'Design standard 1.0',
  component: OfficeParts,
  argTypes: { language: { control: 'radio', options: ['sq', 'mk'] } },
  args: { language: 'sq' },
} satisfies Meta<typeof OfficeParts>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Office: Story = {};
export const Public: Story = { render: args => <PublicParts {...args} /> };
