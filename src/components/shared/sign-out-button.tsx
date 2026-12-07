"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { LogOut } from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { Button } from "@/components/ui/button";

export function SignOutButton({ showLabel = false }: { showLabel?: boolean }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  return (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      onClick={async () => {
        setPending(true);
        await authClient.signOut({
          fetchOptions: {
            onSuccess: () => router.push("/login"),
          },
        });
      }}
      aria-label={showLabel ? "Logout" : "Sign out"}
      title={showLabel ? "Logout" : "Sign out"}
      isLoading={pending}
      className={showLabel ? "h-9 rounded-xl px-3" : "h-9 w-9 p-1.5"}
    >
      <LogOut size={16} aria-hidden="true" />
      {showLabel && "Logout"}
    </Button>
  );
}
