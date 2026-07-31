export { cn } from "@/lib/utils";

export function formatNumber(n: number): string {
  return n.toLocaleString();
}

export async function copyText(text: string): Promise<void> {
  await navigator.clipboard.writeText(text);
}
