"use client";
// Settings, tab SMS (Twilio).
import { useState } from "react";
import useSWR from "swr";
import { Eye, EyeOff } from "lucide-react";
import { api, fetcher, errorText } from "@/lib/client";
import { Alert, Button, Field, Input, Skeleton, Toggle, useToast } from "@/components/ui";
import type { ApiData } from "@/lib/api-types";
import type { GET as SettingsTwilioGet } from "@/app/api/v1/settings/twilio/route";
import type { POST as TestPost } from "@/app/api/v1/settings/sms-test/route";

// SMS (Twilio): the keys that send SMS. Only the super admin sees this part.
export function TwilioKeys({ onSaved }: { onSaved: () => void }) {
  const { data, mutate } = useSWR<ApiData<typeof SettingsTwilioGet>>("/settings/twilio", fetcher);
  if (!data) return <Skeleton />;
  return (
    <TwilioForm
      d={data}
      onSaved={() => {
        onSaved();
        void mutate();
      }}
    />
  );
}

function TwilioForm({ d, onSaved }: { d: ApiData<typeof SettingsTwilioGet>; onSaved: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({
    on: d.on,
    accountSid: d.accountSid,
    authToken: "", // the saved token is never sent to the browser: empty = keep it
    smsFrom: d.smsFrom,
  });
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [to, setTo] = useState("");
  const [testing, setTesting] = useState(false);
  const [res, setRes] = useState<ApiData<typeof TestPost> | null>(null);
  const save = async () => {
    setBusy(true);
    try {
      await api("/settings/twilio", { method: "PUT", body: f });
      setF((x) => ({ ...x, authToken: "" })); // the token is saved: do not keep it on the screen
      toast.ok("Saved.");
      onSaved();
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const test = async () => {
    setTesting(true);
    setRes(null);
    try {
      setRes(await api<ApiData<typeof TestPost>>("/settings/sms-test", { body: { to } }));
    } catch (e) {
      setRes({ ok: false, error: errorText(e) });
    } finally {
      setTesting(false);
    }
  };
  return (
    <div className="max-w-2xl space-y-4">
      <div className="card space-y-4 p-5">
        <p className="text-sm text-slate-500">
          Twilio is the service that sends SMS. The system uses it for one thing: the code when a worker forgot the
          password. Copy these keys from your Twilio account (twilio.com, Console). Only the super admin can see this
          page.
        </p>
        {!d.canSave && (
          <Alert kind="warn">
            You cannot save keys yet. The server needs a secret called SETTINGS_KEY (16 letters or more). It locks the
            token, so nobody can read it from the database. With Docker, update and start the system again: it makes the
            key by itself. Without Docker, add SETTINGS_KEY to the .env file and start again.
          </Alert>
        )}
        {d.tokenUnreadable && (
          <Alert kind="danger">
            The saved token cannot be opened. SETTINGS_KEY in the .env file was changed or removed. Please type the Auth
            Token again and save.
          </Alert>
        )}
        {d.source === "env" && (
          <Alert>Now the keys come from the .env file. When you save keys here, these are used instead.</Alert>
        )}
        {d.source === "none" && <Alert kind="warn">No Twilio keys yet. No SMS are sent. The system still works.</Alert>}
        <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
          <div>
            <div className="font-medium">Send SMS</div>
            <div className="text-sm text-slate-500">Turn off to stop all SMS. The keys stay saved.</div>
          </div>
          <Toggle checked={f.on} onChange={(v) => setF({ ...f, on: v })} label="Send SMS" />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Account SID" hint="Starts with AC.">
            <Input
              data-field="accountSid"
              value={f.accountSid}
              onChange={(e) => setF({ ...f, accountSid: e.target.value })}
              placeholder="AC..."
              autoComplete="off"
              spellCheck={false}
            />
          </Field>
          <Field
            label="Auth Token"
            hint={
              d.hasToken
                ? "A token is saved. It is never shown again. Leave this empty to keep it, or type a new one."
                : "Secret. It is locked (encrypted) when saved."
            }
          >
            <div className="flex gap-2">
              <Input
                data-field="authToken"
                type={show ? "text" : "password"}
                value={f.authToken}
                onChange={(e) => setF({ ...f, authToken: e.target.value })}
                autoComplete="new-password"
                spellCheck={false}
                placeholder={d.hasToken ? "Saved (hidden)" : ""}
              />
              <Button
                variant="secondary"
                type="button"
                aria-label={show ? "Hide the token" : "Show the token"}
                icon={show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                onClick={() => setShow(!show)}
              />
            </div>
          </Field>
          <Field
            label="SMS from"
            hint="Your Twilio phone, like +15005550006. Or a Messaging Service SID (starts with MG)."
          >
            <Input
              data-field="smsFrom"
              value={f.smsFrom}
              onChange={(e) => setF({ ...f, smsFrom: e.target.value })}
              placeholder="+1..."
            />
          </Field>
        </div>
        <p className="text-sm text-slate-500">To use the .env file again, empty the Account SID and save.</p>
        <div className="flex justify-end">
          <Button loading={busy} onClick={save}>
            Save Twilio keys
          </Button>
        </div>
      </div>
      <div data-now className="card space-y-3 p-5">
        <div className="font-medium">Send a test SMS</div>
        <p className="text-sm text-slate-500">Save first. Then type your phone and press Send.</p>
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Phone with country code" className="min-w-[min(100%,14rem)] flex-1">
            <Input
              data-field="to"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              placeholder="+1 555 010 0200"
              inputMode="tel"
            />
          </Field>
          <Button variant="secondary" loading={testing} disabled={to.trim().length < 8} onClick={test}>
            Send test
          </Button>
        </div>
        {res &&
          (res.ok ? (
            <Alert kind="ok">Sent. Check the phone.</Alert>
          ) : (
            <Alert kind="danger">Not sent. {res.error || "We do not know why."}</Alert>
          ))}
      </div>
    </div>
  );
}
