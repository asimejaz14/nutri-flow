"use client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft } from "@phosphor-icons/react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { toast } from "sonner";
import { Page, PageHeader } from "@/components/app/shell";
import { draftErrors, draftPayload, FoodForm, foodDraft } from "@/components/food/food-form";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { errorText } from "@/lib/queries";
import type { FoodFull } from "@/lib/types";

function NewFood() {
  const params = useSearchParams();
  const router = useRouter();
  const qc = useQueryClient();
  const [draft, setDraft] = useState(() => foodDraft(null, params.get("name") ?? ""));
  const [showErrors, setShowErrors] = useState(false);
  const create = useMutation({
    mutationFn: () => api<FoodFull>("/foods", { method: "POST", json: draftPayload(draft) }),
    onSuccess: (f) => { qc.invalidateQueries({ queryKey: ["foods"] }); toast.success("Food added to your library"); router.replace(`/foods/${f.id}`); },
    onError: (e) => toast.error(errorText(e)),
  });
  const submit = () => {
    setShowErrors(true);
    if (Object.keys(draftErrors(draft)).length) return toast.error("Check the highlighted fields");
    create.mutate();
  };
  return (
    <>
      <PageHeader eyebrow={<Link href="/foods" className="inline-flex items-center gap-1 hover:text-ink"><ArrowLeft size={12} />Foods</Link>} title="New food"
        actions={<><Link href="/foods"><Button variant="ghost">Cancel</Button></Link><Button variant="primary" loading={create.isPending} onClick={submit}>Add food</Button></>} />
      <Page>
        <div className="card p-5 md:p-7 max-w-[860px]">
          <FoodForm value={draft} onChange={setDraft} showErrors={showErrors} />
        </div>
      </Page>
    </>
  );
}

export default function NewFoodPage() {
  return <Suspense><NewFood /></Suspense>;
}
