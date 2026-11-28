import { useEffect, useState } from "react";
import { Button, Field, Input, Textarea } from "../../components/ui.jsx";
import { Modal } from "../../components/controls.jsx";
import { toast } from "../../components/toast.jsx";
import { useSaveClient } from "../../lib/queries.js";

const blank = { name: "", contact_name: "", contact_email: "", contact_phone: "", notes: "" };

/** Add a client (no `client`) or edit one. */
export function ClientForm({ open, onClose, client, onSaved }) {
  const save = useSaveClient();
  const [form, setForm] = useState(blank);

  useEffect(() => {
    if (open) setForm(client ? Object.fromEntries(Object.keys(blank).map((k) => [k, client[k] ?? ""])) : blank);
  }, [open, client]);

  const set = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.value }));

  async function submit(e) {
    e.preventDefault();
    const fields = Object.fromEntries(Object.entries(form).map(([k, v]) => [k, v.trim() || null]));
    try {
      const row = await save.mutateAsync(client ? { id: client.id, ...fields } : fields);
      toast(client ? "Client updated" : "Client added");
      onClose();
      onSaved?.(row);
    } catch {
      // shown as a toast
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={client ? "Edit client" : "New client"}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" form="client-form" loading={save.isPending}>{client ? "Save changes" : "Add client"}</Button>
        </>
      }
    >
      <form id="client-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Field label="Client name">
            <Input value={form.name} onChange={set("name")} required autoFocus placeholder="e.g. Palmwood Foods" />
          </Field>
        </div>
        <Field label="Contact person">
          <Input value={form.contact_name} onChange={set("contact_name")} />
        </Field>
        <Field label="Phone">
          <Input type="tel" value={form.contact_phone} onChange={set("contact_phone")} />
        </Field>
        <div className="sm:col-span-2">
          <Field label="Email">
            <Input type="email" value={form.contact_email} onChange={set("contact_email")} />
          </Field>
        </div>
        <div className="sm:col-span-2">
          <Field label="Notes">
            <Textarea value={form.notes} onChange={set("notes")} rows={3} placeholder="Billing details, preferences, history…" />
          </Field>
        </div>
      </form>
    </Modal>
  );
}
