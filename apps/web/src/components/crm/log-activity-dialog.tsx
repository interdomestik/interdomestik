'use client';

import { logActivity, logLeadActivity } from '@/actions/activities';
import officeList from '@/components/ops/office-list.module.css';
import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@interdomestik/ui/components/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@interdomestik/ui/components/dialog';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@interdomestik/ui/components/form';
import { Input } from '@interdomestik/ui/components/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@interdomestik/ui/components/select';
import { Textarea } from '@interdomestik/ui/components/textarea';
import { Plus, SquarePen } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { z } from 'zod';

const formSchema = z.object({
  type: z.enum(['call', 'email', 'meeting', 'note', 'other']),
  subject: z.string().min(1, 'Subject is required'),
  description: z.string().optional(),
});

interface LogActivityDialogProps {
  entityId: string;
  entityName?: string;
  office?: boolean;
  entityType?: 'member' | 'lead';
  homeTriggerLabel?: string;
}

export function LogActivityDialog({
  entityId,
  entityName,
  entityType = 'member',
  office = false,
  homeTriggerLabel,
}: Readonly<LogActivityDialogProps>) {
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState({ entityId, entityName, entityType });
  const router = useRouter();
  const t = useTranslations('agent.activity_dialog');

  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      type: 'call',
      subject: '',
      description: '',
    },
  });

  function handleOpenChange(nextOpen: boolean) {
    if (nextOpen) {
      if (form.formState.isSubmitting) return;
      if (target.entityId !== entityId || target.entityType !== entityType) form.reset();
      setTarget({ entityId, entityName, entityType });
    }
    setOpen(nextOpen);
  }

  async function onSubmit(values: z.infer<typeof formSchema>) {
    let result;

    if (target.entityType === 'member') {
      result = await logActivity({
        memberId: target.entityId,
        ...values,
      });
    } else {
      result = await logLeadActivity({
        leadId: target.entityId,
        ...values,
      });
    }

    // Server actions keep `error: undefined` on success, so the outcome is read from `success`.
    if (!result?.success) {
      toast.error(t('error'));
      return;
    }
    toast.success(t('success'));
    setOpen(false);
    form.reset();
    router.refresh();
  }

  const triggerClassName = () => {
    if (homeTriggerLabel) {
      return 'h-auto min-h-[51px] w-full gap-2.5 whitespace-normal py-2 text-base font-semibold';
    }
    if (office) {
      return 'h-auto min-h-9 max-w-full whitespace-normal py-1.5 text-start';
    }
    return undefined;
  };
  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button
          size={homeTriggerLabel ? 'default' : 'sm'}
          data-testid={homeTriggerLabel ? 'agent-home-log-conversation' : undefined}
          className={triggerClassName()}
        >
          {homeTriggerLabel ? (
            <SquarePen aria-hidden="true" className="size-4 shrink-0" />
          ) : (
            <Plus aria-hidden="true" className="mr-2 size-4 shrink-0" />
          )}
          <span className="min-w-0 break-words">{homeTriggerLabel ?? t('trigger')}</span>
        </Button>
      </DialogTrigger>
      <DialogContent
        closeLabel={t('close')}
        className={
          homeTriggerLabel
            ? `${officeList.targets} max-h-[calc(100dvh_-_2rem)] max-w-[min(32rem,calc(100%_-_1rem))] overflow-y-auto rounded-lg p-4 [overflow-wrap:anywhere]`
            : undefined
        }
      >
        <DialogHeader>
          <DialogTitle>{homeTriggerLabel ?? t('title')}</DialogTitle>
          <DialogDescription>
            {target.entityName && (
              <>
                <strong className="mb-1 block pt-2 text-base font-bold text-foreground [overflow-wrap:anywhere]">
                  {target.entityName}
                </strong>{' '}
              </>
            )}
            {office
              ? t('officeHint')
              : t('description', { entityType: t(`entity_type.${target.entityType}`) })}
          </DialogDescription>
        </DialogHeader>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <div
              className={
                homeTriggerLabel ? 'grid min-w-0 gap-4 sm:grid-cols-2' : 'grid grid-cols-2 gap-4'
              }
            >
              <FormField
                control={form.control}
                name="type"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('fields.type.label')}</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue placeholder={t('fields.type.placeholder')} />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="call">{t('types.call')}</SelectItem>
                        <SelectItem value="email">{t('types.email')}</SelectItem>
                        <SelectItem value="meeting">{t('types.meeting')}</SelectItem>
                        {office ? null : <SelectItem value="note">{t('types.note')}</SelectItem>}
                        <SelectItem value="other">{t('types.other')}</SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="subject"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('fields.subject.label')}</FormLabel>
                    <FormControl>
                      <Input placeholder={t('fields.subject.placeholder')} {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            <FormField
              control={form.control}
              name="description"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('fields.description.label')}</FormLabel>
                  <FormControl>
                    <Textarea
                      placeholder={t('fields.description.placeholder')}
                      className="resize-none"
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <DialogFooter>
              <Button type="submit" disabled={form.formState.isSubmitting}>
                {t('save')}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
