"use client";
import { useId, useState, type ReactNode } from "react";
import useSWR from "swr";
import { useApp } from "@/components/app-context";
import { Button, Checkbox, Field, Input, Modal, Select, useToast } from "@/components/ui";
import type { ApiData } from "@/lib/api-types";
import { api, errorText, fetcher } from "@/lib/client";
import { BAD_NUMBER, typedNumber } from "@/lib/money";
import { useFormKey } from "@/lib/use-form-key";
import { usePhotoGoing } from "@/lib/use-photo-going";
import type { GET as ProductsGet } from "@/app/api/v1/products/route";
import type { GET as GroupsGet } from "@/app/api/v1/products/groups/route";
import { FORMS, KINDS, type Kind } from "../rules";
import { PhotoBox } from "./photo-box";
import { fromUnitBoxes, READY, toUnitBoxes, UnitsBox, type UnitBox } from "./units-box";

export type Product = ApiData<typeof ProductsGet>["products"][number];

/** Add a new product, or change one. */
export function ProductForm({
  product,
  onClose,
  onSaved,
}: {
  product: Product | null;
  onClose: () => void;
  onSaved: (p: Product) => void;
}) {
  const toast = useToast();
  const once = useFormKey();
  const { tax, money } = useApp();
  const id = useId();
  const photoGoing = usePhotoGoing();
  const { data: ideas } = useSWR<ApiData<typeof GroupsGet>>("/products/groups", fetcher);
  const [f, setF] = useState({
    kind: (product?.kind ?? "MEDICINE") as Kind,
    name: product?.name ?? "",
    generic: product?.generic ?? "",
    brand: product?.brand ?? "",
    strength: product?.strength ?? "",
    form: product?.form ?? "",
    groupName: product?.groupName ?? "",
    maker: product?.maker ?? "",
    shelf: product?.shelf ?? "",
    needsPaper: product?.needsPaper ?? false,
    photoUrl: product?.photoUrl ?? "",
  });
  const [taxPercent, setTax] = useState(product?.taxPercent == null ? "" : String(product.taxPercent));
  const [lowStock, setLow] = useState(product?.lowStock ? String(product.lowStock) : "");
  const [units, setUnits] = useState<UnitBox[]>(() => (product ? toUnitBoxes(product.units) : READY[0].units()));
  const [busy, setBusy] = useState(false);
  // The version that this form started with. The page behind it loads new data by itself: with the newest time and the
  // old text, a save put the change of a coworker back.
  const [seen] = useState(product?.updatedAt);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const smallest = units.at(-1)?.name || "smallest unit";
  const medicine = f.kind === "MEDICINE";

  const save = async () => {
    const u = fromUnitBoxes(units, money.decimals);
    if ("wrong" in u) return toast.error(u.wrong);
    const [percent, low] = [typedNumber(taxPercent), typedNumber(lowStock)];
    if (Number.isNaN(percent)) return toast.error(`Tax percent: ${BAD_NUMBER}`);
    if (Number.isNaN(low)) return toast.error(`Lowest stock: ${BAD_NUMBER}`);
    const body = { ...f, taxPercent: percent, lowStock: low ?? 0, units: u.units };
    setBusy(true);
    try {
      const r = product
        ? await api<{ product: Product }>(`/products/${product.id}`, {
            method: "PUT",
            body: { product: body, seen },
          })
        : await api<{ product: Product }>("/products", { body, once });
      toast.ok("Product saved.");
      onSaved(r.product);
    } catch (e) {
      toast.error(errorText(e));
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={product ? "Change product" : "Add product"}
      cancel
      footer={
        <Button loading={busy} disabled={photoGoing} onClick={save}>
          Save
        </Button>
      }
    >
      <div className="space-y-5">
        <Part title="What is it?">
          <Field label="Type">
            <Select data-field="kind" value={f.kind} onChange={set("kind")}>
              {Object.entries(KINDS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Name">
            <Input data-field="name" value={f.name} onChange={set("name")} autoFocus autoComplete="off" />
          </Field>
          <Field
            label={medicine ? "General medicine name" : "General name (you can leave it empty)"}
            hint={
              medicine
                ? "Like Paracetamol. The counter uses it to find other products with the same medicine."
                : undefined
            }
          >
            <Input data-field="generic" value={f.generic} onChange={set("generic")} autoComplete="off" />
          </Field>
          <Field label="Strength" hint="Like 500 mg or 100 ml.">
            <Input data-field="strength" value={f.strength} onChange={set("strength")} autoComplete="off" />
          </Field>
          <Field label="Form">
            <Input
              data-field="form"
              list={`${id}-form`}
              value={f.form}
              onChange={set("form")}
              placeholder="Tablet, syrup, cream"
            />
            <Ideas id={`${id}-form`} list={FORMS} />
          </Field>
          <Field label="Group">
            <Input
              data-field="groupName"
              list={`${id}-group`}
              value={f.groupName}
              onChange={set("groupName")}
              placeholder="Pain and fever"
            />
            <Ideas id={`${id}-group`} list={ideas?.groups} />
          </Field>
          <Field label="Brand">
            <Input data-field="brand" value={f.brand} onChange={set("brand")} />
          </Field>
          <Field label="Maker">
            <Input data-field="maker" list={`${id}-maker`} value={f.maker} onChange={set("maker")} />
            <Ideas id={`${id}-maker`} list={ideas?.makers} />
          </Field>
        </Part>
        <section className="space-y-3">
          <h3 className="text-sm font-semibold">Units and prices</h3>
          <UnitsBox value={units} onChange={setUnits} />
        </section>
        <Part title="In the shop">
          <Field label="Shelf place" hint="Like A3. The counter shows it.">
            <Input data-field="shelf" value={f.shelf} onChange={set("shelf")} />
          </Field>
          <Field
            label={`Lowest stock (${smallest})`}
            hint="You get a warning when there is this much or less. Empty = no warning."
          >
            <Input
              data-field="lowStock"
              inputMode="numeric"
              value={lowStock}
              onChange={(e) => setLow(e.target.value)}
            />
          </Field>
          {tax.on && (
            <Field
              label={`${tax.name || "Tax"} percent`}
              hint={`Empty = the normal ${tax.percent}%. Type 0 when this product has no tax.`}
            >
              <Input
                data-field="taxPercent"
                inputMode="decimal"
                value={taxPercent}
                onChange={(e) => setTax(e.target.value)}
              />
            </Field>
          )}
          <div className="self-center">
            <Checkbox
              checked={f.needsPaper}
              onChange={(needsPaper) => setF({ ...f, needsPaper })}
              label="Needs a doctor's paper (prescription)"
            />
          </div>
        </Part>
        <PhotoBox value={f.photoUrl} onChange={(photoUrl) => setF((now) => ({ ...now, photoUrl }))} />
      </div>
    </Modal>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-2 text-sm font-semibold">{title}</h3>
      <div className="grid gap-3 sm:grid-cols-2">{children}</div>
    </section>
  );
}

function Ideas({ id, list }: { id: string; list: string[] | undefined }) {
  return (
    <datalist id={id}>
      {list?.map((x) => (
        <option key={x} value={x} />
      ))}
    </datalist>
  );
}
