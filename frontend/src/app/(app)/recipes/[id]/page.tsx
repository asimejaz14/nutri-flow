"use client";
import { useParams } from "next/navigation";
import { Page } from "@/components/app/shell";
import { RecipeEditor } from "@/components/food/recipe-editor";
import { Skeleton } from "@/components/ui/misc";
import { useRecipe } from "@/lib/queries";

export default function RecipePage() {
  const { id } = useParams<{ id: string }>();
  const recipe = useRecipe(Number(id));
  if (!recipe.data) return <Page className="pt-10"><Skeleton className="h-96 rounded-[var(--radius-lg)]" /></Page>;
  return <RecipeEditor key={recipe.data.id} recipe={recipe.data} />;
}
