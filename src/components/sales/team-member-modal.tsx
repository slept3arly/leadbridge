"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import axios from "axios";
import { Eye, EyeOff } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { useAccessibleDialog } from "@/hooks/use-accessible-dialog";
import { getErrorMessage } from "@/lib/get-error-message";

export type TeamMemberFormUser = {
  id: string;
  name: string;
  email: string;
  salesPrivilege: "JUNIOR" | "SENIOR";
  active: boolean;
};

export function TeamMemberModal({
  open,
  onClose,
  member,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  member?: TeamMemberFormUser | null;
  onSaved?: () => void;
}) {
  const router = useRouter();
  const isEdit = Boolean(member);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState(member?.name ?? "");
  const [email, setEmail] = useState(member?.email ?? "");
  const [salesPrivilege, setSalesPrivilege] = useState<"JUNIOR" | "SENIOR">(
    member?.salesPrivilege ?? "JUNIOR",
  );
  const [active, setActive] = useState(member?.active ?? true);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const dialogRef = useAccessibleDialog<HTMLDivElement>({
    open,
    onClose,
    canClose: !pending && !confirmOpen,
  });

  const saveMember = async () => {
    setPending(true);
    setError(null);

    try {
      if (isEdit && member) {
        await axios.patch(`/api/team/${member.id}`, {
          name: name.trim(),
          salesPrivilege,
          active,
        });
      } else {
        await axios.post("/api/team", {
          name: name.trim(),
          email: email.trim(),
          password,
          salesPrivilege,
        });
      }
      toast.success(isEdit ? "Team member updated" : "Team member created");
      onClose();
      if (onSaved) onSaved();
      router.refresh();
    } catch (err) {
      setError(
        getErrorMessage(
          err,
          isEdit ? "Failed to update team member." : "Unable to create team member right now.",
        ),
      );
    } finally {
      setPending(false);
    }
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (isEdit && member && active !== member.active) {
      setConfirmOpen(true);
      return;
    }
    void saveMember();
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))]">
      <div
        className="fixed inset-0 bg-black/40 backdrop-blur-sm"
        onClick={pending || confirmOpen ? undefined : onClose}
      />

      <div
        ref={dialogRef}
        data-accessible-dialog
        role="dialog"
        aria-modal="true"
        aria-labelledby="team-member-modal-title"
        aria-describedby="team-member-modal-description"
        tabIndex={-1}
        className="relative z-10 flex max-h-[calc(100dvh-env(safe-area-inset-top)-env(safe-area-inset-bottom)-2rem)] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-[var(--color-border)] bg-white shadow-2xl"
      >
        <div className="flex shrink-0 items-center justify-between gap-4 border-b border-[var(--color-border)] px-6 py-4">
          <div className="min-w-0">
            <h2 id="team-member-modal-title" className="text-lg font-semibold text-[var(--color-ink)]">
              {isEdit ? "Edit Team Member" : "Add Team Member"}
            </h2>
            <p id="team-member-modal-description" className="mt-0.5 text-sm text-[var(--color-muted)]">
              {isEdit
                ? "Update name, Junior/Senior privilege, or account status."
                : "Create a Junior or Senior salesperson assigned to your team."}
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label="Close"
            onClick={onClose}
            disabled={pending}
            className="p-2"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M18 6 6 18" />
              <path d="m6 6 12 12" />
            </svg>
          </Button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-6">
          <form id="team-member-form" onSubmit={handleSubmit} className="space-y-5">
            <FormField label="Name" htmlFor="team-member-name" required>
              <Input
                id="team-member-name"
                data-autofocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                minLength={2}
                maxLength={120}
                required
              />
            </FormField>

            <FormField label="Email" htmlFor="team-member-email" required={!isEdit}>
              <Input
                id="team-member-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={isEdit}
                required={!isEdit}
                className={isEdit ? "text-[var(--color-muted)]" : undefined}
              />
            </FormField>

            {!isEdit && (
              <FormField label="Password" htmlFor="team-member-password" required helperText="Minimum 8 characters">
                <div className="relative">
                  <Input
                    id="team-member-password"
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    minLength={8}
                    required
                    placeholder="Password (min 8 chars)"
                    className="pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--color-muted)] transition hover:text-[var(--color-ink)]"
                    tabIndex={-1}
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </FormField>
            )}

            <FormField label="Sales Privilege" htmlFor="team-member-privilege" required>
              <Select
                id="team-member-privilege"
                value={salesPrivilege}
                onChange={(e) => setSalesPrivilege(e.target.value as "JUNIOR" | "SENIOR")}
              >
                <option value="JUNIOR">Junior</option>
                <option value="SENIOR">Senior</option>
              </Select>
            </FormField>

            {isEdit && (
              <FormField label="Status" htmlFor="team-member-active">
                <Select
                  id="team-member-active"
                  value={active ? "true" : "false"}
                  onChange={(e) => setActive(e.target.value === "true")}
                >
                  <option value="true">Active</option>
                  <option value="false">Inactive</option>
                </Select>
              </FormField>
            )}

            {error ? (
              <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">
                {error}
              </p>
            ) : null}
          </form>
        </div>

        <div className="flex shrink-0 flex-col-reverse gap-2 border-t border-[var(--color-border)] bg-white px-6 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:flex-row sm:justify-end sm:gap-3">
          <Button type="button" variant="secondary" onClick={onClose} disabled={pending} className="w-full sm:w-auto">
            Cancel
          </Button>
          <Button type="submit" form="team-member-form" variant="black" isLoading={pending} className="w-full sm:w-auto">
            {pending ? "Saving..." : isEdit ? "Save Changes" : "Create Member"}
          </Button>
        </div>
      </div>

      <ConfirmDialog
        open={confirmOpen}
        title={active ? "Activate this team member?" : "Deactivate this team member?"}
        description={
          active
            ? "This will allow the salesperson to sign in again."
            : "This will prevent the salesperson from signing in. Their historical leads remain visible."
        }
        confirmLabel="Confirm change"
        variant={active ? "default" : "destructive"}
        isLoading={pending}
        onConfirm={() => {
          setConfirmOpen(false);
          void saveMember();
        }}
        onCancel={() => setConfirmOpen(false)}
      />
    </div>
  );
}
