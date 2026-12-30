import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { messageOf } from "./client";

/** Runs one change at a time, shows its error if it fails, and reloads the page's data. */
export function useAction() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const act = async (action: () => Promise<unknown>): Promise<boolean> => {
    setBusy(true);
    try {
      await action();
      router.refresh();
      return true;
    } catch (error) {
      toast.error(messageOf(error));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, act };
}
