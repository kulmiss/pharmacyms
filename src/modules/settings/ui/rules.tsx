"use client";
// Settings, tab Rules: the numbers and the rules of the pharmacy.
import { useState } from "react";
import { Alert, Button, Field, Input, Select, Toggle } from "@/components/ui";
import { NIGHT_ENDS } from "@/lib/dates";
import { type Settings, useSave, numberOrEmpty } from "@/modules/settings/ui/shared";

export function Rules({ s, info, onSaved }: { s: Settings["settings"]; info: Settings; onSaved: () => void }) {
  // The number fields hold text while the person types.
  const [f, setF] = useState<{
    summaryOn: boolean;
    summaryHour: number;
    backupMessage: boolean;
    backupFile: boolean;
    watchOnTelegram: boolean;
    accountantEmail: string;
    idleLogoutMinutes: number | string;
  }>({
    summaryOn: s.dailySummary.on,
    summaryHour: s.dailySummary.hour,
    backupMessage: s.backupOnTelegram.message,
    backupFile: s.backupOnTelegram.file,
    watchOnTelegram: s.watchOnTelegram,
    accountantEmail: s.accountantEmail,
    idleLogoutMinutes: s.idleLogoutMinutes,
  });
  const { busy, save } = useSave(s, onSaved);
  return (
    <div className="card max-w-2xl space-y-4 p-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Auto logout after (minutes)" hint="If nobody uses the system. 0 = never.">
          <Input
            data-field="idleLogoutMinutes"
            inputMode="numeric"
            value={f.idleLogoutMinutes}
            onChange={(e) => setF({ ...f, idleLogoutMinutes: e.target.value })}
          />
        </Field>
      </div>
      <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
        <div className="flex items-center gap-3">
          <Toggle
            checked={f.summaryOn}
            onChange={(v) => setF({ ...f, summaryOn: v })}
            label="Send me the day in one message"
          />
          <span className="text-sm font-medium">Send me the day in one message (Telegram, free)</span>
        </div>
        <p className="mt-1 text-xs text-slate-500">
          Every day: the sales, the profit, the money by payment type, small costs, low stock and expiry.
        </p>
        {f.summaryOn && (
          <Field
            label="At what time?"
            className="mt-3"
            hint={f.summaryHour < NIGHT_ENDS ? "At night, the message is about the day that just ended." : undefined}
          >
            <Select
              data-field="summaryHour"
              value={String(f.summaryHour)}
              onChange={(e) => setF({ ...f, summaryHour: Number(e.target.value) })}
            >
              {Array.from({ length: 24 }, (_, h) => (
                <option key={h} value={h}>
                  {String(h).padStart(2, "0")}:00
                </option>
              ))}
            </Select>
          </Field>
        )}
        {f.summaryOn && !info.telegramReady && (
          <Alert kind="warn" className="mt-3">
            Telegram is not set up yet, so nothing can be sent. The super admin can do it in Settings &gt; Telegram.
          </Alert>
        )}
      </div>
      <div className="space-y-3 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
        <p className="text-sm font-semibold">More on Telegram (free)</p>
        <div>
          <div className="flex items-center gap-3">
            <Toggle
              checked={f.backupMessage}
              onChange={(v) => setF({ ...f, backupMessage: v })}
              label="Tell me when the daily backup worked"
            />
            <span className="text-sm font-medium">Tell me when the daily backup worked</span>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            One short message after each good backup. If a backup does not work, you always get an alert.
          </p>
        </div>
        <div>
          <div className="flex items-center gap-3">
            <Toggle
              checked={f.backupFile}
              onChange={(v) => setF({ ...f, backupFile: v })}
              label="Send me the backup file"
            />
            <span className="text-sm font-medium">Send me the backup file</span>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            The database file, locked with your backup password. Only one person gets it. Photos are not sent. A file
            over 50 MB is too big for Telegram.
          </p>
          {f.backupFile && info.backupLocked === false && (
            <Alert kind="warn" className="mt-2">
              The backup files have no password yet, so the file is not sent. Ask your IT person to set BACKUP_PASSWORD.
            </Alert>
          )}
        </div>
        <div>
          <div className="flex items-center gap-3">
            <Toggle
              checked={f.watchOnTelegram}
              onChange={(v) => setF({ ...f, watchOnTelegram: v })}
              label="Tell me about money differences, big discounts and locked accounts"
            />
            <span className="text-sm font-medium">
              Tell me about money differences, big discounts and locked accounts
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            You get a message at most 15 minutes after it happens. The same alerts are on the Watchdog page.
          </p>
        </div>
        {(f.backupMessage || f.backupFile || f.watchOnTelegram) && !info.telegramReady && (
          <Alert kind="warn">
            Telegram is not set up yet, so nothing can be sent. The super admin can do it in Settings &gt; Telegram.
          </Alert>
        )}
      </div>
      <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
        <Field
          label="Email of the accountant"
          hint="Gets the money and tax report on the first day of each month, with Excel and PDF. No login is needed. Leave it empty for nobody."
        >
          <Input
            data-field="accountantEmail"
            type="email"
            value={f.accountantEmail}
            onChange={(e) => setF({ ...f, accountantEmail: e.target.value })}
            placeholder="name@company.com"
            autoComplete="off"
          />
        </Field>
        {f.accountantEmail.trim() && !info.emailReady && (
          <Alert kind="warn" className="mt-3">
            Emails are not set up yet, so nothing can be sent. The super admin can do it in Settings &gt; Email.
          </Alert>
        )}
      </div>
      <div className="flex justify-end">
        <Button
          loading={busy}
          onClick={() =>
            save({
              dailySummary: { on: f.summaryOn, hour: f.summaryHour },
              backupOnTelegram: { message: f.backupMessage, file: f.backupFile },
              watchOnTelegram: f.watchOnTelegram,
              accountantEmail: f.accountantEmail,
              idleLogoutMinutes: numberOrEmpty(f.idleLogoutMinutes),
            })
          }
        >
          Save rules
        </Button>
      </div>
    </div>
  );
}
